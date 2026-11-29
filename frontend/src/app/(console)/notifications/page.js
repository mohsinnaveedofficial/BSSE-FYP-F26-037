import NotificationsView from "../../../components/console/NotificationsView";

export const metadata = {
  title: { absolute: "Notifications · OpsIntel · OpsIntel" },
  description: "Incidents, approvals, releases and connection problems in one feed.",
};

export default function NotificationsPage() {
  return <NotificationsView />;
}