import MonitoringView from "../../../components/console/MonitoringView";

export const metadata = {
  title: { absolute: "Monitoring · OpsIntel console · OpsIntel" },
  description: "Metrics, SLO burn and logs across connected services.",
};

export default function MonitoringPage() {
  return <MonitoringView />;
}