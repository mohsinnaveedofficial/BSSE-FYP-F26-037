"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Field from "./Field";
import { getPasswordScore, passwordRules } from "./passwordPolicy";
import { useAcceptInvitationMutation, useInvitationPreview } from "@/lib/api/hooks";
import { normalizeApiError } from "@/lib/api/client";

export default function AcceptInviteForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") || "";
  const validToken = /^[a-f0-9]{64}$/.test(token);
  const preview = useInvitationPreview(validToken ? token : "");
  const accept = useAcceptInvitationMutation();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const results = passwordRules.map(([, test]) => test(password));
  const score = getPasswordScore(password);

  if (!validToken || preview.isError) {
    return (
      <div className="auth-card auth-panel mt-7 space-y-4">
        <p className="text-[13.5px] leading-[1.65] text-[#5d6660]">
          {validToken
            ? normalizeApiError(preview.error).message
            : "This invitation link is incomplete. Open the link from your invitation email again."}
        </p>
        <Link href="/auth/login" className="inline-block text-[12.5px] font-medium text-[#0f5f4f] underline-offset-4 hover:underline">
          Go to sign in
        </Link>
      </div>
    );
  }

  if (preview.isPending) {
    return <div className="auth-card auth-panel mt-7 h-[280px] animate-pulse" aria-busy="true" />;
  }

  const invite = preview.data;

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (name.trim().length < 2) return setError("Enter your full name.");
    if (score < passwordRules.length) return setError("Choose a password that meets all the requirements.");
    if (password !== confirm) return setError("Passwords don't match.");
    try {
      await accept.mutateAsync({ token, name: name.trim(), password });
      router.replace("/dashboard");
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  }

  return (
    <div className="auth-card auth-panel mt-7">
      <div className="mb-5 rounded-md border border-[var(--line)] bg-white px-4 py-3 text-[12.5px] leading-[1.6] text-[#5d6660]">
        <strong className="text-[#0c1210]">{invite.inviterName}</strong> invited you to join{" "}
        <strong className="text-[#0c1210]">{invite.teamName}</strong> as a team member.
      </div>
      <form noValidate onSubmit={submit} className="space-y-4">
        <Field id="email" label="Email" icon="ri-mail-line" type="email" value={invite.email} readOnly disabled />
        <Field
          id="name"
          label="Full name"
          icon="ri-user-line"
          type="text"
          autoComplete="name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div>
          <Field
            id="password"
            label="Create password"
            icon="ri-lock-line"
            password
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <ul className="mt-3 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
            {passwordRules.map(([label], i) => (
              <li key={label} className={`flex items-center gap-2 text-[11.5px] ${results[i] ? "text-[#0f5f4f]" : "text-[#7a827c]"}`}>
                <i className={`${results[i] ? "ri-check-line" : "ri-subtract-line"} text-[12px]`} />
                {label}
              </li>
            ))}
          </ul>
        </div>
        <Field
          id="confirm"
          label="Confirm password"
          icon="ri-lock-line"
          password
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        <button
          type="submit"
          disabled={accept.isPending}
          className="auth-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-[#0c1210] px-4 text-[13.5px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {accept.isPending ? "Joining…" : <>Join {invite.teamName}<i className="ri-arrow-right-line text-[14px]" /></>}
        </button>
        {error && <p role="alert" className="text-[12px] leading-relaxed text-[#b23f20]">{error}</p>}
      </form>
    </div>
  );
}
