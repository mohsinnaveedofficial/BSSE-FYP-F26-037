/**
 * Where a signed-in account goes, and which screens it must finish first.
 *
 * A super admin runs the platform, so it lands in /admin. Team onboarding is for
 * workspace owners and is never forced on a super admin.
 */

export function homeForRole(role) {
  return role === "super_admin" ? "/admin" : "/dashboard";
}

/** Only same-app relative paths. Returns null when there is no usable path. */
export function safeNextPath(value) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return null;
  }
  return value;
}

/** True when the console should send this account to the onboarding flow. */
export function needsWorkspaceOnboarding(me) {
  return Boolean(me?.needsOnboarding) && me?.role !== "super_admin";
}
