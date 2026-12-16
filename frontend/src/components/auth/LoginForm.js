"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { homeForRole, safeNextPath } from "@/lib/routing";
import Field from "./Field";
import {
  getGithubAuthUrl,
  useLoginMutation,
  useLoginWithOtpMutation,
  useSendLoginOtpMutation,
} from "@/lib/api/hooks";
import { normalizeApiError } from "@/lib/api/client";
import {
  loginSchema,
  sendOtpSchema,
  validateWithSchema,
  verifyOtpSchema,
} from "@/lib/validation/schemas";

const primaryBtn =
  "auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0c1210] px-4 text-[13.5px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-60";
const secondaryBtn =
  "auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md border border-[var(--line-strong)] bg-transparent px-4 text-[13.5px] font-medium text-[#0c1210] hover:border-[#0c1210]/40 hover:bg-[#fbf9f4] disabled:cursor-not-allowed disabled:opacity-60";


// Steps: "email" → choose method → "password" | "otp"
export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // A requested path (for example a console page opened while signed out) wins.
  // Otherwise the account lands in its own home: /admin for a super admin.
  const requestedNext = safeNextPath(searchParams.get("next"));
  const landAfterSignIn = (user) => router.push(requestedNext ?? homeForRole(user?.role));
  const [step, setStep] = useState("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState(() => searchParams.get("error") || "");

  const loginMutation = useLoginMutation();
  const sendOtpMutation = useSendLoginOtpMutation();
  const otpLoginMutation = useLoginWithOtpMutation();

  function checkEmail() {
    const parsed = validateWithSchema(sendOtpSchema, { email });
    if (!parsed.success) {
      setError(parsed.firstError);
      return null;
    }
    return parsed.data.email;
  }

  function choosePassword() {
    setError("");
    if (checkEmail()) setStep("password");
  }

  async function choosePasswordless() {
    setError("");
    const value = checkEmail();
    if (!value) return;
    try {
      await sendOtpMutation.mutateAsync({ email: value });
      setOtp("");
      setStep("otp");
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  }

  async function submitPassword(e) {
    e.preventDefault();
    setError("");
    const parsed = validateWithSchema(loginSchema, { email, password });
    if (!parsed.success) {
      setError(parsed.firstError);
      return;
    }
    try {
      const user = await loginMutation.mutateAsync(parsed.data);
      landAfterSignIn(user);
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  }

  async function submitOtp(e) {
    e.preventDefault();
    setError("");
    const parsed = validateWithSchema(verifyOtpSchema, { email, otp });
    if (!parsed.success) {
      setError(parsed.firstError);
      return;
    }
    try {
      const user = await otpLoginMutation.mutateAsync(parsed.data);
      landAfterSignIn(user);
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  }

  function backToEmail() {
    setStep("email");
    setPassword("");
    setOtp("");
    setError("");
  }

  const emailChip = (
    <div className="flex items-center justify-between gap-3 rounded-md border border-[var(--line)] bg-white px-3 py-2.5">
      <span className="flex min-w-0 items-center gap-2 text-[13px] text-[#0c1210]">
        <i className="ri-mail-line text-[14px] text-[#9aa19b]" />
        <span className="truncate">{email.trim()}</span>
      </span>
      <button
        type="button"
        onClick={backToEmail}
        className="cursor-pointer text-[11.5px] font-medium text-[#0f5f4f] underline-offset-4 hover:underline"
      >
        Change
      </button>
    </div>
  );

  return (
    <>
      <div className="auth-card auth-panel mt-7">
        {step === "email" && (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              choosePassword();
            }}
            className="space-y-4"
          >
            <Field
              id="email"
              label="Work email"
              icon="ri-mail-line"
              type="email"
              placeholder="you@company.com"
              autoComplete="email"
              autoFocus
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError("");
              }}
            />
            <button type="submit" className={primaryBtn}>
              <i className="ri-lock-line text-[14px]" />
              Continue with password
            </button>
            <button
              type="button"
              onClick={choosePasswordless}
              disabled={sendOtpMutation.isPending}
              className={secondaryBtn}
            >
              <i className="ri-mail-send-line text-[14px]" />
              {sendOtpMutation.isPending ? "Sending code…" : "Continue without password"}
            </button>

            <div className="flex items-center gap-3 py-1" aria-hidden="true">
              <span className="h-px flex-1 bg-[var(--line)]" />
              <span className="mono text-[9.5px] uppercase tracking-[0.14em] text-[#9aa19b]">or</span>
              <span className="h-px flex-1 bg-[var(--line)]" />
            </div>

            <a href={getGithubAuthUrl()} className={secondaryBtn}>
              <i className="ri-github-fill text-[15px]" />
              Continue with GitHub
            </a>
          </form>
        )}

        {step === "password" && (
          <form noValidate onSubmit={submitPassword} className="space-y-4">
            {emailChip}
            <div>
              <Field
                id="password"
                label="Password"
                icon="ri-lock-line"
                password
                placeholder="Enter your password"
                autoComplete="current-password"
                autoFocus
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError("");
                }}
              />
              <div className="mt-2 text-right">
                <Link
                  href={`/forgot-password?email=${encodeURIComponent(email.trim())}`}
                  className="cursor-pointer text-[11.5px] font-medium text-[#0f5f4f] underline-offset-4 hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
            </div>
            <button type="submit" className={primaryBtn} disabled={loginMutation.isPending}>
              {loginMutation.isPending ? "Signing in…" : <>Sign in<i className="ri-arrow-right-line text-[14px]" /></>}
            </button>
            <button
              type="button"
              onClick={choosePasswordless}
              disabled={sendOtpMutation.isPending}
              className={secondaryBtn}
            >
              <i className="ri-mail-send-line text-[14px]" />
              {sendOtpMutation.isPending ? "Sending code…" : "Email me a sign-in code instead"}
            </button>
          </form>
        )}

        {step === "otp" && (
          <form noValidate onSubmit={submitOtp} className="space-y-4">
            {emailChip}
            <p className="text-[12.5px] leading-[1.65] text-[#5d6660]">
              We sent a 6-digit code to your email. It expires in 10 minutes.
            </p>
            <Field
              id="otp"
              label="Sign-in code"
              icon="ri-shield-keyhole-line"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="123456"
              autoFocus
              required
              value={otp}
              onChange={(e) => {
                setOtp(e.target.value.replace(/\D/g, ""));
                setError("");
              }}
            />
            <button type="submit" className={primaryBtn} disabled={otpLoginMutation.isPending}>
              {otpLoginMutation.isPending ? "Verifying…" : <>Sign in<i className="ri-arrow-right-line text-[14px]" /></>}
            </button>
            <div className="flex items-center justify-between text-[12px]">
              <button
                type="button"
                onClick={choosePasswordless}
                disabled={sendOtpMutation.isPending}
                className="cursor-pointer font-medium text-[#0f5f4f] underline-offset-4 hover:underline disabled:opacity-60"
              >
                {sendOtpMutation.isPending ? "Sending…" : "Resend code"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setStep("password");
                }}
                className="cursor-pointer text-[#5d6660] underline-offset-4 hover:underline"
              >
                Use password instead
              </button>
            </div>
          </form>
        )}

        {error && (
          <p role="alert" className="mt-4 text-[12px] leading-relaxed text-[#b23f20]">
            {error}
          </p>
        )}
      </div>

      <div className="mt-6 space-y-2">
        <p className="text-[12.5px] text-[#5d6660]">
          New to OpsIntel?{" "}
          <Link href="/auth/signup" className="cursor-pointer font-medium text-[#0f5f4f] underline-offset-4 hover:underline">
            Create a team account
          </Link>
        </p>
        <p className="text-[11.5px] text-[#8a918b]">
          Joining a team? Use the invitation link your admin emailed you.
        </p>
      </div>
    </>
  );
}
