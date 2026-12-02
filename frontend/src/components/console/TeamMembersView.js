"use client";

import { useState } from "react";
import RoleChip from "./RoleChip";
import { initialsOf } from "./nav";
import {
  isAdminRole,
  useInviteMemberMutation,
  useMe,
  useRevokeInvitationMutation,
  useTeam,
} from "@/lib/api/hooks";
import { normalizeApiError } from "@/lib/api/client";

export default function TeamMembersView() {
  const { data: me } = useMe();
  const { data, isPending, isError, error } = useTeam();
  const invite = useInviteMemberMutation();
  const revoke = useRevokeInvitationMutation();
  const [email, setEmail] = useState("");
  const [formError, setFormError] = useState("");
  const canManage = isAdminRole(me?.role);

  async function submit(e) {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setFormError("Enter a valid email address.");
      return;
    }
    try {
      await invite.mutateAsync(value);
      setEmail("");
    } catch (err) {
      setFormError(normalizeApiError(err).message);
    }
  }

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="px-4 py-5 lg:px-8 lg:py-6">
          <div className="flex items-center gap-2">
            <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
            <span className="mono-label text-[#8a918b]">settings · team</span>
          </div>
          <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
            {data?.team?.name ?? "Team"}
          </h1>
          <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
            {canManage
              ? "Invite people by email. They set their own password from the invitation link and join as team members."
              : "People in your team. Only admins can invite new members."}
          </p>
        </div>
      </div>

      <div className="space-y-5 px-4 py-5 lg:px-8 lg:py-6">
        {canManage && (
          <section className="console-panel max-w-[760px] p-4">
            <p className="mono-label mb-2 text-[#8a918b]">invite a teammate</p>
            <form onSubmit={submit} noValidate className="flex flex-col gap-2 sm:flex-row">
              <input
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setFormError("");
                }}
                placeholder="teammate@company.com"
                aria-label="Teammate email"
                className="field-input h-9 flex-1 rounded-[4px] px-3 text-[12.5px]"
              />
              <button
                type="submit"
                disabled={invite.isPending}
                className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-[4px] bg-[#0c1210] px-3.5 text-[12px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:opacity-60"
              >
                <i className="ri-mail-send-line text-[13px]" />
                {invite.isPending ? "Sending…" : "Send invite"}
              </button>
            </form>
            {formError && <p role="alert" className="mt-2 text-[11.5px] text-[#c1441d]">{formError}</p>}
          </section>
        )}

        <section className="console-panel max-w-[760px] overflow-hidden">
          <div className="border-b border-[var(--line)] px-4 py-3">
            <p className="mono-label text-[#8a918b]">members {data ? `· ${data.members.length}` : ""}</p>
          </div>
          {isPending && <p className="px-4 py-6 text-[12.5px] text-[#7a817b]">Loading team…</p>}
          {isError && <p className="px-4 py-6 text-[12.5px] text-[#c1441d]">{normalizeApiError(error).message}</p>}
          <ul className="divide-y divide-[var(--line)]">
            {data?.members.map((member) => (
              <li key={member.id} className="flex items-center gap-3 px-4 py-3">
                <span className="mono flex h-8 w-8 flex-none items-center justify-center rounded-full bg-[#0c1210] text-[10px] text-[#f4f2ec]">
                  {initialsOf(member.name || member.email)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-[#0c1210]">
                    {member.name}
                    {member.id === me?.id && <span className="ml-1.5 text-[11px] font-normal text-[#8a918b]">(you)</span>}
                    {member.id === data.team.ownerId && <span className="ml-1.5 text-[11px] font-normal text-[#8a918b]">· owner</span>}
                  </span>
                  <span className="mono block truncate text-[10.5px] text-[#8a918b]">{member.email}</span>
                </span>
                <RoleChip role={member.role} />
              </li>
            ))}
          </ul>
        </section>

        {canManage && data?.invitations.length > 0 && (
          <section className="console-panel max-w-[760px] overflow-hidden">
            <div className="border-b border-[var(--line)] px-4 py-3">
              <p className="mono-label text-[#8a918b]">pending invitations · {data.invitations.length}</p>
            </div>
            <ul className="divide-y divide-[var(--line)]">
              {data.invitations.map((inv) => (
                <li key={inv.id} className="flex items-center gap-3 px-4 py-3">
                  <i className="ri-mail-line text-[16px] text-[#8a918b]" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] text-[#0c1210]">{inv.email}</span>
                    <span className="mono block text-[10px] text-[#8a918b]">
                      expires {new Date(inv.expiresAt).toLocaleDateString()}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => invite.mutate(inv.email)}
                    disabled={invite.isPending}
                    className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-2.5 py-1 text-[11.5px] text-[#0c1210] hover:bg-white disabled:opacity-60"
                  >
                    Resend
                  </button>
                  <button
                    type="button"
                    onClick={() => revoke.mutate(inv.id)}
                    disabled={revoke.isPending}
                    className="cursor-pointer rounded-[4px] px-2.5 py-1 text-[11.5px] text-[#c1441d] hover:bg-[#fbece5] disabled:opacity-60"
                  >
                    Revoke
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
