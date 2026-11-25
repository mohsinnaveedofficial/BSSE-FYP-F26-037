"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Field from "./Field";
import Notice from "./Notice";

export default function VerifyEmailForm() {
  const router = useRouter();
  const [sent, setSent] = useState(false);

  return (
    <>
      <div className="auth-card auth-panel mt-7">
        <div className="space-y-4">
          <Field id="email" label="Work email" icon="ri-mail-line" type="email" placeholder="you@company.com" autoComplete="email" />

          <Notice title="Email delivery is not connected">
            This preview does not send email. The verification step below is a local simulation so you can complete the flow.
          </Notice>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              disabled={!sent}
              onClick={() => router.push("/login")}
              className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0c1210] px-4 text-[13.5px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <i className="ri-mail-check-line text-[15px]" />
              Open verification link
            </button>
            <button
              type="button"
              onClick={() => setSent(true)}
              className="auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md border border-[var(--line-strong)] bg-transparent px-4 text-[13.5px] font-medium text-[#0c1210] hover:border-[#0c1210]/40 hover:bg-[#fbf9f4] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Resend verification
            </button>
          </div>

          <p className="mono text-[10px] leading-relaxed text-[#9aa19b]">
            link expired?{" "}
            <Link href="/verification-error" className="cursor-pointer underline underline-offset-4">
              see the failure state
            </Link>
          </p>
        </div>
      </div>

      <div className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
          <Link href="/auth/signup" className="cursor-pointer text-[#5d6660] underline-offset-4 hover:underline">
            Use a different email
          </Link>
          <Link href="/auth/login" className="cursor-pointer font-medium text-[#0f5f4f] underline-offset-4 hover:underline">
            Back to sign in
          </Link>
        </div>
      </div>
    </>
  );
}