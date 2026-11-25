import Link from "next/link";
import Logo from "./Logo";

const cols = [
  ["Product", [["Platform overview", "/platform"], ["Incident investigation", "/platform#investigate"], ["Safe remediation", "/platform#remediate"], ["Integrations", "/platform#integrations"]]],
  ["Company", [["How it works", "/#how-it-works"], ["Safety model", "/#safety"], ["FAQ", "/#faq"]]],
  ["Account", [["Sign in", "/login"], ["Create account", "/signup"], ["Reset password", "/forgot-password"], ["Verify email", "/verify-email"]]],
];

export default function Footer() {
  return (
    <footer className="border-t border-[var(--line)] bg-[#eeece5]">
      <div className="mx-auto w-full px-6 py-14 lg:px-10">
        <div className="grid gap-12 lg:grid-cols-[1.4fr_2fr]">
          <div className="max-w-sm">
            <Logo />
            <p className="mt-4 text-[13.5px] leading-relaxed text-[#5d6660]">
              The AI operations layer for engineering teams. Detect with intelligence, investigate with context, recover with control.
            </p>
            <div className="mono-label mt-6 flex items-center gap-2 text-[#6c756e]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0f5f4f]" />
              platform status · operational
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {cols.map(([title, links]) => (
              <div key={title}>
                <p className="mono-label text-[#8a918b]">{title}</p>
                <ul className="mt-4 space-y-2.5">
                  {links.map(([label, href]) => (
                    <li key={label}>
                      <Link href={href} className="cursor-pointer text-[13.5px] text-[#3f4742] transition-colors hover:text-[#0f5f4f]">
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-3 border-t border-[var(--line)] pt-6 text-[12px] text-[#7a827c] sm:flex-row sm:items-center sm:justify-between">
          <p>© 2026 OpsIntel Technologies. All rights reserved.</p>
          <div className="flex items-center gap-5">
            <span className="mono-label">built for operators</span>
            <span className="hidden h-3 w-px bg-[var(--line-strong)] sm:block" />
            <p>Human approval required for every write action.</p>
          </div>
        </div>
      </div>
    </footer>
  );
}