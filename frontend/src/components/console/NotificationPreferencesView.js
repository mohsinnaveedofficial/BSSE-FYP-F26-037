"use client";

import { useState } from "react";
import { toast } from "@/components/ui/toast";
import { ErrorState } from "./QueryStates";
import {
  useCreateTelegramLinkCodeMutation,
  useNotificationSettings,
  useProjects,
  useSendTestNotificationMutation,
  useUpdateNotificationSettingsMutation,
} from "@/lib/api/hooks";
import {
  INCIDENT_SEVERITIES,
  sendTestNotificationSchema,
  updateNotificationSettingsSchema,
  validateWithSchema,
} from "@/lib/validation/schemas";

/**
 * Notification routing for one project. Pass `projectId` to embed it in a
 * project page; without it, the view shows its own project picker.
 */
export default function NotificationPreferencesView({ projectId: fixedProjectId = null }) {
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [draft, setDraft] = useState(null);
  const [linkCodeInfo, setLinkCodeInfo] = useState(null);
  const [validationError, setValidationError] = useState("");

  const { data: projectsData } = useProjects(
    { page: 1, perPage: 50 },
    { enabled: !fixedProjectId }
  );
  const projects = projectsData?.items ?? [];
  const activeProjectId = fixedProjectId || selectedProjectId || projects[0]?.id || "";

  const {
    data: settings,
    isLoading,
    isError: settingsError,
    error: settingsErrorDetail,
    refetch: refetchSettings,
  } = useNotificationSettings(activeProjectId);

  const updateMutation = useUpdateNotificationSettingsMutation();
  const testMutation = useSendTestNotificationMutation();
  const linkCodeMutation = useCreateTelegramLinkCodeMutation();

  const current = draft ?? {
    telegramEnabled: settings?.telegramEnabled ?? false,
    telegramChatId: settings?.telegramChatId ?? "",
    emailEnabled: settings?.emailEnabled ?? true,
    extraEmailRecipients: (settings?.extraEmailRecipients ?? []).join(", "),
    cooldownMinutes: settings?.cooldownMinutes ?? 15,
    minSeverity: settings?.minSeverity ?? "MEDIUM",
  };

  function updateField(field, value) {
    setValidationError("");
    setDraft((prev) => ({
      ...(prev ?? current),
      [field]: value,
    }));
  }

  async function save() {
    if (!activeProjectId) return;
    setValidationError("");

    const extraEmails = String(current.extraEmailRecipients || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const parsed = validateWithSchema(updateNotificationSettingsSchema, {
      telegramEnabled: Boolean(current.telegramEnabled),
      telegramChatId: current.telegramChatId || null,
      emailEnabled: Boolean(current.emailEnabled),
      extraEmailRecipients: extraEmails,
      cooldownMinutes: current.cooldownMinutes,
      minSeverity: current.minSeverity,
    });

    if (!parsed.success) {
      setValidationError(parsed.firstError);
      toast.add({ title: parsed.firstError, type: "error" });
      return;
    }

    await updateMutation.mutateAsync({
      projectId: activeProjectId,
      ...parsed.data,
    });
    setDraft(null);
  }

  async function sendTest(channel) {
    if (!activeProjectId) return;
    const parsed = validateWithSchema(sendTestNotificationSchema, { channel });
    if (!parsed.success) {
      toast.add({ title: parsed.firstError, type: "error" });
      return;
    }
    await testMutation.mutateAsync({
      projectId: activeProjectId,
      channel: parsed.data.channel,
    });
  }

  async function generateTelegramCode() {
    if (!activeProjectId) return;
    const data = await linkCodeMutation.mutateAsync(activeProjectId);
    setLinkCodeInfo(data);
  }

  return (
    <>
      {!fixedProjectId && (
        <header className="border-b border-[var(--line)] bg-[#fbf9f4]">
          <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:px-8 lg:py-6">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
                <span className="mono-label text-[#8a918b]">workspace · notification preferences</span>
              </div>
              <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
                Choose what reaches your team.
              </h1>
              <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
                Configure Telegram and Email alert routing, severity thresholds, and cooldown windows per project.
              </p>
            </div>
            {!fixedProjectId && projects.length > 0 && (
              <select
                aria-label="Select project"
                value={activeProjectId}
                onChange={(e) => {
                  setSelectedProjectId(e.target.value);
                  setDraft(null);
                  setLinkCodeInfo(null);
                }}
                className="field-input h-8 rounded-[4px] px-2.5 text-[12px]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.githubRepoFullName}
                  </option>
                ))}
              </select>
            )}
          </div>
        </header>
      )}

      <div className={fixedProjectId ? "" : "px-4 py-5 lg:px-8 lg:py-6"}>
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
          <section className="console-panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
              <h2 className="mono-label text-[#8a918b]">routing · project settings</h2>
              <span className="mono text-[9px] uppercase tracking-[0.1em] text-[#a8ada7]">
                {isLoading ? "loading…" : "synced"}
              </span>
            </div>

            {settingsError && (
              <ErrorState
                error={settingsErrorDetail}
                onRetry={() => refetchSettings()}
                title="Could not load notification settings."
              />
            )}
            <div className="divide-y divide-[var(--line)]">
              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <div>
                  <span className="block text-[12.5px] font-medium text-[#0c1210]">Email alerts</span>
                  <span className="mt-0.5 block text-[11px] text-[#7b837d]">Send incident alerts to project owner and extra recipients</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={current.emailEnabled}
                  onClick={() => updateField("emailEnabled", !current.emailEnabled)}
                  className={`relative h-5 w-9 flex-none cursor-pointer rounded-full transition-colors ${current.emailEnabled ? "bg-[#0f5f4f]" : "bg-[#c6cbc5]"
                    }`}
                >
                  <span
                    className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${current.emailEnabled ? "translate-x-[18px]" : "translate-x-0.5"
                      }`}
                  />
                </button>
              </div>

              <div className="px-4 py-3">
                <label className="block text-[12px] font-medium text-[#0c1210]">
                  Extra email recipients (comma-separated, max 20)
                </label>
                <input
                  type="text"
                  value={current.extraEmailRecipients}
                  onChange={(e) => updateField("extraEmailRecipients", e.target.value)}
                  placeholder="oncall@company.com, lead@company.com"
                  className="field-input mt-1.5 h-8 w-full rounded-[4px] px-2.5 text-[12px]"
                />
              </div>

              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <div>
                  <span className="block text-[12.5px] font-medium text-[#0c1210]">Telegram alerts</span>
                  <span className="mt-0.5 block text-[11px] text-[#7b837d]">Deliver real-time incident cards to a linked Telegram chat</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={current.telegramEnabled}
                  onClick={() => updateField("telegramEnabled", !current.telegramEnabled)}
                  className={`relative h-5 w-9 flex-none cursor-pointer rounded-full transition-colors ${current.telegramEnabled ? "bg-[#0f5f4f]" : "bg-[#c6cbc5]"
                    }`}
                >
                  <span
                    className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${current.telegramEnabled ? "translate-x-[18px]" : "translate-x-0.5"
                      }`}
                  />
                </button>
              </div>

              <div className="grid gap-3 px-4 py-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11.5px] font-medium text-[#0c1210]">Telegram Chat ID</label>
                  <input
                    type="text"
                    value={current.telegramChatId}
                    onChange={(e) => updateField("telegramChatId", e.target.value)}
                    placeholder="-1001234567890"
                    className="field-input mt-1 h-8 w-full rounded-[4px] px-2.5 text-[12px]"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-medium text-[#0c1210]">Cooldown (minutes)</label>
                  <input
                    type="number"
                    min={0}
                    max={10080}
                    value={current.cooldownMinutes}
                    onChange={(e) => updateField("cooldownMinutes", e.target.value)}
                    className="field-input mt-1 h-8 w-full rounded-[4px] px-2.5 text-[12px]"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-medium text-[#0c1210]">Minimum Severity</label>
                  <select
                    value={current.minSeverity}
                    onChange={(e) => updateField("minSeverity", e.target.value)}
                    className="field-input mt-1 h-8 w-full rounded-[4px] px-2 text-[12px]"
                  >
                    {INCIDENT_SEVERITIES.map((sev) => (
                      <option key={sev} value={sev}>{sev}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] px-4 py-3">
              <p className="mono text-[9.5px] text-[#c1441d]" aria-live="polite">
                {validationError}
              </p>
              <button
                type="button"
                onClick={save}
                disabled={!activeProjectId || updateMutation.isPending}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f] disabled:opacity-50"
              >
                <i className="ri-save-line text-[13px]" />
                {updateMutation.isPending ? "Saving…" : "Save preferences"}
              </button>
            </div>
          </section>

          <section className="console-panel overflow-hidden">
            <div className="border-b border-[var(--line)] px-4 py-3">
              <h2 className="mono-label text-[#8a918b]">test & linking</h2>
            </div>
            <div className="space-y-3 p-4">
              <button
                type="button"
                disabled={!activeProjectId || testMutation.isPending}
                onClick={() => sendTest("EMAIL")}
                className="flex w-full cursor-pointer items-center justify-between rounded-[4px] border border-[var(--line-strong)] px-3 py-2 text-[12px] text-[#0c1210] hover:bg-white disabled:opacity-50"
              >
                <span>Send test Email</span>
                <i className="ri-mail-send-line text-[14px]" />
              </button>
              <button
                type="button"
                disabled={!activeProjectId || testMutation.isPending}
                onClick={() => sendTest("TELEGRAM")}
                className="flex w-full cursor-pointer items-center justify-between rounded-[4px] border border-[var(--line-strong)] px-3 py-2 text-[12px] text-[#0c1210] hover:bg-white disabled:opacity-50"
              >
                <span>Send test Telegram</span>
                <i className="ri-telegram-line text-[14px]" />
              </button>
              <button
                type="button"
                disabled={!activeProjectId || linkCodeMutation.isPending}
                onClick={generateTelegramCode}
                className="flex w-full cursor-pointer items-center justify-between rounded-[4px] border border-[var(--line-strong)] px-3 py-2 text-[12px] text-[#0c1210] hover:bg-white disabled:opacity-50"
              >
                <span>Generate Telegram link code</span>
                <i className="ri-qr-code-line text-[14px]" />
              </button>
              {linkCodeInfo && (
                <div className="rounded border border-[#b9d7cc] bg-[#edf6f2] p-3 text-[11.5px] text-[#0f5f4f]">
                  <p className="font-medium">Link code: <span className="mono">{linkCodeInfo.code}</span></p>
                  {linkCodeInfo.expiresAt && (
                    <p className="mt-1 text-[10.5px]">Expires: {new Date(linkCodeInfo.expiresAt).toLocaleString()}</p>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
