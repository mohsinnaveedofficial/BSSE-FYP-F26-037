import { PageHeader, Panel } from "@/components/admin/AdminUi";
import { EmptyState } from "@/components/console/QueryStates";

export const metadata = {
  title: "Evaluation · OpsIntel platform",
};

export default function EvaluationPage() {
  return (
    <>
      <PageHeader
        eyebrow="platform administration · evaluation"
        title="Evaluation."
        description="Detection and recommendation quality scores. The backend does not store evaluation runs, so there are no scores to show."
      />
      <div className="px-4 py-6 sm:px-8">
        <Panel title="status">
          <EmptyState
            title="Evaluation is not built."
            description="Labelled incident sets and scoring runs are not stored on the platform yet. The bench scripts in the bench folder run outside the API."
          />
        </Panel>
      </div>
    </>
  );
}
