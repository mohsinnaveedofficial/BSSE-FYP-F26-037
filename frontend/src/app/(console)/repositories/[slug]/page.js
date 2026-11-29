import { Suspense } from "react";
import { notFound } from "next/navigation";
import RepositoryDetailView from "@/components/console/RepositoryDetailView";
import {
  getRepositoryDetail,
  repositorySlugs,
} from "@/components/console/repoDetailData";

export function generateStaticParams() {
  return repositorySlugs.map((slug) => ({ slug }));
}

async function RepositoryDetailContent({ params }) {
  const { slug } = await params;
  const repo = getRepositoryDetail(slug);
  if (!repo) notFound();
  return <RepositoryDetailView repo={repo} />;
}

export default function RepositoryDetailPage({ params }) {
  return (
    <Suspense fallback={<div className="px-4 py-8 text-[13px] text-[#5d6660]">Loading repository…</div>}>
      <RepositoryDetailContent params={params} />
    </Suspense>
  );
}