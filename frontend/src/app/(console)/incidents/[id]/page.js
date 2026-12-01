import { Suspense } from "react";
import { notFound } from "next/navigation";
import IncidentDetailView from "@/components/console/IncidentDetailView";
import {
  INCIDENT_DETAILS,
  incidentIds,
} from "@/components/console/incidentDetailsData";

export function generateStaticParams() {
  return incidentIds.map((id) => ({ id }));
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  return { title: `${id} · OpsIntel console · OpsIntel` };
}

async function IncidentDetailContent({ params }) {
  const { id } = await params;
  const incident = INCIDENT_DETAILS[id];
  if (!incident) notFound();
  return <IncidentDetailView incident={incident} />;
}

export default function IncidentDetailPage({ params }) {
  return (
    <Suspense fallback={<div className="px-4 py-8 text-[13px] text-[#5d6660]">Loading incident…</div>}>
      <IncidentDetailContent params={params} />
    </Suspense>
  );
}
