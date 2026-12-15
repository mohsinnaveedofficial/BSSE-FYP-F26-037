import { PageHeader, Panel } from "@/components/admin/AdminUi";
import { EmptyState } from "@/components/console/QueryStates";

export const metadata = {
  title: "Plans & billing · OpsIntel platform",
};

export default function BillingPage() {
  return (
    <>
      <PageHeader
        eyebrow="platform administration · billing"
        title="Plans & billing."
        description="The backend has no plans, subscriptions or invoices yet, so this page has nothing to show."
      />
      <div className="px-4 py-6 sm:px-8">
        <Panel title="status">
          <EmptyState
            title="Billing is not built."
            description="Plans, seat limits and invoices need a data model and API before this page can show real numbers."
          />
        </Panel>
      </div>
    </>
  );
}
