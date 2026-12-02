"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Field from "./Field";
import Notice from "./Notice";
import { createPasswordCredential, savePreviewAccount } from "./previewAccount";
import { getPasswordScore, passwordRules } from "./passwordPolicy";

const levels = ["–", "Weak", "Weak", "Fair", "Good", "Strong"];
const barColor = { weak: "bg-[#c1441d]", fair: "bg-[#c28a2b]", good: "bg-[#0f5f4f]" };

export default function SignupForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const results = passwordRules.map(([, test]) => test(password));
  const score = getPasswordScore(password);
  const tone = score <= 2 ? "weak" : score === 3 ? "fair" : "good";

  async function onSubmit(e) {
    e.preventDefault();
    setError("");

    if (score < passwordRules.length) {
      setError("Choose a password that meets all five requirements.");
      return;
    }

    if (!agreed) {
      setError("Agree to the acceptable use policy to create your account.");
      return;
    }

    const formData = new FormData(e.currentTarget);
    const account = {
      name: String(formData.get("name")).trim(),
      email: String(formData.get("email")).trim(),
      company: String(formData.get("company")).trim(),
      emailVerified: false,
      onboardingComplete: false,
      createdAt: new Date().toISOString(),
    };

    setIsSubmitting(true);
    try {
      const credential = await createPasswordCredential(password);
      savePreviewAccount({ ...account, ...credential });
    } catch {
      setError("We couldn't securely save your account in this browser. Check that browser storage and Web Crypto are available, then try again.");
      setIsSubmitting(false);
      return;
    }

    router.push("/signup-success");
  }

  return (
    <>
      <div className="auth-card auth-panel mt-7">
        <form onSubmit={onSubmit} className="space-y-4">
          <Field id="name" label="Full name" icon="ri-user-line" type="text" placeholder="Dana Kovac" autoComplete="name" required />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="email" label="Work email" icon="ri-mail-line" type="email" placeholder="you@company.com" autoComplete="email" required />
            <Field
              id="company"
              label="Company"
              icon="ri-building-line"
              type="text"
              placeholder="Northwind"
              autoComplete="organization"
              labelRight={<span className="mono text-[9.5px] uppercase tracking-[0.14em] text-[#9aa19b]">optional</span>}
            />
          </div>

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
            disabled={isSubmitting}
            className="auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0c1210] px-4 text-[13.5px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? "Creating account…" : <>Create account<i className="ri-arrow-right-line text-[14px]" /></>}
          </button>
          {error && <p role="alert" className="text-[12px] leading-relaxed text-[#b23f20]">{error}</p>}
        </form>

        <div className="mt-6">
          <Notice title="Preview environment">
            Your account is created in this browser only. The password is stored as a salted hash; email verification is simulated and no email is sent.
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