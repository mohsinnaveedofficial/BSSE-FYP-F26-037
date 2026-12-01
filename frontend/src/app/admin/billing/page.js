"use client";

import { useEffect, useMemo, useState } from "react";

const initialPlans = [
  {
    id: "starter",
    name: "Starter",
    description: "1 repository · Community support",
    price: 0,
    workspaces: "1 workspace",
    retention: "14-day logs",
    subscribers: 0,
    features: ["1 repository", "Community support", "Basic incident timeline"],
    existing: 0,
  },
  {
    id: "team",
    name: "Team",
    description: "10 repositories · CI/CD generation",
    price: 130,
    editorPrice: 0,
    workspaces: "3 workspaces",
    retention: "30-day logs",
    subscribers: 2,
    features: [
      "10 repositories",
      "CI/CD generation",
      "AI investigation",
      "Email support",
    ],
    existing: 2,
  },
  {
    id: "scale",
    name: "Scale",
    description: "Unlimited repositories · Sandbox validation",
    price: 240,
    editorPrice: 130,
    workspaces: "10 workspaces",
    retention: "90-day logs",
    subscribers: 2,
    features: [
      "Unlimited repositories",
      "Sandbox validation",
      "Change attribution",
      "Priority support",
    ],
    existing: 2,
  },
  {
    id: "enterprise",
    name: "Enterprise",
    description: "SAML SSO · Audit export",
    price: 270,
    editorPrice: 240,
    workspaces: "Unlimited",
    retention: "400-day logs",
    subscribers: 1,
    features: [
      "SAML SSO",
      "Audit export",
      "Dedicated region",
      "Named reliability engineer",
    ],
    existing: 1,
  },
];

const initialInvoices = [
  {
    id: "inv-2291",
    workspace: "Meridian Retail",
    plan: "Enterprise",
    seats: 20,
    amount: 5400,
    due: "2026-11-29",
    status: "Due",
  },
  {
    id: "inv-2290",
    workspace: "Northwind Labs",
    plan: "Scale",
    seats: 10,
    amount: 2400,
    due: "2026-11-15",
    status: "Paid",
  },
  {
    id: "inv-2289",
    workspace: "Atlas Commerce",
    plan: "Team",
    seats: 6,
    amount: 780,
    due: "2026-11-15",
    status: "Paid",
  },
  {
    id: "inv-2288",
    workspace: "Helio Systems",
    plan: "Team",
    seats: 5,
    amount: 620,
    due: "2026-11-15",
    status: "Paid",
  },
  {
    id: "inv-2274",
    workspace: "Kestrel Health",
    plan: "Scale",
    seats: 8,
    amount: 1600,
    due: "2026-10-31",
    status: "Overdue",
  },
];

const suspensionNotes = [
  "An overdue invoice past the grace period suspends the workspace, not the accounts.",
  "Accounts keep their single role while a workspace is suspended.",
  "Payments and plan changes are restricted to super admins.",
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

function PanelHeading({ children, trailing }) {
  return (
    <div className="flex h-[39px] items-center justify-between border-b border-[#e6e2d9] px-4">
      <Mono className="text-[#858d86]">{children}</Mono>
      {trailing}
    </div>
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
      className={`relative h-[18px] w-[32px] shrink-0 rounded-full transition-colors ${checked ? "bg-[#176b59]" : "bg-[#c9ccc5]"}`}
    >
      <span
        className={`absolute top-[3px] h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${checked ? "translate-x-[17px]" : "translate-x-[3px]"}`}
      />
    </button>
  );
}

function PriceDialog({ plan, price, onPriceChange, onClose, onSave }) {
  useEffect(() => {
    const closeOnEscape = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#101612]/40 px-4 py-6 backdrop-blur-[2px]"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Edit plan pricing"
        className="w-full max-w-[416px] overflow-hidden rounded-[8px] border border-[#dfdcd4] bg-[#fbfaf6] shadow-[0_24px_80px_-28px_rgba(12,18,16,.5)]"
      >
        <header className="border-b border-[#e7e4dc] px-5 py-4">
          <Mono className="text-[8px] text-[#899089]">Platform · pricing</Mono>
          <h2 className="mt-1 text-[15px] font-medium tracking-[-.02em] text-[#17201a]">
            {plan.name} plan
          </h2>
        </header>
        <div className="px-5 py-4">
          <label className="block">
            <Mono className="mb-2 block text-[8px] text-[#858c84]">
              Price per seat / month (USD)
            </Mono>
            <input
              type="number"
              min="0"
              value={price}
              onChange={(event) => onPriceChange(event.target.value)}
              aria-label="Price per seat / month (USD)"
              className="h-[36px] w-full rounded-[4px] border border-[#dcd9d1] bg-white px-2.5 text-[11px] text-[#28302a] outline-none focus:border-[#176454] focus:ring-2 focus:ring-[#176454]/10"
            />
          </label>
          <ul className="mt-3 divide-y divide-[#e8e5dd]">
            {plan.features.map((feature) => (
              <li
                key={feature}
                className="flex min-h-[31px] items-center gap-2.5 text-[10px] text-[#566058]"
              >
                <i className="ri-check-line text-[13px] text-[#548b75]" />
                {feature}
              </li>
            ))}
          </ul>
          <p className="mt-4 border-l border-[#dcd9d1] py-1 pl-3 font-mono text-[8px] uppercase leading-[1.7] tracking-[.08em] text-[#92978f]">
            Simulated change · {plan.existing} existing subscriptions keep their
            current rate until renewal
          </p>
        </div>
        <footer className="flex justify-end gap-2 border-t border-[#e7e4dc] px-5 py-3">
          <button
            onClick={onClose}
            className="h-[32px] rounded-[4px] border border-[#dcd9d1] px-3 text-[10px] text-[#555d56] hover:bg-white"
          >
            Cancel
          </button>
          <button
            onClick={onSave}
            className="h-[32px] rounded-[4px] bg-[#111713] px-3 text-[10px] font-medium text-white hover:bg-[#176454]"
          >
            Save pricing
          </button>
        </footer>
      </section>
    </div>
  );
}

export default function BillingPage() {
  const [plans, setPlans] = useState(initialPlans);
  const [invoiceFilter, setInvoiceFilter] = useState("All");
  const [editingPlan, setEditingPlan] = useState(null);
  const [draftPrice, setDraftPrice] = useState("");
  const [autoInvoice, setAutoInvoice] = useState(true);
  const [dunningRetries, setDunningRetries] = useState(true);
  const [toast, setToast] = useState("");

  const visibleInvoices = useMemo(
    () =>
      invoiceFilter === "All"
        ? initialInvoices
        : initialInvoices.filter((invoice) => invoice.status === invoiceFilter),
    [invoiceFilter],
  );
  const notify = (message) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2400);
  };
  const openPlan = (plan) => {
    setEditingPlan(plan);
    setDraftPrice(String(plan.editorPrice ?? plan.price));
  };
  const savePlan = () => {
    const nextPrice = Math.max(0, Number(draftPrice) || 0);
    setPlans((current) =>
      current.map((plan) =>
        plan.id === editingPlan.id
          ? { ...plan, price: nextPrice, editorPrice: nextPrice }
          : plan,
      ),
    );
    setEditingPlan(null);
    notify("Plan pricing saved in this session.");
  };
  const retryInvoice = (invoice) => notify(`Retry queued for ${invoice.id}.`);

  return (
    <main className="console-in min-w-0 flex-1">
      <section className="border-b border-[#e3dfd5] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[#176454]" />
              <Mono className="text-[9px] text-[#68736b]">
                Platform administration · Billing
              </Mono>
              <Mono className="ml-1 text-[8px] text-[#a4a8a1]">
                platform-wide
              </Mono>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-.02em] text-[#0c1210] lg:text-[30px]">
              Plans, subscriptions and money.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Pricing per seat, subscription state and dunning for every
              workspace. Workspace admins never see this page and cannot change
              their own plan.
            </p>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-2">
            <a
              href="/admin/workspaces"
              className="inline-flex h-[33px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[#cdc8bb] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white"
            >
              <i className="ri-building-4-line text-[14px]" />
              Workspace records
            </a>
          </div>
        </div>
      </section>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <section
          aria-label="Billing summary"
          className="grid grid-cols-2 overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#dedbd3] lg:grid-cols-4"
        >
          {[
            ["Monthly recurring", "$9,200", "Active workspaces only"],
            ["Seats provisioned", "49", "5 workspaces"],
            ["Overdue", "$1,600", "1 workspace suspended"],
            ["Currency", "USD", "EU · reverse charge"],
          ].map(([label, value, note]) => (
            <div
              key={label}
              className="min-h-[89px] border-r border-b border-[#e7e4dc] bg-[#fbfaf6] px-4 py-3.5 last:border-r-0 lg:border-b-0"
            >
              <p className="font-mono text-[9px] uppercase tracking-[.15em] text-[#8a918b]">
                {label}
              </p>
              <p className="mt-1.5 text-[21px] font-medium leading-none tracking-[-.02em] text-[#0c1210]">
                {value}
              </p>
              <p className="mt-2 font-mono text-[9px] uppercase tracking-[.06em] text-[#a8ada7]">
                {note}
              </p>
            </div>
          ))}
        </section>

        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-5">
            <section className="overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
              <PanelHeading
                trailing={
                  <Mono className="text-[8px] text-[#a1a59e]">
                    Price per seat / month
                  </Mono>
                }
              >
                Plan catalogue
              </PanelHeading>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] border-collapse text-left">
                  <thead>
                    <tr className="h-[30px] border-b border-[#dcd9d1]">
                      {[
                        "Plan",
                        "Price",
                        "Workspaces",
                        "Log retention",
                        "Subscribers",
                        "Pricing",
                      ].map((label) => (
                        <th
                          key={label}
                          className="px-3.5 font-mono text-[8px] font-normal uppercase tracking-[.14em] text-[#8c928c]"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {plans.map((plan) => (
                      <tr
                        key={plan.id}
                        className="h-[56px] border-b border-[#e5e2da] last:border-0 transition-colors hover:bg-white"
                      >
                        <td className="px-3.5">
                          <p className="text-[11px] font-medium text-[#1b221d]">
                            {plan.name}
                          </p>
                          <p className="mt-0.5 text-[9px] text-[#92978f]">
                            {plan.description}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3.5 font-mono text-[9px] tabular-nums text-[#1b221d]">
                          {plan.price === 0 ? "free" : `$${plan.price}`}
                        </td>
                        <td className="whitespace-nowrap px-3.5 font-mono text-[9px] text-[#69716b]">
                          {plan.workspaces}
                        </td>
                        <td className="whitespace-nowrap px-3.5 font-mono text-[9px] text-[#69716b]">
                          {plan.retention}
                        </td>
                        <td className="px-3.5 font-mono text-[9px] tabular-nums text-[#69716b]">
                          {plan.subscribers}
                        </td>
                        <td className="px-3.5">
                          <button
                            onClick={() => openPlan(plan)}
                            className="h-[24px] rounded-[3px] border border-[#d8d5cd] px-2.5 font-mono text-[8px] uppercase tracking-[.1em] text-[#606860] transition-colors hover:border-[#9bbcae] hover:bg-[#edf4ef] hover:text-[#176454]"
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
              <div className="flex h-[47px] items-center justify-between border-b border-[#e6e2d9] px-4">
                <Mono className="text-[#858d86]">Invoices</Mono>
                <div
                  role="group"
                  aria-label="Invoice status"
                  className="flex items-center gap-0.5 rounded-[5px] border border-[#e2dfd7] bg-[#f3f1eb] p-[3px]"
                >
                  {["All", "Paid", "Due", "Overdue"].map((status) => (
                    <button
                      key={status}
                      onClick={() => setInvoiceFilter(status)}
                      aria-pressed={invoiceFilter === status}
                      className={`rounded-[4px] px-2.5 py-1 font-mono text-[8px] lowercase transition-colors ${invoiceFilter === status ? "bg-[#111713] text-[#f8f7f2]" : "text-[#7c837c] hover:text-[#1d251f]"}`}
                    >
                      {status.toLowerCase()}
                    </button>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] border-collapse text-left">
                  <thead>
                    <tr className="h-[30px] border-b border-[#dcd9d1]">
                      {[
                        "Invoice",
                        "Workspace",
                        "Plan",
                        "Seats",
                        "Amount",
                        "Due",
                        "Status",
                      ].map((label) => (
                        <th
                          key={label}
                          className="px-3.5 font-mono text-[8px] font-normal uppercase tracking-[.14em] text-[#8c928c]"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleInvoices.map((invoice) => (
                      <tr
                        key={invoice.id}
                        className="h-[43px] border-b border-[#e5e2da] last:border-0 transition-colors hover:bg-white"
                      >
                        <td className="whitespace-nowrap px-3.5 font-mono text-[9px] text-[#39423b]">
                          {invoice.id}
                        </td>
                        <td className="whitespace-nowrap px-3.5 text-[10px] text-[#566058]">
                          {invoice.workspace}
                        </td>
                        <td className="px-3.5 text-[9px] text-[#69716b]">
                          {invoice.plan}
                        </td>
                        <td className="px-3.5 font-mono text-[9px] tabular-nums text-[#69716b]">
                          {invoice.seats}
                        </td>
                        <td className="whitespace-nowrap px-3.5 font-mono text-[9px] tabular-nums text-[#202721]">
                          $ {invoice.amount.toLocaleString("en-US")}
                        </td>
                        <td className="whitespace-nowrap px-3.5 font-mono text-[8px] tabular-nums text-[#818880]">
                          {invoice.due}
                        </td>
                        <td className="whitespace-nowrap px-3.5">
                          <div className="flex items-center justify-end gap-2">
                            {invoice.status === "Paid" ? (
                              <span className="inline-flex items-center gap-1 font-mono text-[8px] uppercase tracking-[.07em] text-[#176454]">
                                <i className="h-1.5 w-1.5 rounded-full bg-[#3b9177]" />
                                Paid
                              </span>
                            ) : (
                              <span
                                className={`inline-flex items-center gap-1 font-mono text-[8px] uppercase tracking-[.07em] ${invoice.status === "Overdue" ? "text-[#a84931]" : "text-[#95722f]"}`}
                              >
                                <i
                                  className={`h-1.5 w-1.5 rounded-full ${invoice.status === "Overdue" ? "bg-[#b84c32]" : "bg-[#b28b37]"}`}
                                />
                                {invoice.status}
                              </span>
                            )}
                            {invoice.status !== "Paid" && (
                              <button
                                onClick={() => retryInvoice(invoice)}
                                className="h-[22px] rounded-[3px] border border-[#d8d5cd] px-2 font-mono text-[7px] uppercase tracking-[.08em] text-[#636b64] hover:border-[#aebbb0] hover:bg-white"
                              >
                                Retry
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {visibleInvoices.length === 0 && (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-4 py-8 text-center text-[10px] text-[#7f877f]"
                        >
                          No invoices in this status.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <aside className="flex min-w-0 flex-col gap-5">
            <section className="overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
              <PanelHeading>Billing configuration</PanelHeading>
              <div className="px-4 pt-1">
                <div className="flex min-h-[52px] items-center justify-between gap-3 border-b border-[#e8e5dd]">
                  <div>
                    <p className="text-[10px] font-medium text-[#29322c]">
                      Issue invoices automatically
                    </p>
                    <Mono className="mt-1 block text-[7px] text-[#969b94]">
                      1st of each month
                    </Mono>
                  </div>
                  <Toggle
                    checked={autoInvoice}
                    onChange={() => setAutoInvoice((value) => !value)}
                    label="Automatic invoicing"
                  />
                </div>
                <div className="flex min-h-[52px] items-center justify-between gap-3 border-b border-[#e8e5dd]">
                  <div>
                    <p className="text-[10px] font-medium text-[#29322c]">
                      Dunning retries
                    </p>
                    <Mono className="mt-1 block text-[7px] text-[#969b94]">
                      3 attempts, then suspend
                    </Mono>
                  </div>
                  <Toggle
                    checked={dunningRetries}
                    onChange={() => setDunningRetries((value) => !value)}
                    label="Dunning retries"
                  />
                </div>
                <div className="flex h-[42px] items-center justify-between">
                  <Mono className="text-[7px] text-[#92978f]">
                    Grace period · 14 days
                  </Mono>
                  <button
                    onClick={() =>
                      notify("Billing configuration saved in this session.")
                    }
                    className="h-[23px] rounded-[3px] bg-[#111713] px-2.5 font-mono text-[7px] font-medium uppercase tracking-[.08em] text-white hover:bg-[#176454]"
                  >
                    Save
                  </button>
                </div>
              </div>
            </section>

            <section className="overflow-hidden rounded-[8px] border border-[#dedbd3] bg-[#fbfaf6]">
              <PanelHeading>How suspension works</PanelHeading>
              <ul className="px-4">
                {suspensionNotes.map((note) => (
                  <li
                    key={note}
                    className="flex gap-2 border-b border-[#e8e5dd] py-2 text-[9px] leading-[1.65] text-[#606860] last:border-0"
                  >
                    <i className="ri-information-line mt-0.5 shrink-0 text-[10px] text-[#8e7951]" />
                    {note}
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
      </div>
      {editingPlan && (
        <PriceDialog
          plan={editingPlan}
          price={draftPrice}
          onPriceChange={setDraftPrice}
          onClose={() => setEditingPlan(null)}
          onSave={savePlan}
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
