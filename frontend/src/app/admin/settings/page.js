"use client";

import { useAdminSettings } from "@/lib/api/hooks";
import { EMPTY_VALUE } from "@/lib/format";
import { ErrorState, LoadingState } from "@/components/console/QueryStates";
import { Badge, Mono, PageHeader, Panel } from "@/components/admin/AdminUi";

function Row({ label, children }) {
  return (
    <div className="flex flex-col gap-1 border-b border-[#ece9e2] px-4 py-3 last:border-0 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-[12px] text-[#4e5751]">{label}</span>
      <span className="text-[12px] font-medium text-[#111713]">{children}</span>
    </div>
  );
}

function Value({ value }) {
  if (value === null || value === undefined || value === "") return <span className="text-[#a8ada7]">{EMPTY_VALUE}</span>;
  return <span className="font-mono text-[11px]">{String(value)}</span>;
}

function Flag({ on, onLabel = "On", offLabel = "Off" }) {
  return on ? <Badge tone="good">{onLabel}</Badge> : <Badge tone="neutral">{offLabel}</Badge>;
}

export default function SystemSettingsPage() {
  const settings = useAdminSettings();

  return (
    <>
      <PageHeader
        eyebrow="platform administration · settings"
        title="System settings."
        description="The running configuration of this instance. Values come from the backend environment and are read-only here. Change them in the server's environment file and restart the API. Secrets are shown only as set or not set."
      />

      <div className="grid gap-6 px-4 py-6 sm:px-8 xl:grid-cols-2">
        {settings.isPending ? (
          <LoadingState label="Loading settings…" />
        ) : settings.isError ? (
          <ErrorState error={settings.error} onRetry={() => settings.refetch()} title="Could not load settings." />
        ) : (
          <>
            <Panel title="platform">
              <Row label="Frontend URL"><Value value={settings.data.platform.frontendUrl} /></Row>
              <Row label="Environment"><Value value={settings.data.platform.nodeEnv} /></Row>
            </Panel>

            <Panel title="github app">
              <Row label="App slug"><Value value={settings.data.github.appSlug} /></Row>
              <Row label="App credentials"><Flag on={settings.data.github.appConfigured} onLabel="Set" offLabel="Not set" /></Row>
              <Row label="OAuth sign-in"><Flag on={settings.data.github.oauthConfigured} onLabel="Set" offLabel="Not set" /></Row>
              <Row label="Webhook secret"><Flag on={settings.data.github.webhookSecretConfigured} onLabel="Set" offLabel="Not set" /></Row>
              <Row label="OAuth callback host"><Value value={settings.data.github.callbackHost} /></Row>
            </Panel>

            <Panel title="telemetry and detection">
              <Row label="Detector monitor"><Flag on={settings.data.detection.monitorEnabled} /></Row>
              <Row label="Prometheus host"><Value value={settings.data.detection.prometheusHost} /></Row>
              <Row label="Loki host"><Value value={settings.data.detection.lokiHost} /></Row>
            </Panel>

            <Panel title="fix pull requests">
              <Row label="Platform switch"><Flag on={settings.data.fixPr.enabled} /></Row>
              <Row label="Daily limit per project"><Value value={settings.data.fixPr.dailyLimitPerProject} /></Row>
              <Row label="Max files changed"><Value value={settings.data.fixPr.maxFiles} /></Row>
              <Row label="Max changed lines"><Value value={settings.data.fixPr.maxChangedLines} /></Row>
              <Row label="Max runtime (minutes)"><Value value={settings.data.fixPr.maxRuntimeMinutes} /></Row>
            </Panel>

            <Panel title="language model">
              <Row label="Gateway"><Flag on={settings.data.llm.enabled} onLabel="Ready" offLabel="Not configured" /></Row>
              <Row label="Provider"><Value value={settings.data.llm.provider} /></Row>
              <Row label="Model"><Value value={settings.data.llm.model} /></Row>
              <Row label="Endpoint host"><Value value={settings.data.llm.baseHost} /></Row>
              <Row label="API key"><Flag on={settings.data.llm.apiKeyConfigured} onLabel="Set" offLabel="Not set" /></Row>
              <Row label="Daily calls per project"><Value value={settings.data.llm.dailyCallLimitPerProject} /></Row>
            </Panel>

            <Panel title="mail">
              <Row label="SMTP"><Flag on={settings.data.mail.smtpConfigured} onLabel="Configured" offLabel="Not configured" /></Row>
              <Row label="SMTP host"><Value value={settings.data.mail.smtpHost} /></Row>
              <Row label="Sender address"><Value value={settings.data.mail.from} /></Row>
            </Panel>

            <p className="xl:col-span-2 text-[11.5px] leading-[1.6] text-[#7a817b]">
              <Mono className="text-[#8a908a]">read only</Mono>
              <span className="ml-2">Settings are not editable from this page yet.</span>
            </p>
          </>
        )}
      </div>
    </>
  );
}
