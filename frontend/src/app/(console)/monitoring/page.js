import MonitoringView from "../../../components/console/MonitoringView";

export const metadata = {
  title: { absolute: "Monitoring · OpsIntel console · OpsIntel" },
  description: "Metrics, SLO burn and logs across connected services.",
};

// Sidebar + topbar come from the shared (console)/layout.js (ConsoleShell) — this page renders only the main content.
export default function MonitoringPage() {
  return <MonitoringView />;
}