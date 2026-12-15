import { Suspense } from "react";
import RepositoryDetailView from "@/components/console/RepositoryDetailView";

export const metadata = {
  title: "Repository · OpsIntel platform",
};

// The segment is the connected project's UUID (see RepositoryTable links).
async function RepositoryDetailContent({ params }) {
  const { slug } = await params;
  return <RepositoryDetailView projectId={slug} />;
}

export default function AdminRepositoryDetailPage({ params }) {
  return (
    <Suspense fallback={<div className="px-4 py-8 text-[13px] text-[#5d6660]">Loading repository…</div>}>
      <RepositoryDetailContent params={params} />
    </Suspense>
  );
}
