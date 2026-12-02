"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Field from "./Field";
import Notice from "./Notice";
import {
  useResendVerificationOtpMutation,
  useVerifyEmailOtpMutation,
} from "@/lib/api/hooks";
import { normalizeApiError } from "@/lib/api/client";
import {
  sendOtpSchema,
  validateWithSchema,
  verifyOtpSchema,
} from "@/lib/validation/schemas";

export default function VerifyEmailForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState(() => searchParams.get("email") || "");
  const [otp, setOtp] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const verifyMutation = useVerifyEmailOtpMutation();
  const resendMutation = useResendVerificationOtpMutation();

  async function onVerify(e) {
    e.preventDefault();
    setError("");
    setMessage("");

    const parsed = validateWithSchema(verifyOtpSchema, { email, otp });
    if (!parsed.success) {
      setError(parsed.firstError);
      return;
    }

    try {
      await verifyMutation.mutateAsync(parsed.data);
      // Verifying signs the user in; new admins continue to team onboarding.
      router.push("/onboarding");
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  }

  async function onResend() {
    setError("");
    setMessage("");

    const parsed = validateWithSchema(sendOtpSchema, { email });
    if (!parsed.success) {
      setError(parsed.firstError);
      return;
    }

    try {
      await resendMutation.mutateAsync(parsed.data);
      setMessage("A fresh 6-digit verification code has been sent.");
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  }

  return (
    <>
      <div className="auth-card auth-panel mt-7">
        <form noValidate onSubmit={onVerify} className="space-y-4">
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
              setError("");
            }}
          />

          <Field
            id="otp"
            label="6-digit verification code"
            icon="ri-shield-keyhole-line"
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder="123456"
            required
            value={otp}
            onChange={(e) => {
              setOtp(e.target.value);
              setError("");
            }}
          />

          <Notice title="Check your inbox">
            Enter the 6-digit OTP sent to your work email to activate your account.
          </Notice>

          <div className="flex flex-col gap-2.5">
            <button
              type="submit"
              disabled={verifyMutation.isPending}
              className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0c1210] px-4 text-[13.5px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <i className="ri-mail-check-line text-[15px]" />
              {verifyMutation.isPending ? "Verifying…" : "Verify email"}
            </button>
            <button
              type="button"
              onClick={onResend}
              disabled={resendMutation.isPending}
              className="auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md border border-[var(--line-strong)] bg-transparent px-4 text-[13.5px] font-medium text-[#0c1210] hover:border-[#0c1210]/40 hover:bg-[#fbf9f4] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {resendMutation.isPending ? "Sending…" : "Resend verification code"}
            </button>
          </div>

          {message && <p role="status" className="text-[12px] leading-relaxed text-[#0f5f4f]">{message}</p>}
          {error && <p role="alert" className="text-[12px] leading-relaxed text-[#b23f20]">{error}</p>}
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