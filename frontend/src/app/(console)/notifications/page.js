import NotificationsView from "../../../components/console/NotificationsView";

export const metadata = {
  title: { absolute: "Notifications · OpsIntel · OpsIntel" },
  description: "Incidents, approvals, releases and connection problems in one feed.",
};

// Sidebar + topbar come from the shared (console)/layout.js (ConsoleShell) — this page renders only the main content.
export default function NotificationsPage() {
  return <NotificationsView />;
}