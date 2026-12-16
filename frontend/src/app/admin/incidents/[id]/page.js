import { Suspense } from "react";
import IncidentDetailView from "@/components/console/IncidentDetailView";

async function IncidentDetailContent({ params }) {
  const { id } = await params;
  return <IncidentDetailView incidentId={id} />;
}

export default function AdminIncidentDetailPage({ params }) {
  return (
    <Suspense fallback={<div className="px-4 py-8 text-[13px] text-[#5d6660]">Loading incident…</div>}>
      <IncidentDetailContent params={params} />
    </Suspense>
  );
}
