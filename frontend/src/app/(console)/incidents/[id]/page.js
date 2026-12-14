import { Suspense } from "react";
import IncidentDetailView from "@/components/console/IncidentDetailView";

export async function generateMetadata({ params }) {
  const { id } = await params;
  return { title: `Incident ${id} · OpsIntel console · OpsIntel` };
}

async function IncidentDetailContent({ params }) {
  const { id } = await params;
  return <IncidentDetailView incidentId={id} />;
}

export default function IncidentDetailPage({ params }) {
  return (
    <Suspense fallback={<div className="px-4 py-8 text-[13px] text-[#5d6660]">Loading incident…</div>}>
      <IncidentDetailContent params={params} />
    </Suspense>
  );
}
