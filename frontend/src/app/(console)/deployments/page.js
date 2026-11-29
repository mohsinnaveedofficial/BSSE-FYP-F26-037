import DeploymentsView from "../../../components/console/DeploymentsView";

export const metadata = { title: "Delivery · OpsIntel console · OpsIntel" };

export default function DeploymentsPage() {
  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">delivery</span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">6 repositories · 4 pipelines</span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              What shipped, and what it touched.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Pipeline runs and deployments in one stream, with the commit, strategy and rollback target attached to every release.
            </p>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-2">
            <button type="button" className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white">
              <i className="ri-play-circle-line text-[13px]" />Trigger pipeline
            </button>
            <button type="button" className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]">
              <i className="ri-rocket-2-line text-[13px]" />New deployment
            </button>
          </div>
        </div>
      </div>

      <DeploymentsView />
    </>
  );
}