const workspaces = [
  {
    name: "Northwind Labs",
    slug: "northwind-labs",
    region: "eu-west-1",
    plan: "Scale",
    members: "9 / 10",
    admins: 3,
    state: "Active",
  },
  {
    name: "Atlas Commerce",
    slug: "atlas-commerce",
    region: "us-east-1",
    plan: "Team",
    members: "4 / 6",
    admins: 3,
    state: "Active",
  },
  {
    name: "Helio Systems",
    slug: "helio-systems",
    region: "ap-south-1",
    plan: "Team",
    members: "4 / 5",
    admins: 3,
    state: "Active",
  },
  {
    name: "Meridian Retail",
    slug: "meridian-retail",
    region: "eu-central-1",
    plan: "Enterprise",
    members: "5 / 20",
    admins: 3,
    state: "Active",
  },
  {
    name: "Kestrel Health",
    slug: "kestrel-health",
    region: "us-west-2",
    plan: "Scale",
    members: "3 / 8",
    admins: 2,
    state: "Suspended",
  },
];

const health = [
  {
    name: "control-plane",
    detail: "api, websocket, scheduler",
    uptime: "99.99",
    icon: "ri-cpu-line",
    points: "0,20 8,18 16,20 24,10 32,13 40,9 48,12 56,4 64,8 72,5 80,8 88,2",
  },
  {
    name: "investigation workers",
    detail: "18 workers · queue 0",
    uptime: "99.97",
    icon: "ri-radar-line",
    points: "0,17 8,16 16,18 24,12 32,14 40,7 48,11 56,5 64,9 72,4 80,8 88,3",
  },
  {
    name: "attribution index",
    detail: "rebuild every 15 min",
    uptime: "99.95",
    icon: "ri-git-branch-line",
    points: "0,19 8,16 16,17 24,11 32,15 40,9 48,12 56,4 64,7 72,6 80,9 88,2",
  },
  {
    name: "sandbox fleet",
    detail: "us-east-1 pool at 86%",
    uptime: "99.71",
    icon: "ri-server-line",
    points: "0,20 8,19 16,14 24,17 32,8 40,13 48,10 56,5 64,11 72,4 80,6 88,2",
  },
];

const activity = [
  {
    time: "today 10:32",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Role changed",
    detail: "Divya Osei assigned admin — replaced member role platform-wide",
    workspace: "atlas",
    icon: "ri-user-settings-line",
  },
  {
    time: "today 10:17",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Approval recorded",
    detail: "PR #418 approved, left unmerged for human review",
    workspace: "northwind",
    icon: "ri-git-pull-request-line",
  },
  {
    time: "today 10:04",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Workspace suspended",
    detail: "Kestrel Health suspended for unpaid invoice inv-2274",
    workspace: "kestrel",
    icon: "ri-pause-circle-line",
  },
  {
    time: "today 09:52",
    actor: "Mikael Lindqvist",
    role: "ADMIN",
    action: "Role change blocked",
    detail: "Attempt to grant admin refused — policy requires a super admin",
    workspace: "northwind",
    icon: "ri-shield-keyhole-line",
  },
  {
    time: "today 09:12",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Workspace created",
    detail: "Helio Systems created on the Team plan, ap-south-1",
    workspace: "helio",
    icon: "ri-add-circle-line",
  },
  {
    time: "today 08:58",
    actor: "Ruth Okafor",
    role: "SUPER ADMIN",
    action: "Plan changed",
    detail: "Meridian Retail moved from Scale to Enterprise, 20 seats",
    workspace: "meridian",
    icon: "ri-bill-line",
  },
];

const adminLinks = [
  [
    "ri-building-4-line",
    "Workspace records",
    "PROVISION, SUSPEND, INSPECT",
    "workspaces",
  ],
  [
    "ri-user-settings-line",
    "Accounts & roles",
    "ONE ROLE PER ACCOUNT",
    "users",
  ],
  [
    "ri-bank-card-line",
    "Plans & billing",
    "PRICING, INVOICES, DUNNING",
    "billing",
  ],
  [
    "ri-heart-pulse-line",
    "Platform health",
    "REGIONS AND WORKER FLEET",
    "monitoring",
  ],
  ["ri-links-line", "Global integrations", "SHARED CONNECTORS", "integrations"],
  ["ri-settings-3-line", "System settings", "IDENTITY AND POLICY", "settings"],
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

function SectionTitle({ children, action, href = "#" }) {
  return (
    <div className="flex h-[38px] items-center justify-between border-b border-[#e5e2da] px-4 sm:px-4">
      <Mono className="text-[#838981]">{children}</Mono>
      {action && (
        <a
          href={href}
          className="font-mono text-[9px] font-medium uppercase tracking-[.12em] text-[#176454] transition-colors hover:text-[#0b3e32]"
        >
          {action} <i className="ri-arrow-right-up-line ml-1" />
        </a>
      )}
    </div>
  );
}

function Metric({ label, value, note, icon, accent = false }) {
  return (
    <div className="group flex min-h-[89px] flex-col justify-center bg-[#fbfaf6] px-4 py-3 transition-colors hover:bg-white">
      <div className="flex items-center justify-between gap-3">
        <Mono className="text-[9px] text-[#899089]">{label}</Mono>
        <i
          className={`${icon} text-[15px] ${accent ? "text-[#176454]" : "text-[#aaa99f]"}`}
        />
      </div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className="text-[21px] font-medium leading-none tracking-[-.02em] text-[#111713]">
          {value}
        </span>
        <span className="font-mono text-[9px] text-[#a8ada7]">{note}</span>
      </div>
    </div>
  );
}

export default function AdminPage() {
  return (
    <main className="console-in min-w-0 flex-1">
      <section className="border-b border-[#e3dfd5] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-8 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[#176454]" />
              <Mono className="text-[9px] text-[#68736b]">
                Platform administration
              </Mono>
              <Mono className="ml-1 text-[8px] text-[#a4a8a1]">
                super admin only
              </Mono>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-.02em] text-[#0c1210] lg:text-[30px]">
              The whole platform, in view.
            </h1>
            <p className="mt-2 max-w-[78ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Workspaces, accounts, money and platform health. Workspace
              administration stays reachable from here, but the authority is
              different: this role can shape the platform itself.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 lg:pt-1">
            <a
              href="/admin/audit"
              className="inline-flex h-[33px] items-center gap-2 rounded-[4px] border border-[#dcd9d1] bg-[#fbfaf6] px-3 text-[10px] font-medium text-[#343c36] transition-colors hover:bg-white"
            >
              <i className="ri-history-line" />
              Audit log
            </a>
            <a
              href="/admin/workspaces"
              className="inline-flex h-[33px] items-center gap-2 rounded-[4px] bg-[#111713] px-3 text-[10px] font-medium text-[#faf9f5] transition-colors hover:bg-[#176454]"
            >
              <i className="ri-add-line" />
              New workspace
            </a>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 px-4 py-5 lg:grid-cols-[minmax(0,1fr)_330px] lg:px-8 lg:py-6">
        <section className="order-1 col-span-1 grid grid-cols-1 overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#dedbd3] sm:grid-cols-2 sm:gap-px lg:col-span-2 lg:grid-cols-4">
          <Metric
            label="Workspaces"
            value="5"
            note="1 suspended"
            icon="ri-building-4-line"
            accent
          />
          <Metric
            label="Accounts"
            value="13"
            note="1 invite pending"
            icon="ri-group-line"
          />
          <Metric
            label="Privileged actions · 24h"
            value="6"
            note="all logged"
            icon="ri-shield-check-line"
            accent
          />
          <Metric
            label="Monthly recurring"
            value="$9,200"
            note="active subscriptions"
            icon="ri-bank-card-line"
          />
        </section>

        <section className="order-2 overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
          <SectionTitle action="Manage records" href="/admin/workspaces">
            Workspaces
          </SectionTitle>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left">
              <thead>
                <tr className="h-[31px] border-b border-[#e7e4dc]">
                  {[
                    "Workspace",
                    "Plan",
                    "Members",
                    "Admins",
                    "State",
                    "Open",
                  ].map((head) => (
                    <th
                      key={head}
                      className="px-3.5 font-mono text-[8px] font-normal uppercase tracking-[.14em] text-[#8a9089]"
                    >
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {workspaces.map((workspace) => (
                  <tr
                    key={workspace.slug}
                    className="h-[55px] border-b border-[#ece9e2] last:border-0 transition-colors hover:bg-white"
                  >
                    <td className="px-3.5">
                      <span className="block whitespace-nowrap text-[11px] font-medium text-[#202721]">
                        {workspace.name}
                      </span>
                      <span className="mt-0.5 block whitespace-nowrap font-mono text-[8px] text-[#92968f]">
                        {workspace.slug}
                        <span className="px-1">·</span>
                        {workspace.region}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3.5 text-[10px] text-[#5c655e]">
                      {workspace.plan}
                    </td>
                    <td className="whitespace-nowrap px-3.5 font-mono text-[9px] tabular-nums text-[#5c655e]">
                      {workspace.members}
                    </td>
                    <td className="px-3.5 font-mono text-[9px] tabular-nums text-[#5c655e]">
                      {workspace.admins}
                    </td>
                    <td className="px-3.5">
                      <span
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap font-mono text-[8px] uppercase tracking-[.08em] ${workspace.state === "Active" ? "text-[#176454]" : "text-[#ae4b30]"}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${workspace.state === "Active" ? "bg-[#3b9177]" : "bg-[#c65032]"}`}
                        />
                        {workspace.state}
                      </span>
                    </td>
                    <td className="px-3.5">
                      <a
                        href="/admin/workspaces"
                        aria-label={`Open ${workspace.name}`}
                        className="inline-flex h-[23px] items-center rounded-[3px] border border-[#dcd9d1] px-2 font-mono text-[7px] uppercase tracking-[.08em] text-[#818780] transition-colors hover:bg-white hover:text-[#176454]"
                      >
                        Record
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="order-4 overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
          <SectionTitle action="Full status" href="/admin/monitoring">
            Platform health
          </SectionTitle>
          <div className="grid grid-cols-1 divide-y divide-[#e7e4dc] sm:grid-cols-2 sm:divide-x sm:divide-y-0 sm:[&>article:nth-child(n+3)]:border-t sm:[&>article:nth-child(n+3)]:border-[#e7e4dc]">
            {health.map((item) => (
              <article
                key={item.name}
                className="relative overflow-hidden px-3 py-[7.5px]"
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-[10px] font-medium text-[#3a433c]">
                    <i className={`${item.icon} text-[13px] text-[#176454]`} />
                    {item.name}
                  </span>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#42947b] shadow-[0_0_0_3px_rgba(66,148,123,.1)]" />
                </div>
                <p className="mt-0.5 pl-5 text-[9px] leading-3 text-[#92968f]">
                  {item.detail}
                </p>
                <div className="mt-1.5 flex items-end justify-between">
                  <div>
                    <Mono className="text-[8px] text-[#92968f]">Uptime</Mono>
                    <p className="mt-1 font-mono text-[15px] text-[#25302a]">
                      {item.uptime}
                      <span className="text-[10px] text-[#7c847d]">%</span>
                    </p>
                  </div>
                  <svg
                    viewBox="0 0 90 24"
                    className="h-6 w-[85px] overflow-visible"
                    aria-hidden="true"
                  >
                    <polyline
                      points={item.points}
                      fill="none"
                      stroke="#39866f"
                      strokeWidth="1.5"
                      vectorEffect="non-scaling-stroke"
                    />
                    <path d="M0 23H90" stroke="#e7e4dc" strokeWidth="1" />
                  </svg>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="order-6 overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
          <SectionTitle action="Full log" href="/admin/audit">
            Privileged activity
          </SectionTitle>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] border-collapse text-left">
              <thead>
                <tr className="h-[31px] border-b border-[#e7e4dc]">
                  {["When", "Actor", "Action", "Workspace"].map((head) => (
                    <th
                      key={head}
                      className="px-4 font-mono text-[8px] font-normal uppercase tracking-[.14em] text-[#8a9089] sm:px-5"
                    >
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activity.map((item) => (
                  <tr
                    key={`${item.time}-${item.action}`}
                    className="border-b border-[#ece9e2] last:border-0 transition-colors hover:bg-white"
                  >
                    <td className="whitespace-nowrap px-4 py-4 font-mono text-[9px] tabular-nums text-[#8b918a] sm:px-5">
                      {item.time}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 sm:px-5">
                      <span className="block text-[10px] font-medium text-[#333b35]">
                        {item.actor}
                      </span>
                      <span
                        className={`font-mono text-[7px] tracking-[.1em] ${item.role === "SUPER ADMIN" ? "text-[#176454]" : "text-[#91968f]"}`}
                      >
                        {item.role}
                      </span>
                    </td>
                    <td className="px-4 py-4 sm:px-5">
                      <div className="flex items-start gap-2">
                        <i
                          className={`${item.icon} mt-0.5 text-[12px] text-[#708078]`}
                        />
                        <span>
                          <span className="block text-[10px] font-medium text-[#343d36]">
                            {item.action}
                          </span>
                          <span className="mt-0.5 block max-w-[400px] text-[9px] leading-[1.6] text-[#818880]">
                            {item.detail}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-4 font-mono text-[9px] text-[#69736b] sm:px-5">
                      {item.workspace}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="order-3 overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
          <SectionTitle>Administration</SectionTitle>
          <div className="grid grid-cols-1 gap-px bg-[#e7e4dc]">
            {adminLinks.map(([icon, title, caption, path]) => (
              <a
                key={title}
                href={`/admin/${path}`}
                className="group flex items-center gap-3.5 bg-[#fbfaf6] px-4 py-[9.3px] transition-colors hover:bg-white"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border border-[#e1ded6] bg-[#f6f4ee] text-[#68746c] transition-colors group-hover:border-[#bfd3c9] group-hover:bg-[#edf4ef] group-hover:text-[#176454]">
                  <i className={`${icon} text-[14px]`} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-medium text-[#313a33]">
                    {title}
                  </span>
                  <Mono className="mt-1 block truncate text-[7px] tracking-[.1em] text-[#989c95]">
                    {caption}
                  </Mono>
                </span>
                <i className="ri-arrow-right-s-line text-[13px] text-[#b0b2ab] transition-transform group-hover:translate-x-0.5 group-hover:text-[#176454]" />
              </a>
            ))}
          </div>
        </section>

        <section className="order-5 overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
          <div className="flex h-[38px] items-center justify-between border-b border-[#e5e2da] px-4">
            <Mono className="text-[#838981]">One role per account</Mono>
            <i className="ri-shield-check-line text-[13px] text-[#176454]" />
          </div>
          <div className="divide-y divide-[#e8e5dd]">
            {[
              [
                "SUPER ADMIN",
                "Whole platform",
                "Owns the platform: every workspace, every account, billing, global policy and audit.",
                "dark",
              ],
              [
                "ADMIN",
                "One workspace",
                "Runs a single workspace: members, repositories, delivery, approvals and settings.",
                "green",
              ],
              [
                "MEMBER",
                "Assigned projects",
                "Reads and investigates assigned projects. Cannot approve privileged changes.",
                "light",
              ],
            ].map(([role, scope, text, tone]) => (
              <div
                key={role}
                className="flex flex-col gap-2 px-4 py-4 sm:flex-row sm:items-center sm:gap-6 sm:px-5"
              >
                <span className="flex min-w-[140px] items-center justify-between gap-3">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded px-2 py-1 font-mono text-[8px] tracking-[.07em] ${tone === "dark" ? "bg-[#111713] text-white" : tone === "green" ? "bg-[#e5f0e9] text-[#176454]" : "border border-[#e2dfd7] bg-[#f4f2ec] text-[#68716a]"}`}
                  >
                    <i
                      className={`${tone === "dark" ? "ri-shield-star-line" : tone === "green" ? "ri-shield-user-line" : "ri-user-line"}`}
                    />
                    {role}
                  </span>
                  <Mono className="text-[7px] text-[#949a92] sm:hidden">
                    {scope}
                  </Mono>
                </span>
                <p className="flex-1 text-[10px] leading-[1.7] text-[#737b73]">
                  {text}
                </p>
                <Mono className="hidden min-w-[125px] text-right text-[7px] text-[#92978f] sm:block">
                  {scope}
                </Mono>
              </div>
            ))}
          </div>
          <div className="border-t border-[#e5e2da] px-4 py-3 sm:px-5">
            <Mono className="text-[8px] text-[#999d96]">
              Roles replace each other · no account holds two
            </Mono>
          </div>
        </section>
      </div>
    </main>
  );
}
