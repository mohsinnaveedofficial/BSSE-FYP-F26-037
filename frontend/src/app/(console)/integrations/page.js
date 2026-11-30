import Link from "next/link";

export const metadata = {
  title: "Integrations · OpsIntel console · OpsIntel",
  description: "Review GitHub access requirements for this workspace.",
};

const access = [
  ["Repository metadata", "Read", "Repository names, default branches, visibility and installation state."],
  ["Source contents", "Read", "Manifests and source needed to detect services and propose setup."],
  ["Workflow runs", "Read", "Pipeline status, run history and deployment context."],
  ["Proposed changes", "Approval required", "Changes are proposals; this demo does not write to GitHub."],
];

export default function IntegrationsPage() {
  return (
    <>
      <header className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="px-4 py-5 lg:px-8 lg:py-6">
          <p className="mono-label text-[#8a918b]">integrations · github</p>
          <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
            Access stays scoped.
          </h1>
          <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
            OpsIntel is designed to start with read-only repository access. Any change remains a
            proposal until a person reviews it.
          </p>
        </div>
      </header>

      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <section className="console-panel overflow-hidden">
          <div className="flex items-center justify-between gap-4 border-b border-[var(--line)] px-4 py-3">
            <div>
              <h2 className="mono-label text-[#8a918b]">GitHub access model</h2>
              <p className="mt-1 text-[12px] font-medium text-[#0c1210]">Demo connection · no live token configured</p>
            </div>
            <span className="mono rounded-[3px] border border-[#e6d4a9] bg-[#f7f0dc] px-2 py-1 text-[8.5px] uppercase tracking-[0.1em] text-[#86621a]">
              read-only preview
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table min-w-[560px]">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Access</th>
                  <th>Purpose</th>
                </tr>
              </thead>
              <tbody>
                {access.map(([scope, permission, purpose]) => (
                  <tr key={scope}>
                    <td className="text-[12px] font-medium text-[#0c1210]">{scope}</td>
                    <td className="mono text-[10px] uppercase tracking-[0.08em] text-[#0f5f4f]">{permission}</td>
                    <td className="text-[11.5px] leading-[1.5] text-[#5d6660]">{purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-[var(--line)] px-4 py-3 text-[11px] leading-[1.6] text-[#7b837d]">
            Live GitHub authorization and scope changes are not connected to this frontend yet.
            The repository picker uses sample data and stores selections in this browser only.
          </p>
        </section>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link
            href="/repositories"
            className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] font-medium text-[#f4f2ec] hover:bg-[#0f5f4f]"
          >
            <i className="ri-git-repository-line text-[13px]" />
            Browse repositories
          </Link>
          <Link
            href="/repositories"
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] hover:bg-white"
          >
            Back to repositories
          </Link>
        </div>
      </div>
    </>
  );
}
