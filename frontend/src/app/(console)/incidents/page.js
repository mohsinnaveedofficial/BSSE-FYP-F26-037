import IncidentsView from "../../../components/console/IncidentsView";

export const metadata = {
  title: { absolute: "Incidents · OpsIntel console · OpsIntel" },
  description: "Open incidents, investigations and remediation status.",
};

export default function IncidentsPage() {
  return <IncidentsView />;
}