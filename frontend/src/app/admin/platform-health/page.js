import SystemStatusView from "@/components/admin/SystemStatusView";

export const metadata = {
  title: "Platform health · OpsIntel",
};

export default function PlatformHealthPage() {
  return <SystemStatusView />;
}
