import Link from "next/link";

export const metadata = {
  title: { absolute: "Member access request · OpsIntel console · OpsIntel" },
  description: "Review the member access request linked from the approval inbox.",
};

export default function MemberAccessRequestPage() {
  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="px-4 py-5 lg:px-8 lg:py-6">
          <div className="flex items-center gap-2">
            <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
            <span className="mono-label text-[#8a918b]">settings · members</span>
          </div>
          <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
            Member access request
          </h1>
          <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
            Request acc-22 for Omar Haddad in northwind-labs.
          </p>
        </div>
      </div>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <section className="console-panel max-w-[720px] overflow-hidden">
          <div className="border-b border-[var(--line)] px-4 py-3.5">
            <p className="mono text-[9px] uppercase tracking-[0.1em] text-[#8a918b]">
              acc-22 · invited by m.lindqvist
            </p>
            <h2 className="mt-2 text-[15px] font-medium text-[#0c1210]">
              Omar Haddad needs member access
            </h2>
          </div>
          <dl className="grid gap-0 border-b border-[var(--line)] sm:grid-cols-3">
            {[
              ["Workspace", "northwind-labs"],
              ["Role requested", "member"],
              ["Invite expires", "in 6 days"],
            ].map(([label, value]) => (
              <div key={label} className="border-b border-[var(--line)] px-4 py-2.5 last:border-0 sm:border-b-0 sm:border-r sm:last:border-r-0">
                <dt className="mono text-[8.5px] uppercase tracking-[0.12em] text-[#a8ada7]">
                  {label}
                </dt>
                <dd className="mono mt-1 text-[10.5px] text-[#0c1210]">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="px-4 py-3.5">
            <p className="mono-label mb-2 text-[#8a918b]">evidence</p>
            <ul className="space-y-1.5">
              <li className="flex gap-2 text-[11.5px] leading-[1.6] text-[#4c544f]">
                <i className="ri-check-line mt-[2px] text-[12px] text-[#0f5f4f]" />
                Invite expires in 6 days
              </li>
              <li className="flex gap-2 text-[11.5px] leading-[1.6] text-[#4c544f]">
                <i className="ri-check-line mt-[2px] text-[12px] text-[#0f5f4f]" />
                No repository write scope requested
              </li>
            </ul>
          </div>
          <div className="border-t border-[var(--line)] px-4 py-3">
            <p className="text-[11px] leading-relaxed text-[#6d756f]">
              Access decisions are simulated in this demo. Return to the inbox to
              record or revise the request decision; no workspace access is changed.
            </p>
            <Link
              href="/inbox"
              className="mono mt-3 inline-flex cursor-pointer items-center gap-1.5 text-[9.5px] uppercase tracking-[0.08em] text-[#0f5f4f] hover:underline"
            >
              return to approval inbox
              <i className="ri-arrow-left-line text-[11px]" />
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
