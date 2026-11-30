"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AuthSplit from "./AuthSplit";
import Field from "./Field";
import {
  consumePasswordResetRequest,
  createPasswordCredential,
  getPasswordResetRequest,
  getPasswordResetRequestSnapshot,
  getPreviewAccount,
  getServerPasswordResetRequestSnapshot,
  savePreviewAccount,
  subscribeToPasswordResetRequest,
} from "./previewAccount";
import { getPasswordScore, passwordRules } from "./passwordPolicy";

function InvalidResetLink() {
  return (
    <AuthSplit
      eyebrow="password reset"
      title="This reset link can't be used."
      lead="Reset links expire after 30 minutes and can only be used once. Request a new one to continue."
    >
      <div className="auth-card auth-panel mt-7">
        <div role="alert" className="flex gap-2.5 rounded-md border border-[#e6c6b8] bg-[#fbeee8] px-3.5 py-3 text-[12.5px] leading-[1.6] text-[#8c341d]">
          <i className="ri-error-warning-line mt-0.5 text-[15px]" aria-hidden="true" />
          <span>
            <span className="block font-medium">Invalid or expired link</span>
            <span className="mt-0.5 block">No active reset request was found for this link in the current browser.</span>
          </span>
        </div>
        <Link
          href="/forgot-password"
          className="auth-btn mt-5 flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0c1210] px-4 text-[13.5px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]"
        >
          Request a new link<i className="ri-arrow-right-line text-[14px]" aria-hidden="true" />
        </Link>
      </div>

      <div className="mt-6 text-[12.5px]">
        <Link href="/auth/login" className="cursor-pointer font-medium text-[#0f5f4f] underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </div>
    </AuthSplit>
  );
}

export default function PasswordResetView({ token }) {
  const router = useRouter();
  const resetSnapshot = useSyncExternalStore(
    subscribeToPasswordResetRequest,
    getPasswordResetRequestSnapshot,
    getServerPasswordResetRequestSnapshot,
  );
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isInvalid, setIsInvalid] = useState(false);
  const [expiredToken, setExpiredToken] = useState("");
  const score = getPasswordScore(password);
  let activeRequest = null;

  if (resetSnapshot) {
    try {
      activeRequest = JSON.parse(resetSnapshot);
    } catch {
      activeRequest = null;
    }
  }
  const expiresAt = typeof activeRequest?.expiresAt === "number" ? activeRequest.expiresAt : null;

  useEffect(() => {
    if (!token || expiresAt === null) return undefined;
    const timeout = window.setTimeout(
      () => setExpiredToken(token),
      Math.max(0, expiresAt - Date.now()),
    );

    return () => window.clearTimeout(timeout);
  }, [expiresAt, token]);

  async function onSubmit(e) {
    e.preventDefault();
    setError("");

    if (score < passwordRules.length) {
      setError("Choose a password that meets all five requirements.");
      return;
    }

    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }

    let request;
    let account;
    try {
      request = getPasswordResetRequest();
      account = getPreviewAccount();
    } catch {
      setError("The reset request could not be read. Request a new link and try again.");
      return;
    }

    if (
      !request ||
      request.token !== token ||
      request.expiresAt <= Date.now() ||
      !account ||
      request.email !== account.email.toLowerCase()
    ) {
      setIsInvalid(true);
      return;
    }

    setIsSubmitting(true);
    try {
      const credential = await createPasswordCredential(password);
      savePreviewAccount({ ...account, ...credential });
      if (!consumePasswordResetRequest(token)) {
        setIsInvalid(true);
        return;
      }
    } catch {
      setError("We couldn't securely update your password in this browser. Check storage and Web Crypto, then try again.");
      setIsSubmitting(false);
      return;
    }

    router.push("/password-reset-success");
  }

  if (resetSnapshot === null) {
    return (
      <AuthSplit
        eyebrow="password reset"
        title="Checking your reset link."
        lead="One moment while we validate the reset request in this browser."
      >
        <div className="auth-card auth-panel mt-7 p-4 text-[12px] text-[#5d6660]" role="status">
          Checking reset request…
        </div>
      </AuthSplit>
    );
  }

  if (
    isInvalid ||
    !token ||
    !activeRequest ||
    activeRequest.token !== token ||
    typeof activeRequest.expiresAt !== "number" ||
    expiredToken === token
  ) {
    return <InvalidResetLink />;
  }

  return (
    <AuthSplit
      eyebrow="password reset"
      title="Choose a new password."
      lead="Use a strong password you have not used for this account before."
    >
      <div className="auth-card auth-panel mt-7">
        <form noValidate onSubmit={onSubmit} className="space-y-4">
          <Field
            id="new-password"
            label="New password"
            icon="ri-lock-line"
            password
            placeholder="Create a strong password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />

          <ul className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
            {passwordRules.map(([label, test]) => {
              const satisfied = test(password);
              return (
                <li key={label} className={`flex items-center gap-2 text-[11.5px] ${satisfied ? "text-[#0f5f4f]" : "text-[#7a827c]"}`}>
                  <i className={`${satisfied ? "ri-check-line" : "ri-subtract-line"} text-[12px]`} />
                  {label}
                </li>
              );
            })}
          </ul>

          <Field
            id="confirm-password"
            label="Confirm new password"
            icon="ri-lock-line"
            password
            placeholder="Enter the new password again"
            autoComplete="new-password"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            required
          />

          {error && <p role="alert" className="text-[12px] leading-relaxed text-[#b23f20]">{error}</p>}

          <button
            type="submit"
            disabled={isSubmitting}
            className="auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0c1210] px-4 text-[13.5px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? "Updating password…" : <>Update password<i className="ri-arrow-right-line text-[14px]" aria-hidden="true" /></>}
          </button>
        </form>

        <p className="mono mt-5 text-[10px] leading-relaxed text-[#9aa19b]">
          Preview only · the new password is stored as a salted hash in this browser.
        </p>
      </div>

      <div className="mt-6 text-[12.5px]">
        <Link href="/auth/login" className="cursor-pointer font-medium text-[#0f5f4f] underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </div>
    </AuthSplit>
  );
}
