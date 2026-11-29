import IncidentsView from "../../../components/console/IncidentsView";

export const metadata = {
  title: { absolute: "Incidents · OpsIntel console · OpsIntel" },
  description: "Open incidents, investigations and remediation status.",
};

// Sidebar + topbar come from the shared (console)/layout.js (ConsoleShell) — this page renders only the main content.
export default function IncidentsPage() {
  return <IncidentsView />;
}