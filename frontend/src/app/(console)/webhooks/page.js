import WebhooksView from "../../../components/console/WebhooksView";

export const metadata = {
  title: { absolute: "Webhooks · OpsIntel console · OpsIntel" },
  description: "Review webhook delivery health and retry status.",
};

export default function WebhooksPage() {
  return <WebhooksView />;
}
