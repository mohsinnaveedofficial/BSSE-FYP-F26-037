"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Field from "./Field";
import Notice from "./Notice";
import { getPasswordScore, passwordRules } from "./passwordPolicy";
import { getGithubAuthUrl, useRegisterMutation } from "@/lib/api/hooks";
import { normalizeApiError } from "@/lib/api/client";
import { registerSchema, validateWithSchema } from "@/lib/validation/schemas";

const levels = ["–", "Weak", "Weak", "Fair", "Good", "Strong"];
const barColor = { weak: "bg-[#c1441d]", fair: "bg-[#c28a2b]", good: "bg-[#0f5f4f]" };

export default function SignupForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState("");
  const registerMutation = useRegisterMutation();

  const results = passwordRules.map(([, test]) => test(password));
  const score = getPasswordScore(password);
  const tone = score <= 2 ? "weak" : score === 3 ? "fair" : "good";

  async function onSubmit(e) {
    e.preventDefault();
    setError("");

    const parsed = validateWithSchema(registerSchema, { name, email, password });
    if (!parsed.success) {
      setError(parsed.firstError);
      return;
    }

    if (score < passwordRules.length) {
      setError("Choose a password that meets all five requirements.");
      return;
    }

    if (!agreed) {
      setError("Agree to the acceptable use policy to create your account.");
      return;
    }

    try {
      await registerMutation.mutateAsync(parsed.data);
      router.push(`/verify-email?email=${encodeURIComponent(parsed.data.email)}`);
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  }

  return (
    <>
      <div className="auth-card auth-panel mt-7">
        <form noValidate onSubmit={onSubmit} className="space-y-4">
          <Field
            id="name"
            label="Full name"
            icon="ri-user-line"
            type="text"
            placeholder="Dana Kovac"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />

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

          <div>
            <Field
              id="password"
              label="Password"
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

          <label className="flex cursor-pointer items-start gap-2.5 border-t border-[var(--line)] pt-4 text-[12px] leading-[1.6] text-[#5d6660]">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 grid size-4 shrink-0 cursor-pointer appearance-none place-content-center rounded-[3px] border border-[var(--line-strong)] bg-white checked:border-[#0c1210] checked:bg-[#0c1210] after:hidden after:-mt-px after:h-[8px] after:w-[4px] after:rotate-45 after:border-b-[1.5px] after:border-r-[1.5px] after:border-white after:content-[''] checked:after:block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f5f4f]"
            />
            <span>I agree to the acceptable use policy and understand that production writes always require human approval.</span>
          </label>

          <button
            type="submit"
            disabled={registerMutation.isPending}
            className="auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0c1210] px-4 text-[13.5px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {registerMutation.isPending ? "Creating account…" : <>Create account<i className="ri-arrow-right-line text-[14px]" /></>}
          </button>

          <a
            href={getGithubAuthUrl()}
            className="auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md border border-[var(--line-strong)] bg-transparent px-4 text-[13.5px] font-medium text-[#0c1210] hover:border-[#0c1210]/40 hover:bg-[#fbf9f4]"
          >
            <i className="ri-github-fill text-[15px]" />
            Sign up with GitHub
          </a>

          {error && <p role="alert" className="text-[12px] leading-relaxed text-[#b23f20]">{error}</p>}
        </form>

        <div className="mt-6">
          <Notice title="You'll be the team admin">
            Signing up creates a new team with you as its admin. After verifying your email you&apos;ll connect GitHub, install the OpsIntel app and invite teammates. Joining an existing team? Use the invitation link from your admin instead.
          </Notice>
        </div>
      </div>

      <div className="mt-6">
        <p className="text-[12.5px] text-[#5d6660]">
          Already have an account?{" "}
          <Link href="/auth/login" className="cursor-pointer font-medium text-[#0f5f4f] underline-offset-4 hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </>
  );
}