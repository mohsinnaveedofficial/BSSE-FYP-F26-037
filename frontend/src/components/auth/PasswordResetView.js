"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AuthSplit from "./AuthSplit";
import Field from "./Field";
import { getPasswordScore, passwordRules } from "./passwordPolicy";
import { useResetPasswordMutation } from "@/lib/api/hooks";
import { normalizeApiError } from "@/lib/api/client";
import { resetPasswordSchema, validateWithSchema } from "@/lib/validation/schemas";

const levels = ["–", "Weak", "Weak", "Fair", "Good", "Strong"];
const barColor = { weak: "bg-[#c1441d]", fair: "bg-[#c28a2b]", good: "bg-[#0f5f4f]" };

export default function PasswordResetView({ initialEmail = "" }) {
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const resetMutation = useResetPasswordMutation();

  const results = passwordRules.map(([, test]) => test(password));
  const score = getPasswordScore(password);
  const tone = score <= 2 ? "weak" : score === 3 ? "fair" : "good";

  async function onSubmit(e) {
    e.preventDefault();
    setError("");

    const parsed = validateWithSchema(resetPasswordSchema, {
      email,
      otp,
      newPassword: password,
    });
    if (!parsed.success) {
      setError(parsed.firstError);
      return;
    }

    if (score < passwordRules.length) {
      setError("Choose a password that meets all five requirements.");
      return;
    }

    if (password !== confirmation) {
      setError("Passwords do not match.");
      return;
    }

    try {
      await resetMutation.mutateAsync(parsed.data);
      router.push("/password-reset-success");
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  }

  return (
    <AuthSplit
      eyebrow="password reset"
      title="Choose a new password."
      lead="Enter the 6-digit reset code sent to your email and set a new password."
    >
      <div className="auth-card auth-panel mt-7">
        <form noValidate onSubmit={onSubmit} className="space-y-4">
          <Field
            id="email"
            label="Work email"
            icon="ri-mail-line"
            type="email"
            placeholder="you@company.com"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          <Field
            id="otp"
            label="6-digit reset code"
            icon="ri-shield-keyhole-line"
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder="123456"
            value={otp}
            onChange={(e) => setOtp(e.target.value)}
            required
          />

          <div>
            <Field
              id="password"
              label="New password"
              icon="ri-lock-line"
              password
              placeholder="Create a strong password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <div className="mt-3 flex items-center gap-3">
              <div className="grid flex-1 grid-cols-5 gap-1">
                {passwordRules.map((_, i) => (
                  <span key={i} className={`h-[3px] rounded-full transition-colors ${i < score ? barColor[tone] : "bg-[var(--line)]"}`} />
                ))}
              </div>
              <span className="mono w-10 text-right text-[9.5px] uppercase tracking-[0.12em] text-[#9aa19b]">{levels[score]}</span>
            </div>
            <ul className="mt-3 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
              {passwordRules.map(([label], i) => (
                <li key={label} className={`flex items-center gap-2 text-[11.5px] transition-colors ${results[i] ? "text-[#0f5f4f]" : "text-[#7a827c]"}`}>
                  <i className={`${results[i] ? "ri-check-line" : "ri-subtract-line"} text-[12px]`} />
                  {label}
                </li>
              ))}
            </ul>
          </div>

          <Field
            id="confirm"
            label="Confirm new password"
            icon="ri-lock-check-line"
            password
            placeholder="Repeat your new password"
            autoComplete="new-password"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            required
          />

          <button
            type="submit"
            disabled={resetMutation.isPending}
            className="auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0c1210] px-4 text-[13.5px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {resetMutation.isPending ? "Updating…" : <>Reset password<i className="ri-arrow-right-line text-[14px]" /></>}
          </button>

          {error && <p role="alert" className="text-[12px] leading-relaxed text-[#b23f20]">{error}</p>}
        </form>
      </div>

      <div className="mt-6 text-[12.5px]">
        <Link href="/auth/login" className="cursor-pointer font-medium text-[#0f5f4f] underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </div>
    </AuthSplit>
  );
}
