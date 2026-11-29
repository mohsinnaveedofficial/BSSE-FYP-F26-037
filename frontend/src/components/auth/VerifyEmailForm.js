"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Field from "./Field";
import Notice from "./Notice";
import { getPreviewAccount, savePreviewAccount } from "./previewAccount";

export default function VerifyEmailForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function onResend(e) {
    e.preventDefault();
    setError("");
    setMessage("");

    try {
      const account = getPreviewAccount();
      if (!account) {
        setError("No preview account was found. Create an account before requesting verification.");
        return;
      }

      if (account.email.toLowerCase() !== email.trim().toLowerCase()) {
        setError("Use the email address entered when you created this account.");
        return;
      }

      if (account.emailVerified) {
        setMessage("This email is already verified. You can sign in.");
        setSent(false);
        return;
      }

      setSent(true);
      setMessage("A local verification link is ready. Open it below to finish verification.");
    } catch {
      setError("The saved account could not be read. Create the account again to restart this preview flow.");
    }
  }

  function onOpenVerification() {
    setError("");

    let account;
    try {
      account = getPreviewAccount();
    } catch {
      setError("The saved account could not be read. Create the account again to restart this preview flow.");
      return;
    }

    if (!account || account.email.toLowerCase() !== email.trim().toLowerCase()) {
      setError("The verification link no longer matches a saved account. Request a new link.");
      setSent(false);
      return;
    }

    try {
      savePreviewAccount({ ...account, emailVerified: true });
    } catch {
      setError("We couldn't complete verification in this browser. Check that site storage is available and try again.");
      return;
    }

    router.push("/verification-success");
  }

  return (
    <>
      <div className="auth-card auth-panel mt-7">
        <form onSubmit={onResend} className="space-y-4">
          <Field
            id="email"
            label="Work email"
            icon="ri-mail-line"
            type="email"
            placeholder="you@company.com"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setSent(false);
              setMessage("");
              setError("");
            }}
          />

          <Notice title="Email delivery is not connected">
            This preview does not send email. The verification step below is a local simulation so you can complete the flow.
          </Notice>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              disabled={!sent}
              onClick={onOpenVerification}
              className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0c1210] px-4 text-[13.5px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <i className="ri-mail-check-line text-[15px]" />
              Open verification link
            </button>
            <button
              type="submit"
              className="auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md border border-[var(--line-strong)] bg-transparent px-4 text-[13.5px] font-medium text-[#0c1210] hover:border-[#0c1210]/40 hover:bg-[#fbf9f4] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Resend verification
            </button>
          </div>

          {message && <p role="status" className="text-[12px] leading-relaxed text-[#0f5f4f]">{message}</p>}
          {error && <p role="alert" className="text-[12px] leading-relaxed text-[#b23f20]">{error}</p>}

          <p className="mono text-[10px] leading-relaxed text-[#9aa19b]">
            link expired?{" "}
            <Link href="/verification-error" className="cursor-pointer underline underline-offset-4">
              see the failure state
            </Link>
          </p>
        </form>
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