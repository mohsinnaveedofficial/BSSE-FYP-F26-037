"use client";

import { EMPTY_VALUE, formatDuration } from "@/lib/format";
import {
  FIX_ATTEMPT_STEPS,
  FIX_ATTEMPT_TONE,
  fixAttemptStatusLabel,
  furthestFixStep,
  isFixAttemptRunning,
} from "@/lib/remediation";

/** Diffs longer than this many lines start collapsed. */
const COLLAPSE_DIFF_AFTER_LINES = 40;

const TERMINAL_FAILURE_STATUSES = ["TESTS_FAILED", "FAILED", "ABANDONED", "EXPIRED"];

const TONE_TEXT = {
  good: "text-[#0f5f4f]",
  bad: "text-[#b23d19]",
  warn: "text-[#8a5a00]",
  muted: "text-[#6d756f]",
};

const REGRESSION_TEXT = {
  NOT_REQUIRED: "The draft did not add a regression test.",
  PASSED: "The regression test fails before the patch and passes after it.",
  NOT_FAILING_BEFORE: "The regression test already passed before the patch, so it does not show the bug.",
  NOT_PASSING_AFTER: "The regression test still fails after the patch.",
  NOT_RUN: "The regression test was not run.",
  UNSUPPORTED_FRAMEWORK: "The regression check does not support this test framework.",
};

export function FixStatusBadge({ status }) {
  const tone = TONE_TEXT[FIX_ATTEMPT_TONE[status]] ?? TONE_TEXT.muted;
  return (
    <span className={`mono text-[9.5px] uppercase tracking-[0.08em] ${tone}`}>
      {fixAttemptStatusLabel(status)}
    </span>
  );
}

/** Ordered steps from the stored records. The step after the furthest recorded one is the current step while the job runs. */
export function FixStepTracker({ attempt }) {
  const furthest = furthestFixStep(attempt);
  const running = isFixAttemptRunning(attempt);
  const failed = TERMINAL_FAILURE_STATUSES.includes(attempt.status);
  const currentIndex = running ? furthest + 1 : -1;

  return (
    <div>
      <ol className="space-y-1.5">
        {FIX_ATTEMPT_STEPS.map((step, index) => {
          const done = index <= furthest;
          const current = index === currentIndex;
          const icon = done
            ? "ri-checkbox-circle-fill text-[#0f5f4f]"
            : current
              ? "ri-loader-4-line animate-spin text-[#8a5a00]"
              : "ri-circle-line text-[#c4c8c2]";
          return (
            <li
              key={step.key}
              aria-current={current ? "step" : undefined}
              className={`flex items-center gap-2 text-[11.5px] ${done || current ? "text-[#28312b]" : "text-[#a8ada7]"}`}
            >
              <i className={`${icon} text-[14px]`} aria-hidden="true" />
              {step.label}
            </li>
          );
        })}
      </ol>
      {failed && (
        <div className="mt-3 rounded-[4px] border border-[#e9c7b8] bg-[#fbf1ec] px-3 py-2">
          <p className="flex items-center gap-2 text-[11.5px] font-medium text-[#b23d19]">
            <i className="ri-close-circle-fill text-[14px]" aria-hidden="true" />
            Stopped: {fixAttemptStatusLabel(attempt.status)}
          </p>
          {attempt.failureReason && (
            <p className="mt-1 text-[11px] leading-[1.5] text-[#7a3a25]">{attempt.failureReason}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Splits a unified diff into one section per file. A section starts at "diff --git" or at a "--- " line followed by "+++ ". */
export function splitDiffSections(patch) {
  const lines = patch.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();

  const sections = [];
  let current = null;
  let lastMinus = "";
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const startsFile =
      line.startsWith("diff --git ") || (line.startsWith("--- ") && lines[i + 1]?.startsWith("+++ "));
    if (startsFile || !current) {
      current = { title: null, lines: [] };
      sections.push(current);
    }
    if (line.startsWith("--- ")) lastMinus = line.slice(4).trim();
    if (current.title === null && line.startsWith("+++ ")) {
      const plus = line.slice(4).trim();
      const source = plus === "/dev/null" ? lastMinus : plus;
      current.title = source.replace(/^[ab]\//, "") || "(unnamed file)";
    }
    current.lines.push(line);
  }
  return sections;
}

function lineClass(line) {
  if (line.startsWith("+++") || line.startsWith("---")) return "font-medium text-[#5d6660]";
  if (line.startsWith("+")) return "bg-[#e6f2ee] text-[#0f5f4f]";
  if (line.startsWith("-")) return "bg-[#f6e3da] text-[#b23d19]";
  if (line.startsWith("@@")) return "text-[#2f5d8a]";
  return "text-[#28312b]";
}

function countChanges(lines) {
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.startsWith("+") && !line.startsWith("+++")) added += 1;
    if (line.startsWith("-") && !line.startsWith("---")) removed += 1;
  }
  return { added, removed };
}

/** Text-only diff. Every line is a text node, and files longer than the limit start collapsed. */
export function FixDiffViewer({ patch }) {
  if (!patch) {
    return <p className="text-[12px] text-[#5d6660]">No patch was produced for this attempt.</p>;
  }

  const sections = splitDiffSections(patch);
  return (
    <div className="space-y-3">
      {sections.map((section, index) => {
        const { added, removed } = countChanges(section.lines);
        const header = (
          <span className="flex flex-wrap items-center gap-2">
            <span className="mono break-all text-[10.5px] text-[#0c1210]">{section.title ?? EMPTY_VALUE}</span>
            <span className="mono text-[9px] text-[#0f5f4f]">+{added}</span>
            <span className="mono text-[9px] text-[#b23d19]">−{removed}</span>
          </span>
        );
        const body = (
          <pre className="mono max-h-[480px] overflow-auto rounded-[4px] border border-[var(--line)] bg-[#fbf9f4] py-2 text-[10.5px] leading-[1.5]">
            {section.lines.map((line, lineIndex) => (
              <span key={lineIndex} className={`block whitespace-pre px-2 ${lineClass(line)}`}>
                {line || " "}
              </span>
            ))}
          </pre>
        );

        if (section.lines.length > COLLAPSE_DIFF_AFTER_LINES) {
          return (
            <details key={index} className="rounded-[4px] border border-[var(--line)]">
              <summary className="cursor-pointer px-3 py-2 text-[11.5px] hover:bg-[#fbf9f4]">
                {header}
                <span className="mono ml-2 text-[9px] text-[#8a918b]">
                  {section.lines.length} lines, collapsed
                </span>
              </summary>
              <div className="p-2">{body}</div>
            </details>
          );
        }
        return (
          <div key={index} className="space-y-2">
            <div className="px-1">{header}</div>
            {body}
          </div>
        );
      })}
    </div>
  );
}

function RunRow({ label, run }) {
  if (!run) {
    return (
      <tr className="border-t border-[var(--line)]">
        <td className="py-2 pr-3 text-[#28312b]">{label}</td>
        <td colSpan={4} className="py-2 text-[#8a918b]">No run recorded.</td>
      </tr>
    );
  }
  const counted = run.reportedTests === true;
  return (
    <tr className="border-t border-[var(--line)]">
      <td className="py-2 pr-3 text-[#28312b]">
        {label}
        <span className="mono block text-[9px] text-[#a8ada7]">
          {run.timedOut ? "timed out" : `exit ${run.exitCode ?? EMPTY_VALUE}`}
        </span>
      </td>
      <td className="mono py-2 pr-3 text-[#0f5f4f]">{counted ? run.passed : EMPTY_VALUE}</td>
      <td className="mono py-2 pr-3 text-[#b23d19]">{counted ? run.failed : EMPTY_VALUE}</td>
      <td className="mono py-2 pr-3 text-[#4c544f]">{counted ? run.total : EMPTY_VALUE}</td>
      <td className="mono py-2 text-[#4c544f]">{formatDuration(run.durationMs)}</td>
    </tr>
  );
}

function FailingNames({ label, run }) {
  const names = run?.failingTests ?? [];
  if (names.length === 0) return null;
  return (
    <div>
      <p className="mono text-[9px] uppercase tracking-[0.08em] text-[#8a918b]">{label}</p>
      <ul className="mt-1 space-y-0.5">
        {names.map((name, index) => (
          <li key={`${index}-${name}`} className="mono break-all text-[10.5px] text-[#b23d19]">
            {name}
          </li>
        ))}
      </ul>
    </div>
  );
}

function OutputBlock({ label, run }) {
  if (!run) return null;
  return (
    <details className="rounded-[4px] border border-[var(--line)]">
      <summary className="cursor-pointer px-3 py-2 text-[11px] text-[#4c544f] hover:bg-[#fbf9f4]">
        {label} output
      </summary>
      <div className="p-2">
        {run.output ? (
          <pre className="mono max-h-72 overflow-auto whitespace-pre-wrap rounded-[4px] bg-[#0c1210] p-3 text-[10px] leading-[1.5] text-[#d9ddd6]">
            {run.output}
          </pre>
        ) : (
          <p className="px-1 text-[11px] text-[#8a918b]">No output was recorded.</p>
        )}
        {run.outputTruncated && (
          <p className="mt-1 text-[10px] text-[#8a918b]">The output was shortened before it was stored.</p>
        )}
      </div>
    </details>
  );
}

/** Baseline run (before the patch) next to the patched run, plus the regression check result. */
export function FixTestComparison({ attempt }) {
  const before = attempt.baselineTest;
  const after = attempt.patchedTest;
  const regression = attempt.regressionCheck;

  if (!before && !after) {
    return <p className="text-[12px] text-[#5d6660]">No test run is recorded for this attempt yet.</p>;
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[11.5px]">
          <thead>
            <tr className="mono text-[8.5px] uppercase tracking-[0.08em] text-[#a8ada7]">
              <th className="pb-1.5 pr-3 font-normal">Run</th>
              <th className="pb-1.5 pr-3 font-normal">Passed</th>
              <th className="pb-1.5 pr-3 font-normal">Failed</th>
              <th className="pb-1.5 pr-3 font-normal">Total</th>
              <th className="pb-1.5 font-normal">Duration</th>
            </tr>
          </thead>
          <tbody>
            <RunRow label="Before patch" run={before} />
            <RunRow label="After patch" run={after} />
          </tbody>
        </table>
      </div>

      <FailingNames label="Failing before patch" run={before} />
      <FailingNames label="Failing after patch" run={after} />

      {regression && (
        <p className="text-[11px] leading-[1.5] text-[#4c544f]">
          <span className="mono mr-1.5 text-[9px] uppercase tracking-[0.08em] text-[#8a918b]">Regression check</span>
          {REGRESSION_TEXT[regression.status] ?? regression.status}
          {regression.path && <span className="mono ml-1.5 break-all text-[10px]">{regression.path}</span>}
        </p>
      )}

      {before?.command && (
        <p className="mono break-all text-[10px] text-[#8a918b]">Command: {before.command}</p>
      )}

      <OutputBlock label="Before patch" run={before} />
      <OutputBlock label="After patch" run={after} />
    </div>
  );
}
