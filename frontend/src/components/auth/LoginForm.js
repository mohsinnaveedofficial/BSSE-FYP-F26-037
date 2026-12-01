"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Field from "./Field";
import Notice from "./Notice";
import { getGithubAuthUrl, useLoginMutation } from "@/lib/api/hooks";
import { normalizeApiError } from "@/lib/api/client";
import { loginSchema, validateWithSchema } from "@/lib/validation/schemas";

const btn =
  "auth-btn flex h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-md px-4 text-[13.5px] font-medium disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer bg-[#0c1210] text-[#f4f2ec] hover:bg-[#0f5f4f]";

export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState("");
  const loginMutation = useLoginMutation();

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    setFieldErrors({});

    const parsed = validateWithSchema(loginSchema, { email, password });
    if (!parsed.success) {
      setFieldErrors(parsed.errors);
      setError(parsed.firstError);
      return;
    }

    try {
      await loginMutation.mutateAsync(parsed.data);
      router.push("/dashboard");
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  }

  return (
    <>
      <div className="auth-card auth-panel mt-7">
        <form noValidate onSubmit={onSubmit} className="space-y-4">
          <div className={fieldErrors.email ? "[&_.field-input]:border-[#c1441d]" : ""}>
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
                if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: undefined }));
              }}
            />
          </div>
          <div className={fieldErrors.password ? "[&_.field-input]:border-[#c1441d]" : ""}>
            <Field
              id="password"
              label="Password"
              icon="ri-lock-line"
              password
              placeholder="Enter your password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
              }}
            />
            <div className="mt-2 text-right">
              <Link href="/forgot-password" className="cursor-pointer text-[11.5px] font-medium text-[#0f5f4f] underline-offset-4 hover:underline">
                Forgot password?
              </Link>
            </div>
          </div>
          <button type="submit" className={btn} disabled={loginMutation.isPending}>
            {loginMutation.isPending ? "Signing in…" : <>Sign in<i className="ri-arrow-right-line text-[14px]" /></>}
          </button>

          <a
            href={getGithubAuthUrl()}
            className="auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md border border-[var(--line-strong)] bg-transparent px-4 text-[13.5px] font-medium text-[#0c1210] hover:border-[#0c1210]/40 hover:bg-[#fbf9f4]"
          >
            <i className="ri-github-fill text-[15px]" />
            Continue with GitHub
          </a>

          {error && <p role="alert" className="text-[12px] leading-relaxed text-[#b23f20]">{error}</p>}
        </form>

        <div className="mt-6">
          <Notice title="Session security">
            Authentication uses HttpOnly JWT cookies with automatic refresh token rotation.
          </Notice>
        </div>

        <p className="mono mt-5 text-[10px] leading-relaxed text-[#9aa19b]">
          having trouble?{" "}
          <Link href="/verify-email" className="cursor-pointer text-[#5d6660] underline underline-offset-4">
            verify email with OTP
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