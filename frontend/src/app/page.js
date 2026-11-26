import Header from "../components/landing/Header";
import Hero from "../components/landing/Hero";
import IncidentRibbon from "../components/landing/IncidentRibbon";
import Marquee from "../components/landing/Marquee";
import Reveal from "../components/landing/Reveal";
import SectionHead from "../components/landing/SectionHead";
import IncidentTabs from "../components/landing/IncidentTabs";
import Faq from "../components/landing/Faq";
import Footer from "../components/landing/Footer";
import Cta from "../components/landing/Cta";

export const metadata = {
  title: "OpsIntel — Ship with confidence. Recover with control.",
};

const gap = [
  ["ri-notification-3-line", "Alerts without a narrative", "Dashboards tell you a threshold moved. They rarely tell you which change moved it, or what to do next. Engineers reconstruct the story by hand while the incident clock runs."],
  ["ri-route-line", "Context lives in six places", "The deploy is in Actions, the log spike is in Loki, the metric is in Prometheus, the cause is in a commit, and the decision is buried in a pull request thread."],
  ["ri-shield-keyhole-line", "Fixing is riskier than finding", "Automation gets you to a suspect change, then stops. Applying a patch to production without review, guardrails, and a rollback path is not a trade most teams will make."],
];

const loop = [
  ["ri-radar-line", "Detect", "OpsIntel ingests telemetry and delivery events, correlates them against service ownership, and opens one incident record instead of a page storm.", "prometheus · loki · otel"],
  ["ri-search-eye-line", "Investigate", "The agent walks the timeline, reads logs and traces, and narrows causation across deploys, feature flags, and commits — citing what it used.", "logs · traces · deploys"],
  ["ri-git-pull-request-line", "Propose", "A targeted patch is drafted with the reasoning, the affected path, and the tests that validate it. Nothing merges without review.", "diff · tests · evidence"],
  ["ri-arrow-go-back-line", "Recover", "Apply the approved change, roll back to a known good revision, or hold. Every action is scoped, logged, and reversible.", "approval · rollback · audit"],
];

const caps = [
  ["ri-node-tree", "Setup automation", "Generate service manifests, pipeline definitions, and environment wiring from what your repository already declares."],
  ["ri-flow-chart", "Pipeline visibility", "See what shipped, what stalled, and which deployment overlaps an incident window — across branches and environments."],
  ["ri-pulse-line", "Health and telemetry", "Metrics, logs, and traces resolve to services you own, with SLO context instead of raw graphs."],
  ["ri-robot-2-line", "AI investigation", "An agent works the evidence in order, keeps a hypothesis log, and refuses to name a cause it cannot support."],
  ["ri-git-commit-line", "Code-level linkage", "Incidents connect to the commit, pull request, and author that introduced the relevant change."],
  ["ri-shield-check-line", "Controlled recovery", "Scoped fixes, staging validation where supported, approval gates, and a rollback path for every change."],
];

const positioning = [
  ["An operations layer", "Another dashboard", "Dashboards visualize. OpsIntel builds a hypothesis, links it to a change, and prepares a reviewed fix."],
  ["Connected to your stack", "A hosting provider", "Your code stays in your repository and your workloads stay in your infrastructure. OpsIntel reads context and proposes changes."],
  ["Auditable automation", "A chat wrapper", "Answers are grounded in traces, logs, and diffs with citations — and nothing writes to production without a human."],
];

const safety = [
  ["ri-key-2-line", "Scoped access", "Connect repositories and clusters with read-first credentials. Write scope is granted per service, per environment, and revoked independently."],
  ["ri-user-follow-line", "Approval gates", "Every write waits for a named reviewer from the owning team. Approvals carry a reason, an expiry, and a link back to the incident."],
  ["ri-arrow-go-back-line", "Reversible by design", "Each proposal declares its rollback target before it is offered. If a change fails validation, the previous revision is restored."],
  ["ri-file-list-3-line", "Complete audit trail", "Prompts, evidence, diffs, approvals, and outcomes are recorded together, so a review after the fact reads like a transcript."],
];

const request = [
  ["requested by", "OpsIntel agent"],
  ["scope", "deploy:checkout-api"],
  ["rollback target", "2.13.4"],
  ["approval expires", "30 minutes"],
];

export default function Home() {
  return (
    <>
      <Header />
      <main>
        <Hero>
          <IncidentRibbon />
          <Marquee />
        </Hero>

        {/* The operational gap */}
        <section className="border-b border-[var(--line)] bg-[#f4f2ec]">
          <div className="mx-auto w-full px-6 py-16 lg:px-10 lg:py-24">
            <div className="grid gap-12 lg:grid-cols-[0.95fr_1.05fr] lg:gap-20">
              <Reveal>
                <p className="mono-label flex items-center gap-3 text-[#8a918b]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#c1441d]" />
                  the operational gap
                </p>
                <h2 className="display mt-5 text-[clamp(2.1rem,4vw,3.2rem)] text-[#0c1210] te">
                  Most teams don&apos;t lack dashboards.
                  <br />
                  They lack a path from signal to fix.
                </h2>
                <p className="mt-6 max-w-md text-[15.5px] leading-[1.7] text-[#4c544f]">
                  Observability tells you something is wrong. Engineering judgment tells you why. OpsIntel closes that distance and keeps a person in control of the outcome.
                </p>
                <div className="mt-8 flex items-start gap-3 rounded-lg border border-[var(--line)] bg-[#fbf9f4] p-4">
                  <i className="ri-double-quotes-l mt-0.5 text-[20px] text-[#0f5f4f]" />
                  <p className="text-[13.5px] leading-relaxed text-[#3f4742]">
                    The goal is not to remove engineers from operations. It is to stop making them assemble the incident by hand.
                  </p>
                </div>
              </Reveal>

              <Reveal delay={140} className="divide-y divide-[var(--line)] border-y border-[var(--line)]">
                {gap.map(([icon, title, text], i) => (
                  <div key={title} className="stagger-item group flex gap-5 py-7">
                    <span className="mono mt-1 w-6 shrink-0 text-[11px] text-[#9aa19b]">{String(i + 1).padStart(2, "0")}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--line)] bg-[#fbf9f4] text-[#0f5f4f] transition-all duration-300 group-hover:border-[#0f5f4f]/40 group-hover:bg-[#dfeae4]">
                          <i className={`${icon} text-[13px]`} />
                        </span>
                        <h3 className="text-[15.5px] font-semibold text-[#0c1210]">{title}</h3>
                      </div>
                      <p className="mt-2.5 text-[14px] leading-[1.7] text-[#5d6660]">{text}</p>
                    </div>
                  </div>
                ))}
              </Reveal>
            </div>
          </div>
        </section>

        {/* 01 How it works */}
        <section id="how-it-works" className="scroll-mt-24 border-b border-[var(--line)] bg-[#fbf9f4]">
          <div className="mx-auto w-full px-6 py-16 lg:px-10 lg:py-24">
            <SectionHead
              n="01"
              label="the operating loop"
              title="One loop from detection to a reviewed fix."
              text="OpsIntel is built around the work teams actually do during an incident: gather evidence, form a hypothesis, change something, and prove it worked. Each stage keeps its reasoning visible and its writes permissioned."
            />
            <Reveal
              delay={100}
              className="mt-12 grid gap-px overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--line)] sm:grid-cols-2 lg:grid-cols-4"
            >
              {loop.map(([icon, title, text, tags], i) => (
                <div key={title} className="stagger-item group relative bg-[#fbf9f4] p-6 transition-colors duration-300 hover:bg-white">
                  <div className="flex items-center justify-between">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--line)] bg-[#f4f2ec] text-[#0f5f4f] transition-all duration-300 group-hover:-translate-y-0.5 group-hover:border-[#0f5f4f]/35 group-hover:bg-[#dfeae4]">
                      <i className={`${icon} text-[16px]`} />
                    </span>
                    <span className="mono text-[11px] text-[#b3b8b2]">{String(i + 1).padStart(2, "0")}</span>
                  </div>
                  <h3 className="mt-6 text-[17px] font-semibold tracking-[-0.01em] text-[#0c1210]">{title}</h3>
                  <p className="mt-2.5 text-[13.5px] leading-[1.7] text-[#5d6660]">{text}</p>
                  <p className="mono mt-5 border-t border-[var(--line)] pt-3 text-[10px] uppercase tracking-[0.12em] text-[#9aa19b]">{tags}</p>
                  <span className="absolute inset-x-0 bottom-0 h-px origin-left scale-x-0 bg-[#0f5f4f] transition-transform duration-500 group-hover:scale-x-100" />
                </div>
              ))}
            </Reveal>
          </div>
        </section>

        {/* 02 Inside the incident */}
        <section className="relative overflow-hidden bg-[#0c1210] text-[#f4f2ec]">
          <div className="ink-grid absolute inset-0 opacity-60" aria-hidden="true" />
          <div className="relative mx-auto w-full px-6 py-16 lg:px-10 lg:py-24">
            <SectionHead
              dark
              n="02"
              label="inside the incident"
              title="The reasoning is visible. So is the diff."
              text="OpsIntel does not hand you a conclusion and ask for trust. Every investigation carries its evidence, every proposal carries its diff, and every action carries its approval trail."
            />
            <Reveal delay={80} className="mt-12 grid gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-14">
              <IncidentTabs />
            </Reveal>
          </div>
        </section>

        {/* 03 Capabilities */}
        <section className="border-b border-[var(--line)] bg-[#f4f2ec]">
          <div className="mx-auto w-full px-6 py-16 lg:px-10 lg:py-24">
            <SectionHead
              n="03"
              label="capabilities"
              title="Built for the whole lifecycle, not just the alert."
              text="OpsIntel sits between the tools you already run and the decisions your team has to make. It does not replace your repository, your registry, or your monitoring — it makes them answerable together."
            />
            <Reveal delay={100} className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {caps.map(([icon, title, text], i) => (
                <article
                  key={title}
                  className="stagger-item lift group relative overflow-hidden rounded-xl border border-[var(--line)] bg-[#fbf9f4] p-6 hover:border-[var(--line-strong)] hover:bg-white"
                >
                  <div className="flex items-start justify-between">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--line)] bg-[#f4f2ec] text-[#0f5f4f] transition-all duration-300 group-hover:-translate-y-0.5 group-hover:bg-[#dfeae4]">
                      <i className={`${icon} text-[16px]`} />
                    </span>
                    <span className="mono text-[10px] text-[#c1c5bf]">{String(i + 1).padStart(2, "0")}</span>
                  </div>
                  <h3 className="mt-5 text-[15.5px] font-semibold tracking-[-0.01em] text-[#0c1210]">{title}</h3>
                  <p className="mt-2 text-[13.5px] leading-[1.7] text-[#5d6660]">{text}</p>
                  <span className="absolute inset-x-6 bottom-0 h-px origin-left scale-x-0 bg-[#0f5f4f] transition-transform duration-500 group-hover:scale-x-100" />
                </article>
              ))}
            </Reveal>
          </div>
        </section>

        {/* 04 Positioning */}
        <section className="border-b border-[var(--line)] bg-[#fbf9f4]">
          <div className="mx-auto w-full px-6 py-16 lg:px-10 lg:py-24">
            <SectionHead
              n="04"
              label="positioning"
              title="What OpsIntel is — and what it deliberately isn't."
              text="Reliability tooling earns trust by having clear boundaries. OpsIntel is opinionated about where it stops."
            />
            <Reveal delay={100} className="mt-12 overflow-hidden rounded-xl border border-[var(--line)] bg-white">
              {positioning.map(([is, isnt, text], i) => (
                <div
                  key={is}
                  className={`stagger-item group grid gap-4 px-6 py-7 transition-colors duration-300 hover:bg-[#fbf9f4] sm:grid-cols-[1fr_1fr_1.4fr] sm:items-center sm:gap-8 ${
                    i > 0 ? "border-t border-[var(--line)]" : ""
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <i className="ri-check-line text-[15px] text-[#0f5f4f]" />
                    <span className="text-[14.5px] font-medium text-[#0c1210]">{is}</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <i className="ri-close-line text-[15px] text-[#b0b6af]" />
                    <span className="text-[14.5px] text-[#8a918b] line-through decoration-[#c4bfb2]">{isnt}</span>
                  </div>
                  <p className="text-[13.5px] leading-[1.7] text-[#5d6660]">{text}</p>
                </div>
              ))}
            </Reveal>
          </div>
        </section>

        {/* 05 Safety */}
        <section id="safety" className="scroll-mt-24 border-b border-[var(--line)] bg-[#f4f2ec]">
          <div className="mx-auto w-full px-6 py-16 lg:px-10 lg:py-24">
            <SectionHead
              n="05"
              label="safety model"
              title="Automation that asks before it acts."
              text="An AI system with production credentials is a serious thing. OpsIntel is designed so the agent can investigate freely and change nothing on its own."
            />
            <Reveal delay={100} className="mt-12 grid gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
              <ul className="stagger-item grid gap-px overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--line)] sm:grid-cols-2">
                {safety.map(([icon, title, text]) => (
                  <li key={title} className="group bg-[#fbf9f4] p-5 transition-colors duration-300 hover:bg-white">
                    <span className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--line)] bg-[#f4f2ec] text-[#0f5f4f] transition-all duration-300 group-hover:-translate-y-0.5 group-hover:bg-[#dfeae4]">
                      <i className={`${icon} text-[14px]`} />
                    </span>
                    <h3 className="mt-4 text-[14.5px] font-semibold text-[#0c1210]">{title}</h3>
                    <p className="mt-2 text-[13px] leading-[1.7] text-[#5d6660]">{text}</p>
                  </li>
                ))}
              </ul>

              <div className="stagger-item relative">
                <div className="lift rounded-xl border border-[var(--line-strong)] bg-white p-5 shadow-[0_18px_50px_-30px_rgba(12,18,16,0.35)]">
                  <div className="flex items-center justify-between">
                    <span className="mono-label text-[#8a918b]">write request</span>
                    <span className="mono rounded-[3px] border border-[#e0d6b6] bg-[#f6f0dc] px-1.5 py-0.5 text-[9.5px] uppercase tracking-[0.1em] text-[#7d6320]">
                      pending review
                    </span>
                  </div>
                  <p className="mt-3 text-[14px] font-medium text-[#0c1210]">Apply patch to checkout-api · production</p>
                  <dl className="mt-4 space-y-2.5">
                    {request.map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between border-b border-[var(--line)] pb-2 last:border-0">
                        <dt className="mono text-[10.5px] uppercase tracking-[0.1em] text-[#8a918b]">{k}</dt>
                        <dd className="mono text-[11px] text-[#0c1210]">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-4 flex gap-2">
                    <button type="button" className="flex-1 cursor-pointer whitespace-nowrap rounded-md border border-[var(--line-strong)] px-3 py-2 text-[12px] font-medium text-[#0c1210] transition-colors hover:bg-[#f4f2ec]">
                      Hold
                    </button>
                    <button type="button" className="flex-1 cursor-pointer whitespace-nowrap rounded-md bg-[#0c1210] px-3 py-2 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]">
                      Review diff
                    </button>
                  </div>
                  <p className="mono mt-3 text-[10px] leading-relaxed text-[#9aa19b]">agent cannot approve its own request</p>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* 06 FAQ */}
        <section id="faq" className="scroll-mt-24 border-b border-[var(--line)] bg-[#fbf9f4]">
          <div className="mx-auto w-full px-6 py-16 lg:px-10 lg:py-24">
            <SectionHead
              n="06"
              label="questions"
              title="The details teams ask about first."
              text="If something here is still unclear, the platform page goes deeper on the investigation and remediation flow."
            />
            <Reveal delay={100} className="mt-10 border-t border-[var(--line)]">
              <Faq />
            </Reveal>
          </div>
        </section>

        <Cta />
      </main>
      <Footer />
    </>
  );
}