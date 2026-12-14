"use client";

import Link from "next/link";
import { normalizeApiError } from "@/lib/api/client";

/** Shown in place of a value the backend does not provide yet. */
export function NoDataYet({ label = "No data yet", className = "" }) {
  return (
    <span className={`mono text-[10px] uppercase tracking-[0.08em] text-[#a8ada7] ${className}`}>
      {label}
    </span>
  );
}

export function LoadingState({ label = "Loading…" }) {
  return (
    <div role="status" aria-live="polite" className="px-4 py-8 text-center text-[12.5px] text-[#7a817b]">
      {label}
    </div>
  );
}

export function EmptyState({ title, description, action = null }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <p className="text-[13px] font-medium text-[#0c1210]">{title}</p>
      {description && <p className="max-w-[46ch] text-[12px] leading-[1.6] text-[#7a817b]">{description}</p>}
      {action}
    </div>
  );
}

/**
 * Error state for a failed query. A 401 here means the token refresh already
 * failed, so the user is sent to sign in again.
 */
export function ErrorState({ error, onRetry, title = "Could not load this data." }) {
  const { status, message } = normalizeApiError(error);
  const signedOut = status === 401;
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <p className="text-[13px] font-medium text-[#8e371d]">{signedOut ? "Your session has expired." : title}</p>
      <p className="max-w-[52ch] text-[12px] leading-[1.6] text-[#7a817b]">
        {signedOut ? "Sign in again to continue." : message}
      </p>
      {signedOut ? (
        <Link
          href="/auth/login"
          className="mono cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] text-[#f4f2ec] hover:bg-[#0f5f4f]"
        >
          Sign in
        </Link>
      ) : (
        onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mono cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] text-[#0c1210] hover:bg-white"
          >
            Retry
          </button>
        )
      )}
    </div>
  );
}

/** Marks a page whose data is still mock data. Shown by the console and admin shells. */
export function PreviewBadge() {
  return (
    <span
      title="This page shows sample data. No backend endpoint exists for it yet."
      className="mono inline-flex items-center rounded-[3px] border border-[#e6d4a9] bg-[#f7f0dc] px-1.5 py-px text-[8.5px] uppercase tracking-[0.12em] text-[#86621a]"
    >
      Preview data
    </span>
  );
}
