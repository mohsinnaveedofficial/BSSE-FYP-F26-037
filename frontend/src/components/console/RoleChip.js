import { user } from "./nav";

export default function RoleChip() {
  return (
    <span className="role-chip" data-role={user.role}>
      <i className="ri-user-line text-[10px]" aria-hidden="true" />
      {user.roleLabel}
    </span>
  );
}