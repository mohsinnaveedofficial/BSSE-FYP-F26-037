"use client";

import { useEffect, useState } from "react";

const roles = [
  [
    "SUPER ADMIN",
    "30",
    "Owns the platform: every workspace, every account, billing, global policy and audit.",
    "dark",
  ],
  [
    "ADMIN",
    "20",
    "Runs a single workspace: members, repositories, delivery, approvals and settings.",
    "green",
  ],
  [
    "MEMBER",
    "8",
    "Reads and investigates assigned projects. Cannot approve privileged changes.",
    "light",
  ],
];

const safeguards = [
  "A workspace admin cannot grant super admin or edit a super admin.",
  "No account can change its own role, including super admins.",
  "At least one super admin must remain at all times.",
];

const integrations = [
  {
    id: "slack",
    name: "Slack",
    detail: "Approval threads and incident channels",
    enabled: true,
  },
  {
    id: "pagerduty",
    name: "PagerDuty",
    detail: "SEV-1 escalation rotation",
    enabled: true,
  },
  {
    id: "datadog",
    name: "Datadog",
    detail: "APM trace import",
    enabled: false,
  },
  {
    id: "email",
    name: "Email relay",
    detail: "Invites, digests, approvals",
    enabled: true,
  },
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

function Panel({
  title,
  trailing,
  icon,
  className = "",
  headerClass = "h-[49px]",
  children,
}) {
  return (
    <section
      className={`overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6] ${className}`}
    >
      <header
        className={`flex items-center justify-between border-b border-[#e3dfd5] px-4 ${headerClass}`}
      >
        <Mono className="text-[10px] text-[#858d86]">{title}</Mono>
        {icon ? (
          <i className={`${icon} text-[14px] text-[#176454]`} />
        ) : (
          trailing && (
            <Mono className="text-[8px] text-[#a1a59e]">{trailing}</Mono>
          )
        )}
      </header>
      {children}
    </section>
  );
}

function Switch({ label, checked, onChange, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
      className={`relative h-[24px] w-[40px] shrink-0 rounded-full border transition-colors duration-200 disabled:cursor-not-allowed ${checked ? "border-[#176b59] bg-[#176b59]" : "border-[#d8d8d0] bg-[#e1e2dc]"}`}
    >
      <span
        className={`absolute top-[3px] h-4 w-4 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,.18)] transition-[left] duration-200 ${checked ? "left-[20px]" : "left-[3px]"}`}
      />
    </button>
  );
}

export default function SettingsPage() {
  const [policy, setPolicy] = useState({
    sso: true,
    mfa: true,
    allowlist: false,
    maintenance: false,
  });
  const [connectorState, setConnectorState] = useState(
    Object.fromEntries(integrations.map(({ id, enabled }) => [id, enabled])),
  );
  const [cidr, setCidr] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const updatePolicy = (key, value) =>
    setPolicy((current) => ({ ...current, [key]: value }));

  return (
    <main className="console-in min-w-0 flex-1">
      <section className="border-b border-[#e3dfd5] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-8 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[#176454]" />
              <Mono className="text-[9px] text-[#68736b]">
                Platform administration · Settings
              </Mono>
              <Mono className="ml-1 text-[8px] text-[#a4a8a1]">
                affects every workspace
              </Mono>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-.02em] text-[#0c1210] lg:text-[30px]">
              Platform policy.
            </h1>
            <p className="mt-2 max-w-[74ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Security posture, role boundaries and shared integrations. Changes
              here apply across all workspaces and are audited.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setNotice(
                "Policy saved. Changes recorded in the platform audit log.",
              )
            }
            className="inline-flex h-[33px] w-fit flex-none items-center gap-1.5 rounded-[4px] bg-[#111713] px-3 text-[10px] font-medium text-[#faf9f5] transition-colors hover:bg-[#176454]"
          >
            <i className="ri-save-3-line text-[12px]" />
            Save policy
          </button>
        </div>
      </section>

      <div className="grid gap-5 px-4 py-5 lg:grid-cols-2 lg:px-8 lg:py-6">
        <Panel
          title="Identity and access"
          icon="ri-shield-keyhole-line"
          className="min-h-[343px]"
        >
          <div className="px-5">
            <div className="flex min-h-[65px] items-center justify-between gap-4 border-b border-[#e5e2da]">
              <div>
                <p className="text-[14px] text-[#202721]">
                  Enforce single sign-on
                </p>
                <Mono className="mt-0.5 block text-[8px] text-[#a1a69f]">
                  SAML · all members, all workspaces
                </Mono>
              </div>
              <Switch
                label="Enforce single sign-on"
                checked={policy.sso}
                onChange={() => updatePolicy("sso", !policy.sso)}
              />
            </div>
            <div className="flex min-h-[65px] items-center justify-between gap-4 border-b border-[#e5e2da]">
              <div>
                <p className="text-[14px] text-[#202721]">
                  Require MFA for super admins
                </p>
                <Mono className="mt-0.5 block text-[8px] text-[#a1a69f]">
                  Hardware key or TOTP
                </Mono>
              </div>
              <Switch
                label="Require MFA for super admins"
                checked={policy.mfa}
                onChange={() => updatePolicy("mfa", !policy.mfa)}
              />
            </div>
            <div className="flex min-h-[69px] items-center justify-between gap-4 border-b border-[#e5e2da]">
              <div>
                <p className="text-[14px] text-[#202721]">
                  Restrict console to allowlisted networks
                </p>
                <Mono className="mt-0.5 block text-[8px] text-[#a1a69f]">
                  Requires at least one CIDR range
                </Mono>
              </div>
              <Switch
                label="Restrict console to allowlisted networks"
                checked={policy.allowlist}
                onChange={() => updatePolicy("allowlist", !policy.allowlist)}
              />
            </div>
            {policy.allowlist && (
              <div className="border-b border-[#e5e2da] py-3">
                <label className="block">
                  <Mono className="mb-1.5 block text-[8px] text-[#858c84]">
                    Allowed CIDR range
                  </Mono>
                  <input
                    value={cidr}
                    onChange={(event) => setCidr(event.target.value)}
                    placeholder="203.0.113.0/24"
                    className="h-[32px] w-full rounded-[4px] border border-[#dedbd3] bg-white px-2.5 font-mono text-[10px] text-[#384139] outline-none focus:border-[#176454]"
                  />
                </label>
              </div>
            )}
          </div>
          <div className="border-t border-[#dedbd3] px-5 py-3">
            <Mono className="text-[8px] tracking-[.1em] text-[#a1a69f]">
              Workspace admins can narrow these rules · never loosen them
            </Mono>
          </div>
        </Panel>

        <Panel
          title="Role boundaries"
          trailing="Fixed"
          className="min-h-[343px]"
          headerClass="h-[40px]"
        >
          <div className="px-4">
            {roles.map(([name, count, description, tone]) => (
              <div
                key={name}
                className="min-h-[64px] border-b border-[#e7e4dc] py-2.5 last:border-0"
              >
                <div className="flex items-center justify-between gap-3">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-[3px] px-2 py-1 font-mono text-[8px] tracking-[.05em] ${tone === "dark" ? "bg-[#111713] text-white" : tone === "green" ? "bg-[#e5f0e9] text-[#176454]" : "border border-[#e2dfd7] bg-[#f4f2ec] text-[#68716a]"}`}
                  >
                    <i
                      className={
                        tone === "dark"
                          ? "ri-shield-star-line"
                          : tone === "green"
                            ? "ri-shield-user-line"
                            : "ri-user-line"
                      }
                    />
                    {name}
                  </span>
                  <Mono className="text-[8px] text-[#a1a59e]">
                    {count} capabilities
                  </Mono>
                </div>
                <p className="mt-2 text-[10px] leading-[1.5] text-[#737b73]">
                  {description}
                </p>
              </div>
            ))}
          </div>
          <ul className="border-t border-[#e5e2da] px-4 py-2">
            {safeguards.map((item) => (
              <li
                key={item}
                className="flex min-h-[30px] items-center gap-2.5 text-[9px] leading-[1.4] text-[#667067]"
              >
                <i className="ri-lock-2-line flex-none text-[11px] text-[#a58c54]" />
                {item}
              </li>
            ))}
          </ul>
        </Panel>

        <Panel
          title="Shared integrations"
          trailing="Platform-wide"
          className="min-h-[255px]"
          headerClass="h-[39px]"
        >
          <div className="px-5">
            {integrations.map((integration) => (
              <div
                key={integration.id}
                className="flex min-h-[54px] items-center justify-between gap-4 border-b border-[#e5e2da] last:border-0"
              >
                <div>
                  <p className="text-[13px] text-[#202721]">
                    {integration.name}
                  </p>
                  <Mono className="mt-0.5 block text-[8px] text-[#a1a69f]">
                    {integration.detail}
                  </Mono>
                </div>
                <div className="flex items-center gap-3">
                  <Mono
                    className={`text-[8px] text-[#92978f] ${connectorState[integration.id] ? "text-[#176454]" : ""}`}
                  >
                    {connectorState[integration.id] ? "On" : "Off"}
                  </Mono>
                  <Switch
                    label={integration.name}
                    checked={connectorState[integration.id]}
                    onChange={() =>
                      setConnectorState((current) => ({
                        ...current,
                        [integration.id]: !current[integration.id],
                      }))
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel
          title="Platform risk"
          icon="ri-error-warning-line"
          className="min-h-[255px]"
          headerClass="h-[39px]"
        >
          <div className="px-5">
            <div className="flex min-h-[57px] items-center justify-between gap-4 border-b border-[#e5e2da]">
              <div>
                <p className="text-[13px] text-[#202721]">Maintenance mode</p>
                <Mono className="mt-0.5 block text-[8px] text-[#a1a69f]">
                  Read-only console for every role
                </Mono>
              </div>
              <Switch
                label="Maintenance mode"
                checked={policy.maintenance}
                onChange={() =>
                  updatePolicy("maintenance", !policy.maintenance)
                }
              />
            </div>
            <p className="py-3 text-[10px] leading-[1.55] text-[#737b73]">
              Ownership transfer is deliberately unavailable in the console. It
              requires a written request and two existing super admins.
            </p>
            <button
              type="button"
              disabled
              className="inline-flex h-[26px] items-center rounded-[4px] border border-[#e2dfd7] px-2.5 font-mono text-[8px] uppercase tracking-[.08em] text-[#b0b3ad] disabled:cursor-not-allowed"
            >
              Transfer ownership
            </button>
          </div>
        </Panel>
      </div>
      {notice && (
        <div
          role="status"
          className="panel-in fixed bottom-5 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-2 rounded-[5px] border border-[#d8d6cd] bg-[#fbfaf6] px-4 py-3 font-mono text-[9px] text-[#4d5a51] shadow-xl"
        >
          <i className="ri-checkbox-circle-line text-[#176454]" />
          {notice}
        </div>
      )}
    </main>
  );
}
