import Link from "next/link";
import Header from "../../components/landing/Header";
import Footer from "../../components/landing/Footer";
import Cta from "../../components/landing/Cta";
import Reveal from "../../components/landing/Reveal";
import { TimelineCard, RootCauseCard, FixCard } from "../../components/landing/Cards";

export const metadata = {
  title: "Platform — One operational model for your services · OpsIntel",
};

const sources = ["GitHub", "Actions", "Docker", "Prometheus", "Loki", "OpenTelemetry"];
const reasoning = [
  "correlate every signal on one clock",
  "test hypotheses against your own logs",
  "cite the commit that changed behaviour",
  "draft a reversible, reviewable change",
];
const outputs = ["Incident timeline", "Root cause", "Fix proposal", "Approval gate"];

const investigate = [
  ["Assemble", "Deploys, flag changes, metrics, logs, and traces land on a single timeline anchored to your service inventory."],
  ["Narrow", "The agent compares the anomaly window against recent changes and ranks candidates by what they can actually cause."],
  ["Verify", "Each hypothesis is tested against logs and spans. Unsupported candidates are discarded and shown as rejected."],
  ["Explain", "The surviving cause is written as a mechanism, tied to a commit and a code path, with the evidence that led there."],
];

const remediate = [
  ["ri-file-code-line", "Patch drafted", "The smallest change that addresses the mechanism — not the symptom. Diff, affected paths, and intent are included."],
  ["ri-flask-line", "Validated where possible", "Unit and integration checks run in your CI. When a staging target exists, failing traces are replayed against the build."],
  ["ri-user-star-line", "Reviewed by an owner", "A named reviewer from the owning team approves scope, rollback target, and the action itself before it executes."],
  ["ri-restart-line", "Recovery if it regresses", "If health checks degrade after the change, the declared known-good revision can be restored from the same record."],
];

const integrations = [
  ["GitHub", "Source of truth", "Repositories, commits, pull requests, ownership", "Proposed patch branches and pull requests"],
  ["GitHub Actions", "Delivery history", "Workflow runs, deploy events, build logs", "Approved re-runs and deployment rollbacks"],
  ["Docker", "Runtime inventory", "Images, tags, container state, container logs", null],
  ["Prometheus", "Metrics and SLOs", "Time series, alert rules, SLO burn", null],
  ["Loki", "Log context", "Log streams, labels, error clusters", null],
  ["OpenTelemetry", "Application telemetry", "Traces, spans, service graphs, latency", null],
];

const principles = [
  ["Evidence before conclusion", "Every finding cites the trace, log line, or diff it came from. Unsupported claims are marked as hypotheses."],
  ["Least privilege by default", "Connections start read-only. Write scope is granted per service, per environment, and can be revoked instantly."],
  ["Boring where it matters", "Deterministic checks, explicit diffs, and declared rollback targets. No silent automation against production."],
];

const arrow = (
  <div className="flex items-center justify-center border-y border-[var(--line)] py-2 md:border-y-0 md:px-3">
    <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line-strong)] bg-white text-[#0f5f4f]">
      <i className="ri-arrow-right-line rotate-90 text-[12px] md:rotate-0" />
    </span>
  </div>
);

function Head({ label, title, text, dark = false }) {
  return (
    <Reveal
      className={`grid gap-6 border-t pt-6 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16 ${dark ? "border-white/15" : "border-[var(--line)]"}`}
    >
      <div>
        <p className={`mono-label ${dark ? "text-[#96a29a]" : "text-[#8a918b]"}`}>{label}</p>
        <h2 className={`display mt-4 text-[clamp(2rem,3.6vw,2.9rem)] ${dark ? "text-[#f4f2ec]" : "text-[#0c1210]"}`}>{title}</h2>
      </div>
      <p className={`max-w-xl text-[15px] leading-[1.7] ${dark ? "text-[#b6c1ba]" : "text-[#4c544f]"}`}>{text}</p>
    </Reveal>
  );
}

export default function PlatformPage() {
  return (
    <>
      <Header />
      <main>
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-[var(--line)]">
          <div className="paper-grid absolute inset-0 opacity-55" aria-hidden="true" />
          <div
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_20%_0%,rgba(251,249,244,0.95),rgba(244,242,236,0.5))]"
            aria-hidden="true"
          />
          <div className="relative mx-auto w-full px-6 pt-8 lg:px-10 lg:pt-10">
            <div className="flex items-center justify-between border-b border-[var(--line)] pb-4">
              <nav className="mono-label flex items-center gap-2 text-[#8a918b]" aria-label="Breadcrumb">
                <Link href="/" className="cursor-pointer transition-colors hover:text-[#0c1210]">home</Link>
                <span>/</span>
                <span className="text-[#0c1210]">platform</span>
              </nav>
              <span className="mono-label hidden text-[#8a918b] sm:block">reference · v1</span>
            </div>

            <div className="pt-12 lg:pt-16">
              <div className="hero-fade flex items-center gap-3 text-[#0f5f4f]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#0f5f4f]" />
                <span className="mono-label">the platform</span>
              </div>
              <h1
                className="display hero-fade te mt-6 max-w-[54rem] text-[clamp(2.5rem,5.8vw,4.7rem)] leading-[0.98] tracking-[-0.025em] text-[#0c1210]"
                style={{ animationDelay: "100ms" }}
              >
                One operational model for everything your service <span className="italic text-[#0f5f4f]">depends on.</span>
              </h1>

              <div
                className="hero-fade mt-8 flex flex-col gap-8 border-t border-[var(--line)] pt-7 lg:flex-row lg:items-end lg:justify-between lg:gap-16"
                style={{ animationDelay: "220ms" }}
              >
                <p className="max-w-[36rem] text-[16px] leading-[1.7] text-[#4c544f]">
                  OpsIntel sits above your delivery and observability tools. It reads the evidence they already hold, assembles the incident, and produces work your team can review — instead of another feed to watch.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Link
                    href="/auth/signup"
                    className="group inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-full bg-[#0c1210] px-6 py-3.5 text-[14px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]"
                  >
                    Start free
                    <i className="ri-arrow-right-line text-[15px] transition-transform group-hover:translate-x-0.5" />
                  </Link>
                  <Link
                    href="#how-it-works"
                    className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-full border border-[var(--line-strong)] px-6 py-3.5 text-[14px] font-medium text-[#0c1210] transition-colors hover:border-[#0c1210] hover:bg-white"
                  >
                    Read the loop
                  </Link>
                </div>
              </div>

              <Reveal delay={80} className="mt-12 pb-14 lg:mt-14 lg:pb-20">
                <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[#fbf9f4]">
                  <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3">
                    <span className="mono-label text-[#8a918b]">context flow</span>
                    <span className="mono text-[9.5px] uppercase tracking-[0.14em] text-[#0f5f4f]">read → reason → propose</span>
                  </div>
                  <div className="grid md:grid-cols-[1.05fr_auto_1fr_auto_1.05fr] md:items-stretch">
                    <div className="p-5">
                      <p className="mono text-[9.5px] uppercase tracking-[0.16em] text-[#9aa19b]">01 / sources</p>
                      <div className="mt-3 grid grid-cols-2 gap-1.5">
                        {sources.map((s) => (
                          <span key={s} className="mono rounded border border-[var(--line)] bg-white px-2 py-1.5 text-[10.5px] text-[#3f4742]">{s}</span>
                        ))}
                      </div>
                      <p className="mt-3 text-[11.5px] leading-[1.6] text-[#8a918b]">Connections are read-first. Write scope is opt-in per service.</p>
                    </div>
                    {arrow}
                    <div className="bg-[#0e1613] p-5 text-[#e9e6dd]">
                      <div className="flex items-center justify-between">
                        <p className="mono text-[9.5px] uppercase tracking-[0.16em] text-[#7d8a82]">02 / reasoning</p>
                        <span className="mono text-[9px] uppercase tracking-[0.1em] text-[#63b39c]">opsintel</span>
                      </div>
                      <ul className="mt-3.5 space-y-2">
                        {reasoning.map((r) => (
                          <li key={r} className="flex items-start gap-2">
                            <i className="ri-checkbox-blank-circle-fill mt-[5px] text-[4px] text-[#4f6159]" />
                            <span className="mono text-[10px] leading-[1.65] text-[#a7b3ac]">{r}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    {arrow}
                    <div className="p-5">
                      <p className="mono text-[9.5px] uppercase tracking-[0.16em] text-[#9aa19b]">03 / outputs</p>
                      <div className="mt-3 grid grid-cols-2 gap-1.5">
                        {outputs.map((o) => (
                          <span key={o} className="rounded border border-[var(--line)] bg-white px-2 py-1.5 text-[11px] leading-tight text-[#3f4742]">{o}</span>
                        ))}
                      </div>
                      <p className="mt-3 text-[11.5px] leading-[1.6] text-[#8a918b]">Each output keeps its evidence, its diff, and its approver.</p>
                    </div>
                  </div>
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        {/* Investigation */}
        <section id="investigate" className="relative scroll-mt-24 overflow-hidden bg-[#0c1210] text-[#f4f2ec]">
          <div className="ink-grid absolute inset-0 opacity-50" aria-hidden="true" />
          <div className="relative mx-auto w-full px-6 py-16 lg:px-10 lg:py-24">
            <Head
              dark
              label="investigation"
              title="From alert noise to a supported cause."
              text="Investigation is a sequence, not a prompt. OpsIntel keeps the order of its reasoning, shows the candidates it ruled out, and never names a root cause without evidence from your own systems."
            />
            <Reveal delay={120} className="mt-12 grid gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-14">
              <ol className="stagger-item divide-y divide-white/10 border-y border-white/10">
                {investigate.map(([title, text], i) => (
                  <li key={title} className="flex gap-5 py-5">
                    <span className="mono mt-1 text-[10.5px] text-[#6f7c74]">{String(i + 1).padStart(2, "0")}</span>
                    <div>
                      <h3 className="text-[14.5px] font-medium text-[#f4f2ec]">{title}</h3>
                      <p className="mt-1.5 text-[13px] leading-[1.7] text-[#96a29a]">{text}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="stagger-item space-y-4">
                <TimelineCard />
                <RootCauseCard />
              </div>
            </Reveal>
          </div>
        </section>

        {/* Remediation */}
        <section id="remediate" className="scroll-mt-24 border-b border-[var(--line)] bg-[#f4f2ec]">
          <div className="mx-auto w-full px-6 py-16 lg:px-10 lg:py-24">
            <Head
              label="remediation"
              title="A fix is a proposal until a person says otherwise."
              text="OpsIntel automates the preparation of a change and the evidence around it. It stops at the review gate every time — because production safety is a decision, not a model output."
            />
            <Reveal delay={120} className="mt-12 grid gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:gap-14">
              <div className="stagger-item">
                <FixCard />
              </div>
              <ol className="stagger-item space-y-0 divide-y divide-[var(--line)] border-y border-[var(--line)]">
                {remediate.map(([icon, title, text]) => (
                  <li key={title} className="flex gap-4 py-4">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--line)] bg-[#fbf9f4] text-[#0f5f4f]">
                      <i className={`${icon} text-[14px]`} />
                    </span>
                    <div>
                      <h3 className="text-[14px] font-medium text-[#0c1210]">{title}</h3>
                      <p className="mt-1.5 text-[12.5px] leading-[1.7] text-[#5d6660]">{text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </Reveal>
          </div>
        </section>

        {/* Integrations */}
        <section id="integrations" className="scroll-mt-24 border-b border-[var(--line)] bg-[#fbf9f4]">
          <div className="mx-auto w-full px-6 py-16 lg:px-10 lg:py-24">
            <Head
              label="integrations"
              title="What OpsIntel reads, and what it may change."
              text="Connections are read-first. Write capabilities are opt-in per service and environment, and every write is gated by human approval with a declared rollback target."
            />
            <Reveal delay={120} className="mt-10 overflow-x-auto rounded-xl border border-[var(--line)] bg-white">
              <table className="w-full min-w-[760px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[var(--line)] bg-[#f4f2ec]">
                    {["System", "Role", "Read access", "Write scope"].map((h) => (
                      <th key={h} className="mono-label px-5 py-3 font-normal text-[#8a918b]">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {integrations.map(([name, role, read, write]) => (
                    <tr key={name} className="border-b border-[var(--line)] transition-colors duration-300 last:border-0 hover:bg-[#fbf9f4]">
                      <td className="px-5 py-4"><span className="text-[13.5px] font-medium text-[#0c1210]">{name}</span></td>
                      <td className="mono px-5 py-4 text-[11px] text-[#5d6660]">{role}</td>
                      <td className="px-5 py-4 text-[12.5px] leading-relaxed text-[#5d6660]">{read}</td>
                      <td className="px-5 py-4 text-[12.5px] leading-relaxed text-[#5d6660]">
                        {write ? <span className="text-[#0f5f4f]">{write}</span> : <span className="text-[#9aa19b]">None — read only</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Reveal>
            <p className="mono mt-4 text-[10.5px] uppercase tracking-[0.12em] text-[#9aa19b]">
              additional sources can be described per environment during onboarding
            </p>
          </div>
        </section>

        {/* Principles */}
        <section className="border-b border-[var(--line)] bg-[#f4f2ec]">
          <div className="mx-auto w-full px-6 py-16 lg:px-10 lg:py-20">
            <p className="mono-label text-[#8a918b]">operating principles</p>
            <Reveal delay={80} className="mt-8 grid gap-px overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--line)] md:grid-cols-3">
              {principles.map(([title, text], i) => (
                <div key={title} className="stagger-item group bg-[#fbf9f4] p-6 transition-colors duration-300 hover:bg-white">
                  <span className="mono text-[10px] text-[#b3b8b2]">{String(i + 1).padStart(2, "0")}</span>
                  <h3 className="mt-4 text-[15px] font-semibold text-[#0c1210]">{title}</h3>
                  <p className="mt-2 text-[13.5px] leading-[1.7] text-[#5d6660]">{text}</p>
                </div>
              ))}
            </Reveal>
          </div>
        </section>

        <Cta />
      </main>
      <Footer />
    </>
  );
}