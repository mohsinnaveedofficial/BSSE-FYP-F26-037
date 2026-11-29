// Single source of truth for the console sidebar, command palette and breadcrumb.
export const workspace = {
  name: "Northwind Labs",
  slug: "northwind-labs",
  initials: "NL",
  count: "2 workspaces",
};

export const user = {
  name: "Jonas Moreau",
  initials: "JM",
  role: "member",
  roleLabel: "Member",
  scope: "Assigned projects",
};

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
      { label: "Incidents", href: "/incidents", icon: "ri-alert-line", badge: "2", tone: "warn" },
      { label: "Notifications", href: "/notifications", icon: "ri-notification-3-line", badge: "4", tone: "good" },
    ],
  },
  {
    label: "Control",
    items: [
      { label: "Remediation", href: "/remediation", icon: "ri-git-pull-request-line", badge: "1", tone: "good" },
      { label: "Rollbacks", href: "/rollbacks", icon: "ri-arrow-go-back-line" },
      { label: "Inbox", href: "/inbox", icon: "ri-inbox-line", badge: "3", tone: "good" },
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