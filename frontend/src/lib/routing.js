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

/** Console path -> the platform admin page that shows the same section. Longest prefixes first. */
const CONSOLE_TO_ADMIN = [
  ["/settings/members", "/admin/users"],
  ["/dashboard", "/admin"],
  ["/repositories", "/admin/repositories"],
  ["/deployments", "/admin/deployments"],
  ["/monitoring", "/admin/monitoring"],
  ["/incidents", "/admin/incidents"],
  ["/notifications", "/admin/notifications"],
  ["/remediation", "/admin/remediation"],
  ["/rollbacks", "/admin/rollbacks"],
  ["/inbox", "/admin/inbox"],
  ["/integrations", "/admin/integrations"],
  ["/webhooks", "/admin/webhooks"],
  ["/settings", "/admin/settings"],
];

/**
 * Where a platform owner lands for a console path. Every platform owner page lives
 * under /admin, so the console path is replaced by its /admin equivalent.
 */
export function adminPathFor(pathname = "") {
  for (const [from, to] of CONSOLE_TO_ADMIN) {
    if (pathname === from) return to;
    if (pathname.startsWith(`${from}/`)) return `${to}${pathname.slice(from.length)}`;
  }
  return "/admin";
}

/** True when the console should send this account to the onboarding flow. */
export function needsWorkspaceOnboarding(me) {
  return Boolean(me?.needsOnboarding) && me?.role !== "super_admin";
}
