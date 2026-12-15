"use client";

import { useState } from "react";
import { useAssignProjectOwnerMutation, useMe, useUsers } from "@/lib/api/hooks";
import { EMPTY_VALUE } from "@/lib/format";

/**
 * Lets a platform owner link a repository to any account. The account's workspace
 * then sees the repository. Team admins and members do not see this panel.
 */
export default function OwnerAccountPanel({ project }) {
  const { data: me } = useMe();
  const users = useUsers({ enabled: me?.role === "super_admin" });
  const assign = useAssignProjectOwnerMutation();
  const [ownerId, setOwnerId] = useState("");

  if (me?.role !== "super_admin" || !project) return null;

  const accounts = (users.data ?? []).filter((account) => account.role !== "super_admin");
  const current = (users.data ?? []).find((account) => account.id === project.ownerId);
  const selected = ownerId || project.ownerId;

  async function save() {
    if (!selected || selected === project.ownerId) return;
    try {
      await assign.mutateAsync({ projectId: project.id, ownerId: selected });
    } catch {
      // The mutation shows the error as a toast.
    }
  }

  return (
    <section className="console-panel mt-4 overflow-hidden">
      <div className="border-b border-[var(--line)] px-4 py-3">
        <p className="mono-label text-[#8a918b]">owner account</p>
      </div>
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-[12.5px] font-medium text-[#0c1210]">
            Linked to {current ? current.name || current.email : EMPTY_VALUE}
          </p>
          <p className="mt-0.5 text-[11.5px] text-[#5d6660]">
            The account&apos;s workspace sees this repository. Pick another account to move it.
          </p>
        </div>
        <div className="flex gap-2">
          <select
            aria-label="Owner account"
            value={selected}
            onChange={(event) => setOwnerId(event.target.value)}
            disabled={users.isPending}
            className="field-input h-9 min-w-[220px] rounded-[4px] px-2 text-[12px]"
          >
            {!current && <option value={project.ownerId}>Current owner</option>}
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name || account.email} · {account.email}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={save}
            disabled={assign.isPending || selected === project.ownerId}
            className="h-9 cursor-pointer rounded-[4px] bg-[#0c1210] px-3.5 text-[12px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f] disabled:opacity-50"
          >
            {assign.isPending ? "Saving…" : "Link account"}
          </button>
        </div>
      </div>
    </section>
  );
}
