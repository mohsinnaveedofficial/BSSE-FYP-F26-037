import SystemStatusView from "../../../components/admin/SystemStatusView";

export const metadata = {
  title: "System status · OpsIntel",
};

export default function MonitoringPage() {
  return (
    <main className="console-in min-w-0 flex-1">
      <SystemStatusView />
    </main>
  );
}
