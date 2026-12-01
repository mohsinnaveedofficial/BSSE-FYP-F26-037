"use client";

import { useState } from "react";
import Link from "next/link";
import Field from "./Field";
import Notice from "./Notice";
import { createPasswordResetRequest, getPreviewAccount } from "./previewAccount";

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [resetHref, setResetHref] = useState("");

  function onSubmit(e) {
    e.preventDefault();
    setSentTo("");
    setResetHref("");
    const value = email.trim();
    if (!value) return setError("Enter your work email.");
    if (!emailRe.test(value)) return setError("Enter a valid email address.");
    setError("");

    try {
      const account = getPreviewAccount();
      if (account && account.email.toLowerCase() === value.toLowerCase()) {
        const request = createPasswordResetRequest(value);
        setResetHref(`/reset-password?token=${encodeURIComponent(request.token)}`);
      }
    } catch {
      setError("We couldn't prepare a reset link in this browser. Check that site storage is available and try again.");
      return;
    }

    setSentTo(value);
  }

  return (
    <>
      <div className="auth-card auth-panel mt-7">
        <form noValidate onSubmit={onSubmit} className="space-y-4">
          <div className={error ? "[&_.field-input]:border-[#c1441d]" : ""}>
            <Field
              id="email"
              label="Work email"
              icon="ri-mail-line"
              type="email"
              placeholder="you@company.com"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError("");
              }}
              aria-invalid={error ? "true" : "false"}
              required
            />
            {error && (
              <p role="alert" className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-[#c1441d]">
                <i className="ri-error-warning-line text-[13px]" />
                {error}
              </p>
            )}
          </div>

          <button
            type="submit"
            className="auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0c1210] px-4 text-[13.5px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Request reset link<i className="ri-arrow-right-line text-[14px]" />
          </button>
        </form>

        {sentTo && (
          <div className="mt-6">
            <Notice title="Reset link requested">
              If an account exists for {sentTo}, a reset link is ready in this browser. This preview does not send email.
              {resetHref && (
                <Link href={resetHref} className="mt-2 inline-flex cursor-pointer font-medium text-[#0f5f4f] underline underline-offset-4">
                  Open reset link
                </Link>
              )}
            </Notice>
          </div>
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
        <Link href="/auth/login" className="cursor-pointer font-medium text-[#0f5f4f] underline-offset-4 hover:underline">
          Back to sign in
        </Link>
        <Link href="/auth/signup" className="cursor-pointer text-[#5d6660] underline-offset-4 hover:underline">
          Create an account
        </Link>
      </div>
    </>
  );
}