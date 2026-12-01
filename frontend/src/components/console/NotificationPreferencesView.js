"use client";

import { useState, useSyncExternalStore } from "react";

const STORAGE_KEY = "opsintel.notifications.preferences";
const DEFAULT_PREFERENCES = {
  incidentAlerts: true,
  approvalNeeded: true,
  deploymentResults: false,
  weeklyDigest: true,
};
const PREFERENCES_EVENT = "opsintel:notifications-preferences";
const DEFAULT_SNAPSHOT = JSON.stringify(DEFAULT_PREFERENCES);
const STORAGE_UNAVAILABLE = "__opsintel_preferences_storage_unavailable__";
let inMemorySnapshot = null;

const EVENTS = [
  { key: "incidentAlerts", title: "Incident opened or escalated", detail: "SEV-1 and SEV-2 only" },
  { key: "approvalNeeded", title: "Approval needed", detail: "pull requests, rollbacks, deploys" },
  { key: "deploymentResults", title: "Every deployment result", detail: "includes staging" },
  { key: "weeklyDigest", title: "Weekly delivery digest", detail: "Mondays 08:00 UTC" },
];

const CHANNELS = [
  { icon: "ri-slack-line", name: "Slack", address: "#ops-alerts", detail: "approval threads enabled" },
  { icon: "ri-mail-line", name: "Email", address: "on-call@northwind.dev", detail: "digest + approvals" },
  { icon: "ri-notification-3-line", name: "PagerDuty", address: "not connected", detail: "SEV-1 escalation" },
];

function isPreferences(value) {
  return value && Object.keys(DEFAULT_PREFERENCES).every((key) => typeof value[key] === "boolean");
}

function readSnapshot() {
  if (inMemorySnapshot !== null) return inMemorySnapshot;
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? DEFAULT_SNAPSHOT;
  } catch {
    return STORAGE_UNAVAILABLE;
  }
}

function subscribe(callback) {
  const onStorage = () => {
    inMemorySnapshot = null;
    callback();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(PREFERENCES_EVENT, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(PREFERENCES_EVENT, callback);
  };
}

function getServerSnapshot() {
  return DEFAULT_SNAPSHOT;
}

function parseSnapshot(snapshot) {
  if (snapshot === STORAGE_UNAVAILABLE) {
    return { preferences: DEFAULT_PREFERENCES, error: "Browser storage is unavailable; using the default preferences." };
  }
  let parsed;
  try {
    parsed = JSON.parse(snapshot);
  } catch {
    return { preferences: DEFAULT_PREFERENCES, error: "Saved preferences are invalid; using the defaults." };
  }

  if (!isPreferences(parsed)) {
    return { preferences: DEFAULT_PREFERENCES, error: "Saved preferences are invalid; using the defaults." };
  }

  return { preferences: parsed, error: "" };
}

export default function NotificationPreferencesView() {
  const snapshot = useSyncExternalStore(subscribe, readSnapshot, getServerSnapshot);
  const storedPreferences = parseSnapshot(snapshot);
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState("");
  const preferences = draft ?? storedPreferences.preferences;

  const toggle = (key) => {
    setDraft((current) => {
      const base = current ?? storedPreferences.preferences;
      return { ...base, [key]: !base[key] };
    });
    setStatus("Unsaved changes.");
  };

  const save = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
      inMemorySnapshot = JSON.stringify(preferences);
      window.dispatchEvent(new CustomEvent(PREFERENCES_EVENT));
      setStatus("Preferences saved in this browser.");
    } catch {
      setStatus("Could not save preferences in this browser.");
    }
  };

  return (
    <>
      <header className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="px-4 py-5 lg:px-8 lg:py-6">
          <div className="flex items-center gap-2">
            <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
            <span className="mono-label text-[#8a918b]">workspace · notification preferences</span>
          </div>
          <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
            Choose what reaches your team.
          </h1>
          <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
            Manage workspace event preferences and review the configured delivery channels.
          </p>
        </div>
      </header>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
          <section className="console-panel overflow-hidden" aria-labelledby="notification-events-heading">
            <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
              <h2 id="notification-events-heading" className="mono-label text-[#8a918b]">events · workspace</h2>
              <span className="mono text-[9px] uppercase tracking-[0.1em] text-[#a8ada7]">preferences</span>
            </div>
            <ul className="divide-y divide-[var(--line)]">
              {EVENTS.map((event) => (
                <li key={event.key} className="flex items-center justify-between gap-4 px-4 py-3">
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-medium text-[#0c1210]">{event.title}</span>
                    <span className="mt-0.5 block text-[11px] text-[#7b837d]">{event.detail}</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-label={event.title}
                    aria-checked={preferences[event.key]}
                    onClick={() => toggle(event.key)}
                    className={`relative h-5 w-9 flex-none cursor-pointer rounded-full transition-colors ${
                      preferences[event.key] ? "bg-[#0f5f4f]" : "bg-[#c6cbc5]"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                        preferences[event.key] ? "translate-x-[18px]" : "translate-x-0.5"
                      }`}
                    />
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] px-4 py-3">
              <p className="mono text-[9px] uppercase tracking-[0.08em] text-[#8a918b]" aria-live="polite">
                {status || storedPreferences.error || "Changes are saved only when you choose Save preferences."}
              </p>
              <button
                type="button"
                onClick={save}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]"
              >
                <i className="ri-save-line text-[13px]" />
                Save preferences
              </button>
            </div>
          </section>

          <section className="console-panel overflow-hidden" aria-labelledby="notification-channels-heading">
            <div className="border-b border-[var(--line)] px-4 py-3">
              <h2 id="notification-channels-heading" className="mono-label text-[#8a918b]">channels</h2>
            </div>
            <ul className="divide-y divide-[var(--line)]">
              {CHANNELS.map((channel) => (
                <li key={channel.name} className="flex items-center gap-3 px-4 py-3">
                  <span className="flex h-7 w-7 flex-none items-center justify-center rounded-[4px] bg-[#f4f2ec] text-[#5d6660]">
                    <i className={`${channel.icon} text-[14px]`} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12px] font-medium text-[#0c1210]">{channel.name}</span>
                    <span className="mono mt-0.5 block truncate text-[9.5px] text-[#7b837d]">{channel.address}</span>
                  </span>
                  <span className="text-right text-[10px] text-[#7b837d]">{channel.detail}</span>
                </li>
              ))}
            </ul>
            <p className="border-t border-[var(--line)] px-4 py-3 text-[10.5px] leading-relaxed text-[#7b837d]">
              Delivery channels are display-only in this demo and are managed by workspace admins.
            </p>
          </section>
        </div>
      </div>
    </>
  );
}
