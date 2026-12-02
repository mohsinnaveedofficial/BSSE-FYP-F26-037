"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Field from "./Field";
import Notice from "./Notice";
import { getPreviewAccount, verifyPreviewPassword } from "./previewAccount";

const btn =
  "auth-btn flex h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-md px-4 text-[13.5px] font-medium disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer bg-[#0c1210] text-[#f4f2ec] hover:bg-[#0f5f4f]";

export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    setIsSubmitting(true);

    try {
      const account = getPreviewAccount();
      if (!account || account.email.toLowerCase() !== email.trim().toLowerCase()) {
        setError("Email or password is incorrect.");
        return;
      }

      if (!account.emailVerified) {
        setError("Verify your email before signing in.");
        return;
      }

      if (!(await verifyPreviewPassword(account, password))) {
        setError("Email or password is incorrect.");
        return;
      }

      router.push(account.onboardingComplete === false ? "/welcome" : "/dashboard");
    } catch {
      setError("We couldn't check your saved account in this browser. Check that site storage and Web Crypto are available.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <div className="auth-card auth-panel mt-7">
        <form onSubmit={onSubmit} className="space-y-4">
          <Field
            id="email"
            label="Work email"
            icon="ri-mail-line"
            type="email"
            placeholder="you@company.com"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <div>
            <Field
              id="password"
              label="Password"
              icon="ri-lock-line"
              password
              placeholder="Enter your password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <div className="mt-2 text-right">
              <Link href="/forgot-password" className="cursor-pointer text-[11.5px] font-medium text-[#0f5f4f] underline-offset-4 hover:underline">
                Forgot password?
              </Link>
            </div>
          </div>
          <button type="submit" className={btn} disabled={isSubmitting}>
            {isSubmitting ? "Signing in…" : <>Sign in<i className="ri-arrow-right-line text-[14px]" /></>}
          </button>
          {error && <p role="alert" className="text-[12px] leading-relaxed text-[#b23f20]">{error}</p>}
        </form>

        <div className="mt-6">
          <Notice title="Preview authentication">
            Passwords are stored as salted hashes in this browser only. No credentials reach a server and no email is sent.
          </Notice>
        </div>

        <p className="mono mt-5 text-[10px] leading-relaxed text-[#9aa19b]">
          having trouble?{" "}
          <Link href="/verify-email" className="cursor-pointer text-[#5d6660] underline underline-offset-4">
            resend verification
          </Link>
        </p>
      </div>

      <div className="mt-6">
        <p className="text-[12.5px] text-[#5d6660]">
          New to OpsIntel?{" "}
          <Link href="/auth/signup" className="cursor-pointer font-medium text-[#0f5f4f] underline-offset-4 hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </>
  );
}