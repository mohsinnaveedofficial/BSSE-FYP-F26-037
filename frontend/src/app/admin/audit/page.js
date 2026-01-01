"use client";

import { useMemo, useState } from "react";

const events = [
  {
    when: "today 10:32",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Role changed",
    detail: "Divya Osei assigned admin — replaced member role platform-wide",
    target: "d.osei@atlas.dev",
    workspace: "atlas",
    category: "Roles",
    privileged: true,
  },
  {
    when: "today 10:17",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Approval recorded",
    detail: "PR #418 approved, left unmerged for human review",
    target: "checkout-api · INC-2481",
    workspace: "northwind",
    category: "Approvals",
    privileged: true,
  },
  {
    when: "today 10:04",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Workspace suspended",
    detail: "Kestrel Health suspended for unpaid invoice inv-2274",
    target: "kestrel-health",
    workspace: "kestrel",
    category: "Platform",
    privileged: true,
  },
  {
    when: "today 09:58",
    actor: "Mikael Lindqvist",
    role: "ADMIN",
    action: "Member invited",
    detail: "Omar Haddad invited as member, invite pending",
    target: "o.haddad@northwind.dev",
    workspace: "northwind",
    category: "Access",
    privileged: false,
  },
  {
    when: "today 09:52",
    actor: "Mikael Lindqvist",
    role: "ADMIN",
    action: "Role change blocked",
    detail: "Attempt to grant admin refused — policy requires a super admin",
    target: "p.raman@northwind.dev",
    workspace: "northwind",
    category: "Roles",
    privileged: true,
  },
  {
    when: "today 09:40",
    actor: "opsintel",
    role: "ADMIN",
    action: "Deployment started",
    detail: "dpl-8841 canary 25% for checkout-api v2.14.3",
    target: "checkout-api",
    workspace: "northwind",
    category: "Delivery",
    privileged: false,
  },
  {
    when: "today 09:12",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Workspace created",
    detail: "Helio Systems created on the Team plan, ap-south-1",
    target: "helio-systems",
    workspace: "helio",
    category: "Platform",
    privileged: true,
  },
  {
    when: "today 08:58",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Plan changed",
    detail: "Meridian Retail moved from Scale to Enterprise, 20 seats",
    target: "meridian-retail",
    workspace: "meridian",
    category: "Billing",
    privileged: true,
  },
  {
    when: "today 08:46",
    actor: "Mikael Lindqvist",
    role: "ADMIN",
    action: "Integration scope changed",
    detail: "GitHub write scope granted for checkout-api only",
    target: "github",
    workspace: "northwind",
    category: "Integrations",
    privileged: false,
  },
  {
    when: "yesterday 18:22",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Role changed",
    detail: "Theo Nakamura assigned admin — replaced member role",
    target: "t.nakamura@helio.dev",
    workspace: "helio",
    category: "Roles",
    privileged: true,
  },
  {
    when: "yesterday 17:04",
    actor: "Divya Osei",
    role: "ADMIN",
    action: "Rollback executed",
    detail: "payments-worker v1.8.7 → v1.8.6, completed in 54s",
    target: "payments-worker",
    workspace: "atlas",
    category: "Delivery",
    privileged: true,
  },
  {
    when: "yesterday 15:31",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Session policy changed",
    detail: "Maximum session length reduced to 12 hours platform-wide",
    target: "platform policy",
    workspace: "northwind",
    category: "Access",
    privileged: true,
  },
  {
    when: "yesterday 14:12",
    actor: "Mikael Lindqvist",
    role: "ADMIN",
    action: "Member suspended",
    detail: "Lena Fischer suspended, sessions revoked",
    target: "l.fischer@northwind.dev",
    workspace: "northwind",
    category: "Access",
    privileged: true,
  },
  {
    when: "yesterday 12:20",
    actor: "Ellis Karlsson",
    role: "SUPER ADMIN",
    action: "Global integration enabled",
    detail: "Okta SAML enforced for all workspaces",
    target: "okta",
    workspace: "meridian",
    category: "Integrations",
    privileged: true,
  },
  {
    when: "yesterday 11:48",
    actor: "Theo Nakamura",
    role: "ADMIN",
    action: "Integration connected",
    detail: "Loki attached to Helio Systems, 14-day retention",
    target: "loki",
    workspace: "helio",
    category: "Integrations",
    privileged: false,
  },
  {
    when: "2026-11-21 16:20",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Workspace archived",
    detail: "Sandbox workspace northwind-scratch archived",
    target: "northwind-scratch",
    workspace: "northwind",
    category: "Platform",
    privileged: true,
  },
  {
    when: "2026-11-21 14:02",
    actor: "Ellis Karlsson",
    role: "SUPER ADMIN",
    action: "Invoice retry",
    detail: "Dunning retry scheduled for inv-2274 (Kestrel Health)",
    target: "inv-2274",
    workspace: "kestrel",
    category: "Billing",
    privileged: true,
  },
  {
    when: "2026-11-21 10:06",
    actor: "Divya Osei",
    role: "ADMIN",
    action: "Approval rejected",
    detail: "PR #416 changes requested on routing keys",
    target: "payments-worker",
    workspace: "atlas",
    category: "Approvals",
    privileged: true,
  },
  {
    when: "2026-11-20 19:44",
    actor: "Mikael Lindqvist",
    role: "ADMIN",
    action: "Deployment approved",
    detail: "storefront-web v5.2.1 promoted to production",
    target: "storefront-web",
    workspace: "northwind",
    category: "Delivery",
    privileged: false,
  },
  {
    when: "2026-11-20 09:15",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Role changed",
    detail: "Mikael Lindqvist assigned admin — replaced member role",
    target: "m.lindqvist@northwind.dev",
    workspace: "northwind",
    category: "Roles",
    privileged: true,
  },
  {
    when: "2026-11-19 13:02",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Platform integration updated",
    detail: "Slack approval threads enabled for all workspaces",
    target: "slack",
    workspace: "northwind",
    category: "Integrations",
    privileged: true,
  },
];

const categories = [
  "All",
  "Roles",
  "Access",
  "Approvals",
  "Delivery",
  "Integrations",
  "Billing",
  "Platform",
];
const workspaces = [
  ["All workspaces", "All"],
  ["Northwind", "northwind"],
  ["Atlas", "atlas"],
  ["Helio", "helio"],
  ["Meridian", "meridian"],
  ["Kestrel", "kestrel"],
];

function Mono({ children, className = "" }) {
  return (
    <span
      className={`font-mono text-[9px] uppercase tracking-[.14em] ${className}`}
    >
      {children}
    </span>
  );
}

function exportEvents(rows) {
  const columns = [
    "when",
    "actor",
    "role",
    "action",
    "detail",
    "target",
    "workspace",
    "category",
    "privileged",
  ];
  const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
  const csv = [
    columns.join(","),
    ...rows.map((row) => columns.map((column) => quote(row[column])).join(",")),
  ].join("\r\n");
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "opsintel-audit-log.csv";
  link.click();
  URL.revokeObjectURL(url);
}

export default function AuditPage() {
  const [category, setCategory] = useState("All");
  const [workspace, setWorkspace] = useState("All");
  const [privilegedOnly, setPrivilegedOnly] = useState(false);
  const [query, setQuery] = useState("");
  const visibleEvents = useMemo(() => {
    const search = query.trim().toLowerCase();
    return events.filter(
      (event) =>
        (category === "All" || event.category === category) &&
        (workspace === "All" || event.workspace === workspace) &&
        (!privilegedOnly || event.privileged) &&
        (!search ||
          [
            event.when,
            event.actor,
            event.role,
            event.action,
            event.detail,
            event.target,
            event.workspace,
          ].some((value) => value.toLowerCase().includes(search))),
    );
  }, [category, workspace, privilegedOnly, query]);

  return (
    <main className="console-in min-w-0 flex-1">
      <section className="border-b border-[#e3dfd5] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-8 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[#176454]" />
              <Mono className="text-[9px] text-[#68736b]">
                Platform administration · Audit
              </Mono>
              <Mono className="ml-1 text-[8px] text-[#a4a8a1]">
                21 events · retained 90 days
              </Mono>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-.02em] text-[#0c1210] lg:text-[30px]">
              Every privileged action, on the record.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Role changes, approvals, workspace provisioning and access policy,
              with the actor and the role they held at the time.
            </p>
          </div>
          <button
            type="button"
            onClick={() => exportEvents(visibleEvents)}
            className="inline-flex h-[33px] w-fit flex-none items-center gap-1.5 rounded-[4px] border border-[#dcd9d1] bg-[#fbfaf6] px-4 text-[10px] font-medium text-[#343c36] transition-colors hover:bg-white"
          >
            <i className="ri-download-line text-[12px]" />
            Export
          </button>
        </div>
      </section>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div className="flex flex-col gap-3 border-b border-[#dedbd3] pb-3">
          <div className="flex flex-wrap items-center justify-start gap-2">
            <div
              role="group"
              aria-label="Audit category"
              className="flex flex-wrap items-center gap-0 rounded-[5px] border border-[#e2dfd7] bg-[#f7f5ef] p-[2px]"
            >
              {categories.map((item) => (
                <button
                  type="button"
                  key={item}
                  aria-pressed={category === item}
                  onClick={() => setCategory(item)}
                  className={`h-[22px] rounded-[3px] px-2.5 font-mono text-[9.65px] tracking-[.08em] transition-colors ${category === item ? "bg-[#111713] text-[#f8f7f2] shadow-sm" : "text-[#858c84] hover:bg-white hover:text-[#343d36]"}`}
                >
                  {item}
                </button>
              ))}
            </div>
            <label className="flex h-[24px] cursor-pointer items-center gap-2 rounded-[4px] border border-[#dedbd3] px-2 font-mono text-[9px] uppercase tracking-[.08em] text-[#6d756f]">
              <input
                type="checkbox"
                checked={privilegedOnly}
                onChange={(event) => setPrivilegedOnly(event.target.checked)}
                className="h-3.5 w-3.5 accent-[#0f5f4f]"
              />
              Privileged only
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Workspace"
              className="flex flex-wrap items-center gap-0 rounded-[5px] border border-[#e2dfd7] bg-[#f7f5ef] p-[2px]"
            >
              {workspaces.map(([label, value]) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={workspace === value}
                  onClick={() => setWorkspace(value)}
                  className={`h-[22px] rounded-[3px] px-2.5 font-mono text-[9.95px] tracking-[.06em] transition-colors ${workspace === value ? "bg-[#111713] text-[#f8f7f2] shadow-sm" : "text-[#858c84] hover:bg-white hover:text-[#343d36]"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="flex h-[28px] min-w-[220px] flex-1 items-center gap-2 rounded-[4px] border border-[#dedbd3] bg-white px-2 text-[#a8ada7] focus-within:border-[#a9b9ad] lg:max-w-[258px]">
              <i className="ri-search-line text-[12px]" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search actor, action or target"
                aria-label="Search audit log"
                className="min-w-0 flex-1 bg-transparent text-[11.5px] text-[#384139] outline-none placeholder:text-[#a8ada7]"
              />
            </label>
          </div>
        </div>

        <section className="mt-4 overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
          <div className="flex h-[38px] items-center justify-between border-b border-[#e3dfd5] px-4">
            <Mono className="text-[#858d86]">Event stream</Mono>
            <Mono className="text-[8px] text-[#a1a59e]">
              {visibleEvents.length} shown
            </Mono>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table w-full min-w-[860px] table-fixed border-collapse text-left">
              <colgroup>
                <col style={{ width: "15.52%" }} />
                <col style={{ width: "14.15%" }} />
                <col style={{ width: "33.15%" }} />
                <col style={{ width: "15.02%" }} />
                <col style={{ width: "11.42%" }} />
                <col style={{ width: "10.74%" }} />
              </colgroup>
              <thead>
                <tr className="h-[30.5px] border-b border-[#dcd9d1]">
                  {[
                    "When",
                    "Actor",
                    "Action",
                    "Target",
                    "Workspace",
                    "Class",
                  ].map((heading) => (
                    <th
                      key={heading}
                      className="px-3.5 font-mono text-[8px] font-normal uppercase tracking-[.14em] text-[#8c928c]"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleEvents.map((event, index) => (
                  <tr
                    key={`${event.when}-${event.action}`}
                    className="border-b border-[#e5e2da] transition-colors last:border-0 hover:bg-white/70"
                  >
                    <td className="whitespace-nowrap px-3.5 py-[11px] font-mono text-[10px] tabular-nums text-[#818981]">
                      {event.when}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-[11px]">
                      <span className="block text-[11.5px] text-[#0c1210]">
                        {event.actor}
                      </span>
                      <span
                        className={`mt-[1px] flex w-fit rounded-[3px] px-2 py-[2.8px] font-mono text-[9px] tracking-[.04em] ${event.role === "SUPER ADMIN" ? "bg-[#111713] text-[#f8f7f2]" : "bg-[#e8f1eb] text-[#176454]"}`}
                      >
                        {event.role}
                      </span>
                    </td>
                    <td className="px-3.5 py-[11px]">
                      <span className="block text-[11.5px] text-[#0c1210]">
                        {event.action}
                      </span>
                      <span className="block max-w-[34ch] text-[10.5px] leading-snug text-[#8a918b]">
                        {event.detail}
                      </span>
                    </td>
                    <td
                      className="max-w-[170px] truncate px-3.5 py-[11px] font-mono text-[10px] text-[#727a73]"
                      title={event.target}
                    >
                      {event.target}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-[11px] font-mono text-[10px] text-[#7c847d]">
                      {event.workspace}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-[11px] text-right font-mono text-[8.5px] tracking-[.08em]">
                      <span
                        className={
                          event.privileged ? "text-[#96711f]" : "text-[#92978f]"
                        }
                      >
                        {event.privileged ? "PRIVILEGED" : "STANDARD"}
                      </span>
                    </td>
                  </tr>
                ))}
                {visibleEvents.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-12 text-center text-[10px] text-[#899089]"
                    >
                      No audit events match these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        <div className="flex min-h-[34px] flex-wrap items-center justify-between gap-2 px-1 pt-2.5">
          <Mono className="text-[7px] tracking-[.11em] text-[#92978f]">
            Append-only · actor identity captured at write time
          </Mono>
          <Mono className="text-[7px] tracking-[.11em] text-[#a1a69f]">
            UTC
          </Mono>
        </div>
      </div>
    </main>
  );
}
