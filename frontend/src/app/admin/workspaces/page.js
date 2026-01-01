"use client";

import { useEffect, useMemo, useState } from "react";

const initialWorkspaces = [
  {
    id: "northwind-labs",
    name: "Northwind Labs",
    slug: "northwind-labs",
    region: "eu-west-1",
    plan: "Scale",
    owner: "Mikael Lindqvist",
    seatsUsed: 9,
    seatsTotal: 10,
    repos: 6,
    state: "Active",
    created: "2024-02-11",
    admins: 3,
    accounts: [
      {
        name: "Ruth Okafor",
        email: "r.okafor@opsintel.dev",
        role: "SUPER ADMIN",
      },
      {
        name: "Ellis Karlsson",
        email: "e.karlsson@opsintel.dev",
        role: "SUPER ADMIN",
      },
      {
        name: "Mikael Lindqvist",
        email: "m.lindqvist@northwind.dev",
        role: "ADMIN",
      },
      { name: "Jonas Moreau", email: "j.moreau@northwind.dev", role: "MEMBER" },
      { name: "Sana Venkat", email: "s.venkat@northwind.dev", role: "MEMBER" },
      { name: "Ada Ibrahim", email: "a.ibrahim@northwind.dev", role: "MEMBER" },
      { name: "Priya Raman", email: "p.raman@northwind.dev", role: "MEMBER" },
      { name: "Omar Haddad", email: "o.haddad@northwind.dev", role: "MEMBER" },
      {
        name: "Lena Fischer",
        email: "l.fischer@northwind.dev",
        role: "MEMBER",
      },
    ],
  },
  {
    id: "atlas-commerce",
    name: "Atlas Commerce",
    slug: "atlas-commerce",
    region: "us-east-1",
    plan: "Team",
    owner: "Divya Osei",
    seatsUsed: 4,
    seatsTotal: 6,
    repos: 4,
    state: "Active",
    created: "2024-05-02",
    admins: 3,
    accounts: [
      { name: "Divya Osei", email: "d.osei@atlas.dev", role: "ADMIN" },
      {
        name: "Ruth Okafor",
        email: "r.okafor@opsintel.dev",
        role: "SUPER ADMIN",
      },
      { name: "Alex Chen", email: "a.chen@atlas.dev", role: "MEMBER" },
      { name: "Nia Williams", email: "n.williams@atlas.dev", role: "MEMBER" },
    ],
  },
  {
    id: "helio-systems",
    name: "Helio Systems",
    slug: "helio-systems",
    region: "ap-south-1",
    plan: "Team",
    owner: "Theo Nakamura",
    seatsUsed: 4,
    seatsTotal: 5,
    repos: 3,
    state: "Active",
    created: "2025-01-15",
    admins: 3,
    accounts: [
      { name: "Theo Nakamura", email: "t.nakamura@helio.dev", role: "ADMIN" },
      {
        name: "Ruth Okafor",
        email: "r.okafor@opsintel.dev",
        role: "SUPER ADMIN",
      },
      { name: "Meera Shah", email: "m.shah@helio.dev", role: "MEMBER" },
      { name: "Kenji Sato", email: "k.sato@helio.dev", role: "MEMBER" },
    ],
  },
  {
    id: "meridian-retail",
    name: "Meridian Retail",
    slug: "meridian-retail",
    region: "eu-central-1",
    plan: "Enterprise",
    owner: "Ines Duarte",
    seatsUsed: 5,
    seatsTotal: 20,
    repos: 9,
    state: "Active",
    created: "2024-09-19",
    admins: 3,
    accounts: [
      { name: "Ines Duarte", email: "i.duarte@meridian.dev", role: "ADMIN" },
      {
        name: "Ruth Okafor",
        email: "r.okafor@opsintel.dev",
        role: "SUPER ADMIN",
      },
      { name: "Tomas Bauer", email: "t.bauer@meridian.dev", role: "MEMBER" },
    ],
  },
  {
    id: "kestrel-health",
    name: "Kestrel Health",
    slug: "kestrel-health",
    region: "us-west-2",
    plan: "Scale",
    owner: "Ellis Karlsson",
    seatsUsed: 3,
    seatsTotal: 8,
    repos: 5,
    state: "Suspended",
    created: "2025-06-04",
    admins: 2,
    accounts: [
      {
        name: "Ellis Karlsson",
        email: "e.karlsson@opsintel.dev",
        role: "ADMIN",
      },
      {
        name: "Ruth Okafor",
        email: "r.okafor@opsintel.dev",
        role: "SUPER ADMIN",
      },
      { name: "Liam Costa", email: "l.costa@kestrel.health", role: "MEMBER" },
    ],
  },
];

const plans = ["Team", "Scale", "Enterprise"];
const regions = ["eu-west-1", "us-east-1", "ap-south-1", "eu-central-1"];

function Mono({ children, className = "" }) {
  return (
    <span
      className={`font-mono text-[10px] uppercase tracking-[.14em] ${className}`}
    >
      {children}
    </span>
  );
}

function SummaryCard({ label, value, note, icon, tone = "normal" }) {
  return (
    <div className="min-h-[106px] bg-[#faf9f5] p-4 transition-colors hover:bg-white sm:p-5">
      <div className="flex items-start justify-between">
        <Mono className="text-[9px] text-[#899089]">{label}</Mono>
        <i
          className={`${icon} text-[15px] ${tone === "alert" ? "text-[#b94b31]" : tone === "green" ? "text-[#176454]" : "text-[#aaa99f]"}`}
        />
      </div>
      <p className="mt-2 text-[27px] font-medium leading-none tracking-[-.05em] text-[#111713]">
        {value}
      </p>
      <Mono className="mt-2 block text-[8px] text-[#999d96]">{note}</Mono>
    </div>
  );
}

function Field({ label, value, onChange, placeholder, id }) {
  return (
    <label htmlFor={id} className="block">
      <Mono className="mb-2 block text-[8px] text-[#898f88]">{label}</Mono>
      <input
        id={id}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="h-9 w-full rounded-md border border-[#dcd9d1] bg-white px-3 text-[11px] text-[#28302a] outline-none transition focus:border-[#176454] focus:ring-2 focus:ring-[#176454]/10 placeholder:text-[#a0a49e]"
      />
    </label>
  );
}

function ModalFrame({ eyebrow, title, onClose, children, footer }) {
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-[#111713]/35 px-4 py-8 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="my-auto max-h-[min(90vh,760px)] w-full max-w-[500px] overflow-hidden rounded-lg border border-[#e1ded6] bg-[#fbfaf6] shadow-[0_24px_80px_-28px_rgba(12,18,16,.5)]"
      >
        <header className="border-b border-[#e7e4dc] px-5 py-4">
          <Mono className="text-[8px] text-[#879087]">{eyebrow}</Mono>
          <div className="mt-1 flex items-center justify-between">
            <h2 className="text-[16px] font-medium tracking-[-.025em] text-[#1b221d]">
              {title}
            </h2>
            <button
              onClick={onClose}
              aria-label="Close"
              className="flex h-7 w-7 items-center justify-center rounded-md text-[#7e857e] hover:bg-[#eeece5]"
            >
              <i className="ri-close-line text-[16px]" />
            </button>
          </div>
        </header>
        <div className="max-h-[calc(min(90vh,760px)-132px)] overflow-y-auto px-5 py-4">
          {children}
        </div>
        {footer && (
          <footer className="flex items-center justify-end gap-2 border-t border-[#e7e4dc] px-5 py-3">
            {footer}
          </footer>
        )}
      </section>
    </div>
  );
}

function WorkspaceCreateDialog({ onClose, onCreate }) {
  const [name, setName] = useState("");
  const [owner, setOwner] = useState("");
  const [plan, setPlan] = useState("Team");
  const [region, setRegion] = useState("eu-west-1");
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const valid =
    name.trim().length > 1 && owner.trim().length > 1 && Boolean(slug);

  return (
    <ModalFrame
      eyebrow="Platform · provision"
      title="Create a workspace"
      onClose={onClose}
      footer={
        <>
          <button
            onClick={onClose}
            className="h-8 rounded-md border border-[#dcd9d1] px-3 text-[10px] text-[#515951] hover:bg-white"
          >
            Cancel
          </button>
          <button
            disabled={!valid}
            onClick={() =>
              onCreate({
                name: name.trim(),
                owner: owner.trim(),
                plan,
                region,
                slug,
              })
            }
            className="h-8 rounded-md bg-[#111713] px-3 text-[10px] font-medium text-white transition-colors hover:bg-[#176454] disabled:cursor-not-allowed disabled:bg-[#c7c8c2]"
          >
            Provision workspace
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field
          id="workspace-name"
          label="Workspace name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Meridian Retail"
        />
        <div className="-mt-2">
          <Mono className="text-[8px] normal-case tracking-normal text-[#939890]">
            slug · {slug || "—"}
          </Mono>
        </div>
        <Field
          id="workspace-owner"
          label="Workspace owner"
          value={owner}
          onChange={(event) => setOwner(event.target.value)}
          placeholder="Full name of the accountable admin"
        />
        <fieldset>
          <legend className="mb-2">
            <Mono className="text-[8px] text-[#898f88]">Plan</Mono>
          </legend>
          <div className="flex rounded-md border border-[#e1ded6] bg-[#f5f3ed] p-[3px]">
            {plans.map((item) => (
              <button
                type="button"
                key={item}
                onClick={() => setPlan(item)}
                aria-pressed={plan === item}
                className={`flex-1 rounded-[4px] py-1.5 font-mono text-[9px] transition-colors ${plan === item ? "bg-[#111713] text-white" : "text-[#747c74] hover:text-[#202821]"}`}
              >
                {item}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2">
            <Mono className="text-[8px] text-[#898f88]">Region</Mono>
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {regions.map((item) => (
              <button
                type="button"
                key={item}
                onClick={() => setRegion(item)}
                aria-pressed={region === item}
                className={`rounded border px-2.5 py-1.5 font-mono text-[8px] transition-colors ${region === item ? "border-[#111713] bg-[#111713] text-white" : "border-[#dedbd3] bg-[#fbfaf6] text-[#6e766f] hover:border-[#9ca69e]"}`}
              >
                {item}
              </button>
            ))}
          </div>
        </fieldset>
        <p className="border border-dashed border-[#dedbd3] px-3 py-2.5 font-mono text-[8px] leading-[1.7] text-[#92978f]">
          Simulated provisioning · this workspace is stored in this browser
          session only. The owner receives the admin role, which replaces any
          previous role.
        </p>
      </div>
    </ModalFrame>
  );
}

function WorkspaceRecordDialog({
  workspace,
  onClose,
  onToggleState,
  onChangePlan,
}) {
  const [changingPlan, setChangingPlan] = useState(false);
  const [plan, setPlan] = useState(workspace.plan);
  const [confirmSuspend, setConfirmSuspend] = useState(false);

  return (
    <ModalFrame
      eyebrow="Platform · workspace record"
      title={workspace.name}
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between">
          <div className="flex gap-2">
            <button
              onClick={() => setChangingPlan((value) => !value)}
              className="h-8 rounded-md border border-[#dcd9d1] px-3 font-mono text-[8px] uppercase tracking-[.08em] text-[#515951] hover:bg-white"
            >
              {changingPlan ? "Cancel plan" : "Change plan"}
            </button>
            <button
              onClick={() => setConfirmSuspend(true)}
              className="h-8 rounded-md border border-[#e5c9bd] px-3 font-mono text-[8px] uppercase tracking-[.08em] text-[#a54b32] hover:bg-[#fcf3ef]"
            >
              {workspace.state === "Active" ? "Suspend" : "Restore"}
            </button>
          </div>
          <button
            onClick={onClose}
            className="h-8 rounded-md bg-[#111713] px-3 text-[10px] font-medium text-white hover:bg-[#176454]"
          >
            Enter workspace
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="font-mono text-[9px] text-[#858c84]">
          {workspace.slug} <span className="px-1">·</span> {workspace.region}
        </p>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-[#e6e3db] bg-[#e6e3db] sm:grid-cols-3">
          {[
            ["Plan", workspace.plan],
            ["State", workspace.state],
            ["Owner", workspace.owner],
            ["Created", workspace.created],
            ["Repositories", workspace.repos],
            ["Seats", `${workspace.seatsUsed} / ${workspace.seatsTotal}`],
          ].map(([label, value]) => (
            <div key={label} className="bg-[#f8f7f2] p-3">
              <Mono className="block text-[7px] text-[#90968e]">{label}</Mono>
              <p className="mt-1 text-[10px] font-medium text-[#364039]">
                {value}
              </p>
            </div>
          ))}
        </div>
        {changingPlan && (
          <div className="rounded-md border border-[#e5e2da] p-3">
            <Mono className="mb-2 block text-[8px] text-[#8b9189]">
              Select a new plan
            </Mono>
            <div className="flex flex-wrap gap-2">
              {plans.map((item) => (
                <button
                  key={item}
                  onClick={() => setPlan(item)}
                  className={`rounded border px-2.5 py-1.5 text-[9px] ${plan === item ? "border-[#176454] bg-[#edf4ef] text-[#176454]" : "border-[#e0ddd5] text-[#666e67]"}`}
                >
                  {item}
                </button>
              ))}
            </div>
            <button
              onClick={() => {
                onChangePlan(workspace.id, plan);
                setChangingPlan(false);
              }}
              className="mt-3 rounded-md bg-[#111713] px-3 py-2 text-[9px] font-medium text-white hover:bg-[#176454]"
            >
              Save plan
            </button>
          </div>
        )}
        <div>
          <Mono className="mb-2 block text-[8px] text-[#858c84]">
            Accounts in this workspace
          </Mono>
          <div className="max-h-52 divide-y divide-[#e8e5dd] overflow-y-auto border-y border-[#e8e5dd]">
            {workspace.accounts.map((account) => (
              <div
                key={account.email}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-[10px] font-medium text-[#424a43]">
                    {account.name}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[8px] text-[#92978f]">
                    {account.email}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded px-2 py-1 font-mono text-[7px] ${account.role === "SUPER ADMIN" ? "bg-[#111713] text-white" : account.role === "ADMIN" ? "bg-[#e5f0e9] text-[#176454]" : "border border-[#e2dfd7] text-[#727a73]"}`}
                >
                  {account.role}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
      {confirmSuspend && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-[#111713]/35 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setConfirmSuspend(false);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-lg border border-[#e1ded6] bg-[#fbfaf6] p-5 shadow-xl"
          >
            <Mono className="text-[8px] text-[#a34c34]">
              Platform · access control
            </Mono>
            <h3 className="mt-2 text-base font-medium text-[#1b221d]">
              {workspace.state === "Active"
                ? "Suspend this workspace?"
                : "Restore this workspace?"}
            </h3>
            <p className="mt-2 text-[11px] leading-relaxed text-[#6f776f]">
              {workspace.state === "Active"
                ? "Workspace admins will lose access immediately. Delivery history is retained and the action is recorded."
                : "This will restore workspace access. The action will be recorded in the platform audit log."}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setConfirmSuspend(false)}
                className="h-8 rounded-md border border-[#dcd9d1] px-3 text-[10px]"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onToggleState(workspace.id);
                  setConfirmSuspend(false);
                  onClose();
                }}
                className="h-8 rounded-md bg-[#a94b32] px-3 text-[10px] font-medium text-white"
              >
                {workspace.state === "Active"
                  ? "Suspend workspace"
                  : "Restore workspace"}
              </button>
            </div>
          </div>
        </div>
      )}
    </ModalFrame>
  );
}

export default function WorkspacesPage() {
  const [workspaces, setWorkspaces] = useState(initialWorkspaces);
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState("");

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setCreateOpen(false);
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const visibleWorkspaces = useMemo(
    () =>
      workspaces.filter((workspace) => {
        const matchesFilter = filter === "All" || workspace.state === filter;
        const query = search.trim().toLowerCase();
        const matchesSearch =
          !query ||
          [
            workspace.name,
            workspace.slug,
            workspace.owner,
            workspace.region,
            workspace.plan,
          ].some((value) => value.toLowerCase().includes(query));
        return matchesFilter && matchesSearch;
      }),
    [workspaces, filter, search],
  );

  const activeCount = workspaces.filter(
    (item) => item.state === "Active",
  ).length;
  const suspendedCount = workspaces.length - activeCount;
  const usedSeats = workspaces.reduce(
    (total, item) => total + item.seatsUsed,
    0,
  );
  const totalSeats = workspaces.reduce(
    (total, item) => total + item.seatsTotal,
    0,
  );

  function createWorkspace(details) {
    const duplicate = workspaces.some(
      (workspace) => workspace.slug === details.slug,
    );
    if (duplicate) {
      setToast("A workspace with that name already exists.");
      window.setTimeout(() => setToast(""), 2600);
      return;
    }
    const workspace = {
      id: details.slug,
      ...details,
      seatsUsed: 0,
      seatsTotal:
        details.plan === "Enterprise" ? 20 : details.plan === "Scale" ? 10 : 6,
      repos: 0,
      state: "Active",
      created: new Date().toISOString().slice(0, 10),
      admins: 1,
      accounts: [
        { name: details.owner, email: "owner@workspace.local", role: "ADMIN" },
      ],
    };
    setWorkspaces((items) => [workspace, ...items]);
    setCreateOpen(false);
    setFilter("All");
    setSearch("");
    setToast("Workspace provisioned in this session.");
    window.setTimeout(() => setToast(""), 2600);
  }

  function toggleWorkspaceState(id) {
    setWorkspaces((items) =>
      items.map((item) =>
        item.id === id
          ? { ...item, state: item.state === "Active" ? "Suspended" : "Active" }
          : item,
      ),
    );
  }

  function changePlan(id, plan) {
    setWorkspaces((items) =>
      items.map((item) => (item.id === id ? { ...item, plan } : item)),
    );
    setSelected((current) =>
      current?.id === id ? { ...current, plan } : current,
    );
  }

  return (
    <main className="mx-auto max-w-[1440px]">
      <section className="border-b border-[#e4e1d9] bg-[#faf9f5] px-5 py-6 sm:px-8 sm:py-7 lg:px-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-[#176454]" />
          <Mono className="text-[9px] text-[#69736b]">
            Platform administration · Workspaces
          </Mono>
          <span className="font-mono text-[9px] text-[#b0b1aa]">
            {workspaces.length} records
          </span>
        </div>
        <div className="mt-3 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="max-w-[760px]">
            <h1 className="text-[30px] font-medium leading-[1.12] tracking-[-.05em] text-[#111713]">
              Every workspace on the platform.
            </h1>
            <p className="mt-2 max-w-[720px] text-[13px] leading-[1.7] text-[#656d66]">
              Provision, suspend and inspect workspaces. Suspension is
              reversible and never deletes delivery history; workspace admins
              lose access immediately.
            </p>
          </div>
          <button
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-9 w-fit items-center gap-2 rounded-md bg-[#111713] px-3.5 text-[11px] font-medium text-[#faf9f5] transition-colors hover:bg-[#176454]"
          >
            <i className="ri-add-line" />
            New workspace
          </button>
        </div>
      </section>

      <div className="space-y-5 px-4 py-5 sm:px-6 sm:py-5 lg:px-8">
        <section className="grid grid-cols-1 overflow-hidden rounded-md border border-[#dedbd3] bg-[#dedbd3] sm:grid-cols-2 sm:gap-px lg:grid-cols-4">
          <SummaryCard
            label="Active"
            value={activeCount}
            note="Serving traffic"
            icon="ri-building-4-line"
            tone="green"
          />
          <SummaryCard
            label="Suspended"
            value={suspendedCount}
            note="Access revoked"
            icon="ri-pause-circle-line"
            tone="alert"
          />
          <SummaryCard
            label="Seats provisioned"
            value={`${usedSeats} / ${totalSeats}`}
            note="Across all plans"
            icon="ri-group-line"
            tone="green"
          />
          <SummaryCard
            label="Needing attention"
            value="2"
            note="Health or billing"
            icon="ri-error-warning-line"
            tone="alert"
          />
        </section>

        <section className="overflow-hidden rounded-md border border-[#dedbd3] bg-[#faf9f5]">
          <div className="flex flex-col justify-between gap-3 border-b border-[#e5e2da] px-4 py-3 sm:flex-row sm:items-center sm:px-5">
            <div
              className="inline-flex w-fit items-center gap-0.5 rounded-md border border-[#e2dfd7] bg-[#f4f2ec] p-[3px]"
              role="group"
              aria-label="Workspace state"
            >
              {["All", "Active", "Suspended"].map((item) => (
                <button
                  key={item}
                  onClick={() => setFilter(item)}
                  aria-pressed={filter === item}
                  className={`rounded-[4px] px-2.5 py-1.5 font-mono text-[9px] transition-colors ${filter === item ? "bg-[#111713] text-[#faf9f5]" : "text-[#7d847e] hover:text-[#222a24]"}`}
                >
                  {item}
                </button>
              ))}
            </div>
            <label className="flex h-8 min-w-0 items-center gap-2 rounded-md border border-[#e0ddd5] bg-[#fbfaf6] px-2.5 text-[#8b918a] sm:w-[255px]">
              <i className="ri-search-line text-[12px]" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name, owner, region"
                aria-label="Search workspaces"
                className="min-w-0 flex-1 bg-transparent text-[10px] text-[#323a34] outline-none placeholder:text-[#a0a49e]"
              />
              {search && (
                <button
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="text-[#8e948d] hover:text-[#313a33]"
                >
                  <i className="ri-close-line" />
                </button>
              )}
            </label>
          </div>
          <div className="flex items-center justify-between border-b border-[#e8e5dd] px-4 py-2.5 sm:px-5">
            <Mono className="text-[8px] text-[#898f88]">Workspace records</Mono>
            <Mono className="text-[8px] text-[#969b94]">
              {visibleWorkspaces.length} shown
            </Mono>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[930px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#e7e4dc]">
                  {[
                    "Workspace",
                    "Plan",
                    "Owner",
                    "Seats",
                    "Repos",
                    "State",
                    "Created",
                    "Manage",
                  ].map((head) => (
                    <th
                      key={head}
                      className="px-4 py-3 font-mono text-[8px] font-normal uppercase tracking-[.14em] text-[#8a9089] sm:px-5"
                    >
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleWorkspaces.map((workspace) => (
                  <tr
                    key={workspace.id}
                    className="group border-b border-[#ece9e2] last:border-0 transition-colors hover:bg-white"
                  >
                    <td className="px-4 py-3.5 sm:px-5">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#e4e1d9] bg-[#f4f2ec] font-mono text-[9px] text-[#176454]">
                          {workspace.name.slice(0, 1)}
                        </span>
                        <span>
                          <span className="block whitespace-nowrap text-[10px] font-medium text-[#202721]">
                            {workspace.name}
                          </span>
                          <span className="mt-0.5 block whitespace-nowrap font-mono text-[8px] text-[#92968f]">
                            {workspace.slug} <span className="px-1">·</span>
                            {workspace.region}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-[10px] text-[#5c655e] sm:px-5">
                      {workspace.plan}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-[10px] text-[#5c655e] sm:px-5">
                      {workspace.owner}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[9px] tabular-nums text-[#5c655e] sm:px-5">
                      {workspace.seatsUsed}{" "}
                      <span className="px-0.5 text-[#a3a69f]">/</span>{" "}
                      {workspace.seatsTotal}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[9px] tabular-nums text-[#5c655e] sm:px-5">
                      {workspace.repos}
                    </td>
                    <td className="px-4 py-3.5 sm:px-5">
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-[.08em] ${workspace.state === "Active" ? "text-[#176454]" : "text-[#ae4b30]"}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${workspace.state === "Active" ? "bg-[#3b9177]" : "bg-[#c65032]"}`}
                        />
                        {workspace.state}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[8px] tabular-nums text-[#818880] sm:px-5">
                      {workspace.created}
                    </td>
                    <td className="px-4 py-3.5 sm:px-5">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setSelected(workspace)}
                          className="rounded border border-[#dcd9d1] px-2 py-1 font-mono text-[7px] uppercase tracking-[.1em] text-[#505951] transition-colors hover:border-[#9bbcae] hover:bg-[#edf4ef] hover:text-[#176454]"
                        >
                          Open
                        </button>
                        <span className="whitespace-nowrap font-mono text-[8px] text-[#888f87]">
                          {workspace.admins}{" "}
                          <span className="lowercase">admin</span>
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
                {visibleWorkspaces.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-5 py-12 text-center">
                      <i className="ri-search-line text-xl text-[#a0a49e]" />
                      <p className="mt-2 text-xs text-[#626a63]">
                        No workspaces match this search.
                      </p>
                      <button
                        onClick={() => {
                          setSearch("");
                          setFilter("All");
                        }}
                        className="mt-2 text-[10px] text-[#176454] hover:underline"
                      >
                        Clear filters
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col justify-between gap-1 border-t border-[#e7e4dc] px-4 py-3 sm:flex-row sm:items-center sm:px-5">
            <Mono className="text-[7px] text-[#9a9e97]">
              Suspension and provisioning are audited platform scope
            </Mono>
            <Mono className="text-[7px] text-[#a0a49e]">
              Showing {visibleWorkspaces.length} of {workspaces.length}
            </Mono>
          </div>
        </section>
      </div>

      {createOpen && (
        <WorkspaceCreateDialog
          onClose={() => setCreateOpen(false)}
          onCreate={createWorkspace}
        />
      )}
      {selected && (
        <WorkspaceRecordDialog
          workspace={
            workspaces.find((item) => item.id === selected.id) || selected
          }
          onClose={() => setSelected(null)}
          onToggleState={toggleWorkspaceState}
          onChangePlan={changePlan}
        />
      )}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-[100] -translate-x-1/2 rounded-md border border-[#d8d6cd] bg-[#111713] px-4 py-2.5 text-xs text-white shadow-xl"
        >
          {toast}
        </div>
      )}
    </main>
  );
}
