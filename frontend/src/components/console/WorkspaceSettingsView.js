"use client";

import { useMemo, useState } from "react";

const tabs = ["General", "Notifications", "Security & access", "Audit log"];
const events = [
  ["Incident opened or escalated", "SEV-1 AND SEV-2 ONLY", true],
  ["Approval needed", "PULL REQUESTS, ROLLBACKS, DEPLOYS", true],
  ["Every deployment result", "INCLUDES STAGING", false],
  ["Weekly delivery digest", "MONDAYS 08:00 UTC", true],
];
const audit = [
  [
    "today 10:17",
    "Ruth Okafor",
    "SUPER ADMIN",
    "Approval recorded",
    "PR #418 approved, left unmerged for human review",
    "checkout-api · INC-2481",
    "PRIVILEGED",
    "Approvals",
  ],
  [
    "today 09:58",
    "Mikael Lindqvist",
    "ADMIN",
    "Member invited",
    "Omar Haddad invited as member, invite pending",
    "o.haddad@northwind.dev",
    "STANDARD",
    "Access",
  ],
  [
    "today 09:52",
    "Mikael Lindqvist",
    "ADMIN",
    "Role change blocked",
    "Attempt to grant admin refused — policy requires a super admin",
    "p.raman@northwind.dev",
    "PRIVILEGED",
    "Roles",
  ],
  [
    "today 09:40",
    "opsintel",
    "ADMIN",
    "Deployment started",
    "dpl-8841 canary 25% for checkout-api v2.14.3",
    "checkout-api",
    "STANDARD",
    "Delivery",
  ],
  [
    "today 08:46",
    "Mikael Lindqvist",
    "ADMIN",
    "Integration scope changed",
    "GitHub write scope granted for checkout-api only",
    "github",
    "STANDARD",
    "Integrations",
  ],
  [
    "yesterday 15:31",
    "Ruth Okafor",
    "SUPER ADMIN",
    "Session policy changed",
    "Maximum session length reduced to 12 hours platform-wide",
    "platform policy",
    "PRIVILEGED",
    "Access",
  ],
  [
    "yesterday 14:12",
    "Mikael Lindqvist",
    "ADMIN",
    "Member suspended",
    "Lena Fischer suspended, sessions revoked",
    "l.fischer@northwind.dev",
    "PRIVILEGED",
    "Access",
  ],
  [
    "2026-11-21 16:20",
    "Ruth Okafor",
    "SUPER ADMIN",
    "Workspace archived",
    "Sandbox workspace northwind-scratch archived",
    "northwind-scratch",
    "PRIVILEGED",
    "Access",
  ],
  [
    "2026-11-20 19:44",
    "Mikael Lindqvist",
    "ADMIN",
    "Deployment approved",
    "storefront-web v5.2.1 promoted to production",
    "storefront-web",
    "STANDARD",
    "Delivery",
  ],
  [
    "2026-11-20 09:15",
    "Ruth Okafor",
    "SUPER ADMIN",
    "Role changed",
    "Mikael Lindqvist assigned admin — replaced member role",
    "m.lindqvist@northwind.dev",
    "PRIVILEGED",
    "Roles",
  ],
  [
    "2026-11-19 13:02",
    "Ruth Okafor",
    "SUPER ADMIN",
    "Platform integration updated",
    "Slack approval threads enabled for all workspaces",
    "slack",
    "PRIVILEGED",
    "Integrations",
  ],
];
const matrix = [
  ["PLATFORM ADMINISTRATION", ""],
  ["View platform overview", 1, 0, 0],
  ["Create, suspend and manage workspaces", 1, 0, 0],
  ["Manage every account", 1, 0, 0],
  ["Assign platform and account roles", 1, 0, 0],
  ["Manage plans, subscriptions and billing", 1, 0, 0],
  ["Manage global integrations", 1, 0, 0],
  ["Monitor platform health", 1, 0, 0],
  ["Read platform audit log", 1, 0, 0],
  ["Manage platform settings", 1, 0, 0],
  ["WORKSPACE ADMINISTRATION", ""],
  ["View workspace members", 1, 1, 0],
  ["Invite and remove members", 1, 1, 0],
  ["Change workspace settings", 1, 1, 0],
  ["Connect repositories", 1, 1, 0],
  ["Manage generated DevOps config", 1, 1, 0],
  ["Connect workspace integrations", 1, 1, 0],
  ["Manage session and access policy", 1, 1, 0],
  ["Read workspace audit log", 1, 1, 0],
  ["DELIVERY AND RESPONSE", ""],
  ["Trigger deployments", 1, 1, 0],
  ["Approve AI-generated fixes", 1, 1, 0],
  ["Approve rollback execution", 1, 1, 0],
  ["Decide approval requests", 1, 1, 0],
  ["View repositories", 1, 1, 1],
  ["View logs, metrics and health", 1, 1, 1],
  ["View incidents and investigations", 1, 1, 1],
];

function Label({ children, className = "" }) {
  return (
    <div className={`mono-label text-[#8a918b] ${className}`}>{children}</div>
  );
}
function Panel({ title, children, className = "" }) {
  return (
    <section
      className={`overflow-hidden rounded-[6px] border border-[#e3dfd5] bg-[#fbf9f4] ${className}`}
    >
      <div className="border-b border-[#e3dfd5] px-4 py-3">
        <Label>{title}</Label>
      </div>
      {children}
    </section>
  );
}
function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative h-[19px] w-[34px] shrink-0 rounded-full transition-colors ${checked ? "bg-[#0c1210]" : "bg-[#c9c8c0]"}`}
    >
      <span
        className={`absolute top-[3px] h-[13px] w-[13px] rounded-full bg-white transition-transform ${checked ? "translate-x-[18px]" : "translate-x-[3px]"}`}
      />
    </button>
  );
}

export default function WorkspaceSettingsView() {
  const [tab, setTab] = useState("General");
  const [retention, setRetention] = useState("30d");
  const [session, setSession] = useState("12h");
  const [selectedEnv, setSelectedEnv] = useState([
    "production",
    "staging",
    "preview",
  ]);
  const [switches, setSwitches] = useState(events.map((e) => e[2]));
  const [twoPerson, setTwoPerson] = useState(true);
  const [dialog, setDialog] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const filteredAudit = useMemo(
    () =>
      audit.filter(
        (row) =>
          (filter === "All" || row[7] === filter) &&
          (!search ||
            row.join(" ").toLowerCase().includes(search.toLowerCase())),
      ),
    [filter, search],
  );
  const flash = (message) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3500);
  };
  const toggleEnv = (env) =>
    setSelectedEnv((old) =>
      old.includes(env) ? old.filter((x) => x !== env) : [...old, env],
    );

  return (
    <div className="min-h-screen bg-[#f8f7f2] text-[#111815]">
      <section className="border-b border-[#e3dfd5] px-0 pb-4 pt-4 md:px-0 md:pb-5 md:pt-5">
        <div className="mx-auto max-w-[1160px]">
          <div className="mono flex items-center gap-2 text-[10px] tracking-[.12em] text-[#777f79]">
            <span className="h-1 w-1 rounded-full bg-[#36735e]" />{" "}
            NORTHWIND-LABS <span className="text-[#c2c4bd]">·</span> SETTINGS{" "}
            <span className="normal-case tracking-normal">plan Scale</span>
          </div>
          <h1 className="mt-[9px] text-[25px] font-normal leading-[1.2] tracking-[-.035em] sm:text-[28px]">
            Workspace configuration.
          </h1>
          <div className="mt-1 max-w-[690px] text-[13px] leading-[1.65] text-[#68716b]">
            Delivery policy, notifications and access control for this
            workspace. Platform-wide settings live in platform administration.
          </div>
          <span className="mono mt-4 inline-flex items-center gap-1 rounded-[3px] bg-[#0c1210] px-2 py-[4px] text-[9px] font-medium tracking-[.08em] text-[#f4f2ec]">
            <i className="ri-shield-user-line" /> SUPER ADMIN
          </span>
        </div>
      </section>

      <main className="mx-auto max-w-[1160px] px-0 pb-36 pt-5 md:px-0 md:pt-5">
        <div
          role="tablist"
          aria-label="Settings sections"
          className="mb-5 grid grid-cols-2 gap-[2px] rounded-[5px] border border-[#e3dfd5] bg-[#f5f3ed] p-[3px] sm:flex sm:w-fit"
        >
          {tabs.map((x) => (
            <button
              key={x}
              role="tab"
              aria-selected={tab === x}
              onClick={() => setTab(x)}
              className={`whitespace-nowrap rounded-[3px] px-4 py-[6px] font-mono text-[10px] tracking-[.04em] transition-colors sm:min-w-[124px] ${tab === x ? "bg-[#0c1210] text-[#f4f2ec]" : "text-[#6d756f] hover:text-[#0c1210]"}`}
            >
              {x}
            </button>
          ))}
        </div>
        {tab === "General" && (
          <div className="space-y-5">
            <Panel title="WORKSPACE IDENTITY">
              <div className="grid grid-cols-1 gap-x-4 gap-y-4 p-4 md:grid-cols-2 md:px-4 md:py-4">
                <label className="block">
                  <Label className="mb-2">NAME</Label>
                  <input
                    defaultValue="Northwind Labs"
                    aria-label="Name"
                    className="h-[36px] w-full rounded-[4px] border border-[#cdc8bb] bg-white px-[10px] text-[12px] outline-none focus:border-[#0f5f4f] focus:ring-2 focus:ring-[#0f5f4f]/10"
                  />
                </label>
                <label className="block">
                  <Label className="mb-2">SLUG</Label>
                  <input
                    defaultValue="northwind-labs"
                    aria-label="Slug"
                    className="h-[36px] w-full rounded-[4px] border border-[#cdc8bb] bg-white px-[10px] text-[12px] outline-none focus:border-[#0f5f4f] focus:ring-2 focus:ring-[#0f5f4f]/10"
                  />
                </label>
                <div>
                  <Label className="mb-2">REGION</Label>
                  <div className="flex h-[36px] items-center gap-2 rounded-[4px] border border-[#e3dfd5] bg-[#f3f1eb] px-[10px] text-[12px] text-[#606962]">
                    <i className="ri-global-line text-[14px]" /> eu-west-1{" "}
                    <span className="mono ml-auto text-[8px] tracking-[.1em] text-[#8a918b]">
                      FIXED BY PLAN
                    </span>
                  </div>
                </div>
                <div>
                  <Label className="mb-2">LOG RETENTION</Label>
                  <div className="flex h-[36px] items-center gap-1 rounded-[4px] border border-[#e3dfd5] bg-[#f5f3ed] p-[3px]">
                    {["14d", "30d", "90d"].map((x) => (
                      <button
                        key={x}
                        onClick={() => setRetention(x)}
                        className={`rounded-[3px] px-2 py-1 font-mono text-[9px] ${retention === x ? "bg-[#0c1210] text-white" : "text-[#626a64]"}`}
                      >
                        {x}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <Label className="mb-2">ENVIRONMENTS</Label>
                  <div className="flex flex-wrap gap-2">
                    {["production", "staging", "preview", "sandbox"].map(
                      (x) => (
                        <button
                          key={x}
                          onClick={() => toggleEnv(x)}
                          className={`rounded-[4px] border px-[10px] py-[6px] font-mono text-[10px] ${selectedEnv.includes(x) ? "border-[#d6e3d8] bg-[#edf3eb] text-[#386651]" : "border-[#e3dfd5] bg-white text-[#8a918b]"}`}
                        >
                          <span className="mr-1">
                            {selectedEnv.includes(x) ? "●" : "○"}
                          </span>
                          {x}
                        </button>
                      ),
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e3dfd5] pt-4">
                  <span className="mono text-[9px] tracking-[.1em] text-[#8a918b]">
                    SIMULATED SAVE
                  </span>
                  <button
                    onClick={() =>
                      flash("Workspace settings saved in this demo.")
                    }
                    className="rounded-[4px] bg-[#0c1210] px-4 py-[8px] text-[11px] text-[#f4f2ec] hover:bg-[#18241f]"
                  >
                    Save changes
                  </button>
                </div>
              </div>
            </Panel>
            <Panel title="WORKSPACE FACTS">
              <dl className="grid grid-cols-2 gap-px bg-[#e3dfd5] sm:grid-cols-4">
                {[
                  ["PLAN", "Scale"],
                  ["REPOSITORIES", "6"],
                  ["MEMBERS", "8"],
                  ["STATUS", "Attention"],
                ].map(([a, b]) => (
                  <div key={a} className="bg-[#fbf9f4] px-4 py-4">
                    <Label className="mb-2">{a}</Label>
                    <dd className="text-[14px]">{b}</dd>
                  </div>
                ))}
              </dl>
            </Panel>
            <section className="overflow-hidden rounded-[6px] border border-[#ead9d1] bg-[#fbf9f4]">
              <div className="border-b border-[#ead9d1] px-4 py-3">
                <Label className="text-[#b15b43]">DANGER ZONE</Label>
              </div>
              <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f8e9e2] text-[#b65339]">
                    <i className="ri-archive-line" />
                  </span>
                  <p className="max-w-[600px] text-[12px] leading-[1.6] text-[#68716b]">
                    Archiving stops delivery and detaches integrations. History
                    is retained for 30 days.
                  </p>
                </div>
                <button
                  onClick={() => setDialog("archive")}
                  className="shrink-0 rounded-[4px] border border-[#d8a292] px-3 py-[7px] font-mono text-[9px] tracking-[.07em] text-[#a84c35] hover:bg-[#fff4ef]"
                >
                  ARCHIVE WORKSPACE
                </button>
              </div>
            </section>
          </div>
        )}

        {tab === "Notifications" && (
          <div className="space-y-5">
            <Panel title="EVENTS WORKSPACE">
              <div className="divide-y divide-[#e3dfd5]">
                {events.map(([name, meta], i) => (
                  <div
                    key={name}
                    className="flex items-center justify-between gap-4 px-4 py-[15px] md:px-5"
                  >
                    <div>
                      <div className="text-[12px] font-medium">{name}</div>
                      <Label className="mt-1 text-[8.5px]">{meta}</Label>
                    </div>
                    <Toggle
                      checked={switches[i]}
                      onChange={() =>
                        setSwitches(switches.map((x, j) => (j === i ? !x : x)))
                      }
                      label={name}
                    />
                  </div>
                ))}
              </div>
              <div className="flex justify-end border-t border-[#e3dfd5] p-4">
                <button
                  onClick={() => flash("Notification preferences saved.")}
                  className="rounded-[4px] bg-[#0c1210] px-4 py-2 text-[11px] text-[#f4f2ec]"
                >
                  Save preferences
                </button>
              </div>
            </Panel>
            <Panel title="CHANNELS">
              <div className="divide-y divide-[#e3dfd5]">
                {[
                  [
                    "ri-slack-line",
                    "Slack",
                    "#ops-alerts",
                    "APPROVAL THREADS ENABLED",
                  ],
                  [
                    "ri-mail-line",
                    "Email",
                    "on-call@northwind.dev",
                    "DIGEST + APPROVALS",
                  ],
                  [
                    "ri-notification-3-line",
                    "PagerDuty",
                    "not connected",
                    "SEV-1 ESCALATION",
                  ],
                ].map(([icon, name, value, meta]) => (
                  <div key={name} className="flex items-center gap-3 px-4 py-4">
                    <span className="flex h-8 w-8 items-center justify-center rounded-[4px] border border-[#e3dfd5] bg-white text-[#525a55]">
                      <i className={icon} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-medium">
                        {name}{" "}
                        <span className="ml-1 font-normal text-[#68716b]">
                          {value}
                        </span>
                      </div>
                      <Label className="mt-1 text-[8.5px]">{meta}</Label>
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
            <div className="flex items-center gap-2 rounded-[5px] border border-[#e3dfd5] bg-[#f3f1eb] px-4 py-3 text-[11px] text-[#707872]">
              <i className="ri-lock-line" /> Managed by workspace admins
            </div>
          </div>
        )}

        {tab === "Security & access" && (
          <div className="space-y-5">
            <Panel title="SESSION POLICY WORKSPACE">
              <div className="space-y-5 p-4 md:p-5">
                <div>
                  <Label className="mb-2">MAXIMUM SESSION LENGTH</Label>
                  <div className="flex gap-2">
                    {["8h", "12h", "24h"].map((x) => (
                      <button
                        key={x}
                        onClick={() => setSession(x)}
                        className={`rounded-[4px] border px-3 py-[6px] font-mono text-[10px] ${session === x ? "border-[#0c1210] bg-[#0c1210] text-white" : "border-[#e3dfd5] bg-white text-[#626a64]"}`}
                      >
                        {x}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-4 border-t border-[#e3dfd5] pt-4">
                  <div>
                    <div className="text-[12px]">
                      Two-person approval for production rollbacks
                    </div>
                    <Label className="mt-1 text-[8px]">
                      ADMIN + ONE OTHER ADMIN
                    </Label>
                  </div>
                  <Toggle
                    checked={twoPerson}
                    onChange={() => setTwoPerson(!twoPerson)}
                    label="Two-person approval"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-[#e3dfd5] pt-4">
                  <div>
                    <div className="text-[12px]">Single sign-on</div>
                    <Label className="mt-1 text-[8px]">
                      ENFORCED AT PLATFORM LEVEL · SAML ON
                    </Label>
                  </div>
                  <button className="rounded-[4px] border border-[#e3dfd5] bg-[#f3f1eb] px-3 py-2 font-mono text-[9px] text-[#68716b]">
                    ENFORCED
                  </button>
                </div>
                <div className="flex justify-end border-t border-[#e3dfd5] pt-4">
                  <button
                    onClick={() => flash("Security policy saved.")}
                    className="rounded-[4px] bg-[#0c1210] px-4 py-2 text-[11px] text-[#f4f2ec]"
                  >
                    Save policy
                  </button>
                </div>
              </div>
            </Panel>
            <Panel title="ROLE MODEL SUPER ADMIN">
              <div className="grid divide-y divide-[#e3dfd5] md:grid-cols-3 md:divide-x md:divide-y-0">
                {[
                  [
                    "SUPER ADMIN",
                    "Owns the platform: every workspace, every account, billing, global policy and audit.",
                  ],
                  [
                    "ADMIN",
                    "Runs a single workspace: members, repositories, delivery, approvals and settings.",
                  ],
                  [
                    "MEMBER",
                    "Reads and investigates assigned projects. Cannot approve privileged changes.",
                  ],
                ].map(([name, desc]) => (
                  <div key={name} className="p-4">
                    <div className="mono text-[10px] tracking-[.12em]">
                      {name}
                    </div>
                    <p className="mt-2 text-[11px] leading-[1.65] text-[#68716b]">
                      {desc}
                    </p>
                  </div>
                ))}
              </div>
              <div className="border-t border-[#e3dfd5] px-4 py-3">
                <Label className="text-[8px]">
                  EACH ACCOUNT HOLDS ONE ROLE · CHANGING IT REPLACES THE
                  PREVIOUS ROLE
                </Label>
              </div>
            </Panel>
            <Panel title="PERMISSION MATRIX CAPABILITY × ROLE">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#e3dfd5] bg-[#f5f3ed]">
                      {["CAPABILITY", "SUPER ADMIN", "ADMIN", "MEMBER"].map(
                        (x) => (
                          <th
                            key={x}
                            className="px-3 py-2.5 font-mono text-[9px] font-normal tracking-[.1em] text-[#8a918b]"
                          >
                            {x}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.map((r, i) =>
                      r.length === 2 ? (
                        <tr
                          key={i}
                          className="border-b border-[#e3dfd5] bg-[#f5f3ed]"
                        >
                          <th
                            colSpan={4}
                            className="px-3 py-2 text-left font-mono text-[9px] font-normal tracking-[.12em] text-[#788079]"
                          >
                            {r[0]}
                          </th>
                        </tr>
                      ) : (
                        <tr
                          key={i}
                          className="border-b border-[#e3dfd5] last:border-0"
                        >
                          <td className="px-3 py-2.5 text-[11px]">{r[0]}</td>
                          {r.slice(1).map((allowed, j) => (
                            <td
                              key={j}
                              className="px-3 py-2.5 text-center text-[12px]"
                            >
                              {allowed ? (
                                <span className="text-[#34725d]">✣</span>
                              ) : (
                                <span className="text-[#c0c2bb]">—</span>
                              )}
                            </td>
                          ))}
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>
        )}

        {tab === "Audit log" && (
          <div className="overflow-hidden rounded-[6px] border border-[#e3dfd5] bg-[#fbf9f4]">
            <div className="flex flex-wrap gap-1 border-b border-[#e3dfd5] p-3">
              {[
                "All",
                "Roles",
                "Access",
                "Approvals",
                "Integrations",
                "Delivery",
              ].map((x) => (
                <button
                  key={x}
                  onClick={() => setFilter(x)}
                  className={`rounded-[3px] px-3 py-[6px] font-mono text-[9px] ${filter === x ? "bg-[#0c1210] text-[#f4f2ec]" : "text-[#737b75] hover:bg-[#f1efe9]"}`}
                >
                  {x}
                </button>
              ))}
            </div>
            <div className="border-b border-[#e3dfd5] p-3">
              <label className="flex h-[34px] max-w-[360px] items-center gap-2 rounded-[4px] border border-[#cdc8bb] bg-white px-2.5 text-[#858c86]">
                <i className="ri-search-line text-[13px]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search audit log"
                  aria-label="Search audit log"
                  className="w-full bg-transparent text-[11px] text-[#111815] outline-none placeholder:text-[#9aa19b]"
                />
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#e3dfd5] bg-[#f5f3ed]">
                    {["WHEN", "ACTOR", "ACTION", "TARGET", "PRIVILEGE"].map(
                      (x) => (
                        <th
                          key={x}
                          className="px-3 py-2.5 font-mono text-[8.5px] font-normal tracking-[.12em] text-[#8a918b]"
                        >
                          {x}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {filteredAudit.map((r, i) => (
                    <tr
                      key={i}
                      className="border-b border-[#e3dfd5] last:border-0 hover:bg-white"
                    >
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-[9px] text-[#737b75]">
                        {r[0]}
                      </td>
                      <td className="px-3 py-3">
                        <div className="whitespace-nowrap text-[10px]">
                          {r[1]}
                        </div>
                        <Label className="mt-1 text-[7.5px]">{r[2]}</Label>
                      </td>
                      <td className="px-3 py-3">
                        <div className="whitespace-nowrap text-[10px] font-medium">
                          {r[3]}
                        </div>
                        <div className="max-w-[310px] text-[9px] leading-4 text-[#737b75]">
                          {r[4]}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-[9px] text-[#59625b]">
                        {r[5]}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`mono rounded-[3px] px-1.5 py-1 text-[7px] tracking-[.08em] ${r[6] === "PRIVILEGED" ? "bg-[#f5e8e1] text-[#a75038]" : "bg-[#edf1e9] text-[#47745b]"}`}
                        >
                          {r[6]}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredAudit.length === 0 && (
                <div className="p-8 text-center text-[12px] text-[#737b75]">
                  No audit events found.
                </div>
              )}
            </div>
            <div className="border-t border-[#e3dfd5] px-4 py-3">
              <Label className="text-[8px]">
                {filteredAudit.length} EVENTS · RETAINED 90 DAYS IMMUTABLE
              </Label>
            </div>
          </div>
        )}
      </main>

      {notice && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-[70] -translate-x-1/2 rounded-md border border-[#d8e7da] bg-[#f3f7f0] px-4 py-3 text-[12px] text-[#365c45] shadow-lg"
        >
          {notice}
        </div>
      )}
      {dialog === "archive" && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[70] flex max-w-[min(440px,calc(100vw-40px))] items-start gap-3 rounded-[6px] border border-[#e3dfd5] bg-[#fbf9f4] p-4 shadow-[0_18px_40px_-20px_rgba(12,18,16,.35)]"
        >
          <span className="mt-0.5 text-[#bb6248]">
            <i className="ri-information-line text-[16px]" />
          </span>
          <div className="flex-1 text-[12px] leading-[1.6] text-[#525a55]">
            Archive request blocked in the demo. A real archive requires
            platform administrator confirmation.
          </div>
          <button
            onClick={() => setDialog("")}
            className="rounded-[3px] border border-[#e3dfd5] px-2.5 py-1 text-[10px] text-[#3b443e]"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
