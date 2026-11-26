"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Logo from "./Logo";

const nav = [
  ["Platform", "/platform"],
  ["How it works", "/#how-it-works"],
  ["Safety", "/#safety"],
  ["FAQ", "/#faq"],
];

export default function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [progress, setProgress] = useState(0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setScrolled(y > 8);
      setProgress(max > 0 ? (y / max) * 100 : 0);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`sticky top-0 z-50 w-full border-b transition-colors duration-200 bg-[#f4f2ec] ${
        scrolled ? "border-[var(--line)]" : "border-transparent"
      }`}
    >
      <div className="mx-auto flex h-[68px] w-full items-center justify-between px-6 lg:px-10">
        <div className="flex items-center gap-10">
          <Logo />
          <nav className="hidden items-center gap-7 md:flex" aria-label="Primary">
            {nav.map(([label, href]) => (
              <Link
                key={label}
                href={href}
                className="nav-link cursor-pointer text-[13.5px] font-medium text-[#4c544f] transition-colors hover:text-[#0c1210]"
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="hidden items-center gap-3 md:flex">
          <span className="mono-label mr-2 hidden items-center gap-2 text-[#6c756e] lg:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0f5f4f] pulse-dot" />
            All systems normal
          </span>
          <Link
            href="/auth/login"
            className="cursor-pointer whitespace-nowrap rounded-full px-4 py-2 text-[13.5px] font-medium text-[#0c1210] transition-colors hover:bg-[#0c1210]/[0.05]"
          >
            Sign in
          </Link>
          <Link
            href="/auth/signup"
            className="cursor-pointer whitespace-nowrap rounded-full bg-[#0c1210] px-4 py-2 text-[13.5px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]"
          >
            Start free
          </Link>
        </div>

        <button
          type="button"
          aria-expanded={open}
          aria-label="Toggle navigation"
          onClick={() => setOpen((v) => !v)}
          className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[var(--line)] text-[#0c1210] md:hidden"
        >
          <i className={`${open ? "ri-close-line" : "ri-menu-line"} text-[18px]`} />
        </button>
      </div>

      {open && (
        <div className="border-t border-[var(--line)] bg-[#f4f2ec] px-6 pb-6 pt-4 md:hidden">
          <nav className="flex flex-col" aria-label="Mobile">
            {nav.map(([label, href]) => (
              <Link
                key={label}
                href={href}
                onClick={() => setOpen(false)}
                className="border-b border-[var(--line)] py-3 text-[14px] font-medium text-[#4c544f]"
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="mt-5 flex gap-3">
            <Link href="/auth/login" className="flex-1 rounded-full border border-[var(--line-strong)] px-4 py-2.5 text-center text-[13.5px] font-medium text-[#0c1210]">
              Sign in
            </Link>
            <Link href="/auth/signup" className="flex-1 rounded-full bg-[#0c1210] px-4 py-2.5 text-center text-[13.5px] font-medium text-[#f4f2ec]">
              Start free
            </Link>
          </div>
        </div>
      )}

      <div
        className="absolute bottom-0 left-0 h-px bg-[#0f5f4f] opacity-70"
        aria-hidden="true"
        style={{ width: `${progress}%` }}
      />
    </header>
  );
}