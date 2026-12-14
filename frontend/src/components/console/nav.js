/** Pages still backed by sample data. They show a "Preview data" badge in the shell. */
export const PREVIEW_ROUTES = [
  "/monitoring",
  "/settings",
  "/admin",
  "/admin/audit",
  "/admin/billing",
  "/admin/evaluation",
  "/admin/integrations",
  "/admin/monitoring",
  "/admin/settings",
  "/admin/workspaces",
];

export function isPreviewRoute(pathname) {
  return PREVIEW_ROUTES.includes(pathname);
}
export function initialsOf(text) {
  return (
    (text || "")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("") || "?"
  );
}

export function slugOf(text) {
  return (text || "workspace")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const navGroups = [
  {
    label: "Workspace",
    items: [
      { label: "Overview", href: "/dashboard", icon: "ri-dashboard-3-line" },
      { label: "Repositories", href: "/repositories", icon: "ri-git-repository-line" },
      { label: "Delivery", href: "/deployments", icon: "ri-rocket-2-line" },
    ],
  },
  {
    label: "Operations",
    items: [
      { label: "Monitoring", href: "/monitoring", icon: "ri-pulse-line" },
      { label: "Incidents", href: "/incidents", icon: "ri-alert-line" },
      { label: "Notifications", href: "/notifications", icon: "ri-notification-3-line", tone: "good" },
    ],
  },
  {
    label: "Control",
    items: [
      { label: "Remediation", href: "/remediation", icon: "ri-git-pull-request-line" },
      { label: "Rollbacks", href: "/rollbacks", icon: "ri-arrow-go-back-line" },
      { label: "Inbox", href: "/inbox", icon: "ri-inbox-line" },
    ],
  },
  {
    label: "Settings",
    items: [
      { label: "Team", href: "/settings/members", icon: "ri-team-line" },
      { label: "Integrations", href: "/integrations", icon: "ri-plug-line" },
    ],
  },
];

export const allNavItems = navGroups.flatMap((g) => g.items);

export function isActive(pathname, href) {
  return pathname === href || pathname.startsWith(href + "/");
}

export function titleFor(pathname) {
  const hit = allNavItems.find((i) => isActive(pathname, i.href));
  if (hit) return hit.label;
  const seg = pathname.split("/").filter(Boolean).pop() || "Overview";
  return seg.charAt(0).toUpperCase() + seg.slice(1);
}