"use client";

import { useState } from "react";
import Link from "next/link";
import Field from "./Field";
import { useForgotPasswordMutation } from "@/lib/api/hooks";
import { normalizeApiError } from "@/lib/api/client";
import { sendOtpSchema, validateWithSchema } from "@/lib/validation/schemas";

export default function ForgotForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");
  const forgotMutation = useForgotPasswordMutation();

  async function onSubmit(e) {
    e.preventDefault();
    setSentTo("");
    setError("");

    const parsed = validateWithSchema(sendOtpSchema, { email });
    if (!parsed.success) {
      setError(parsed.firstError);
      return;
    }

    try {
      await forgotMutation.mutateAsync(parsed.data);
      setSentTo(parsed.data.email);
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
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
            disabled={forgotMutation.isPending}
            className="auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0c1210] px-4 text-[13.5px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {forgotMutation.isPending ? "Sending…" : <>Send reset code<i className="ri-arrow-right-line text-[14px]" /></>}
          </button>

          {sentTo && (
            <div role="status" className="rounded-md border border-[#b9d7cc] bg-[#edf6f2] px-3.5 py-3 text-[12px] leading-[1.6] text-[#0f5f4f]">
              <p className="font-medium">Reset code sent to {sentTo}</p>
              <Link
                href={`/reset-password?email=${encodeURIComponent(sentTo)}`}
                className="mt-1.5 inline-flex items-center gap-1 font-medium underline underline-offset-4"
              >
                Enter code and choose new password
                <i className="ri-arrow-right-line text-[13px]" />
              </Link>
            </div>
          )}
        </form>
      </div>

      <div className="mt-6">
        <Link href="/auth/login" className="cursor-pointer text-[12.5px] font-medium text-[#0f5f4f] underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </div>
    </>
  );
}