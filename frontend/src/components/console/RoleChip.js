import { ROLE_LABELS } from "@/lib/api/hooks";

export default function RoleChip({ role }) {
  if (!role) return null;
  return (
    <span className="role-chip" data-role={role}>
      <i className={`${role === "member" ? "ri-user-line" : "ri-shield-user-line"} text-[10px]`} aria-hidden="true" />
      {ROLE_LABELS[role] ?? role}
    </span>
  );
}
