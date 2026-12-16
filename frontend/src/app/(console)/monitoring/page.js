import MonitoringView from "../../../components/console/MonitoringView";

export const metadata = {
  title: { absolute: "Monitoring · OpsIntel console · OpsIntel" },
  description: "Request rate, server errors, latency and error logs for each repository, with deploys marked.",
};

export default function MonitoringPage() {
  return <MonitoringView />;
}
