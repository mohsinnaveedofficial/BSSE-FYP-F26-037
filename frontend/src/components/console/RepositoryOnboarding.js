"use client";

import { useEffect, useRef, useState } from "react";
import {
  useGithubInstallation,
  useOnboardingPreviewMutation,
  useOpenOnboardingPullRequestMutation,
} from "@/lib/api/hooks";
import { EMPTY_VALUE, formatDateTime } from "@/lib/format";
import {
  FILE_GROUP_LABELS,
  fileActionLabel,
  groupPlannedFiles,
  hasTimedOutWaiting,
  ONBOARDING_MAX_WAIT_MS,
  ONBOARDING_POLL_INTERVAL_MS,
  ONBOARDING_STATE_LABELS,
  onboardingErrorInfo,
  onboardingSteps,
  OPENABLE_ONBOARDING_STATES,
  WAITING_ONBOARDING_STATES,
} from "@/lib/onboarding";
import { ErrorState, LoadingState } from "./QueryStates";

const ONBOARDING_MAX_WAIT_MINUTES = ONBOARDING_MAX_WAIT_MS / 60000;

const STEP_ICON = {
  done: "ri-check-line text-[#0f5f4f]",
  active: "ri-loader-3-line animate-spin text-[#96680f]",
  pending: "ri-circle-line text-[#c4c8c2]",
  failed: "ri-close-line text-[#c1441d]",
};

function StepList({ project }) {
  return (
    <ol className="space-y-2" aria-label="Onboarding steps">
      {onboardingSteps(project).map((step) => (
        <li key={step.key} className="flex items-center gap-3 text-[12.5px]">
          <span className="flex h-5 w-5 flex-none items-center justify-center">
            <i className={`${STEP_ICON[step.status]} text-[13px]`} />
          </span>
          <span className={step.status === "pending" ? "text-[#8a918b]" : "text-[#0c1210]"}>{step.label}</span>
          {step.status === "failed" && <span className="mono text-[9px] uppercase tracking-[0.08em] text-[#c1441d]">failed</span>}
        </li>
      ))}
    </ol>
  );
}

/** A diff line in a code pane. Text nodes only, so file content is never parsed as HTML. */
function DiffPane({ diff }) {
  return (
    <pre className="code-pane max-h-[320px] overflow-auto text-[10.5px]">
      <code>
        {diff.split("\n").map((line, index) => {
          const tone = line.startsWith("+") && !line.startsWith("+++")
            ? "text-[#0f5f4f]"
            : line.startsWith("-") && !line.startsWith("---")
              ? "text-[#b23f20]"
              : line.startsWith("@@")
                ? "text-[#8a918b]"
                : "";
          return (
            <span key={index} className={`block whitespace-pre ${tone}`}>
              {line || " "}
            </span>
          );
        })}
      </code>
    </pre>
  );
}

function FileTabs({ files }) {
  const groups = groupPlannedFiles(files);
  const available = Object.keys(FILE_GROUP_LABELS).filter((key) => groups[key].length > 0);
  const [group, setGroup] = useState(available[0] ?? "dockerfile");
  const [index, setIndex] = useState(0);
  const activeGroup = available.includes(group) ? group : available[0];
  const list = groups[activeGroup] ?? [];
  const file = list[Math.min(index, list.length - 1)];

  if (!file) return null;
  return (
    <div className="space-y-3">
      <div className="tb-seg w-fit" role="tablist" aria-label="Planned files">
        {available.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={activeGroup === key}
            data-on={activeGroup === key}
            onClick={() => {
              setGroup(key);
              setIndex(0);
            }}
            className="cursor-pointer whitespace-nowrap"
          >
            {FILE_GROUP_LABELS[key]} ({groups[key].length})
          </button>
        ))}
      </div>
      {list.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {list.map((item, i) => (
            <button
              key={item.path}
              type="button"
              onClick={() => setIndex(i)}
              aria-pressed={i === index}
              className={`mono cursor-pointer rounded-[3px] border px-2 py-1 text-[10px] ${i === index ? "border-[#0c1210] text-[#0c1210]" : "border-[var(--line)] text-[#7b837d]"}`}
            >
              {item.path}
            </button>
          ))}
        </div>
      )}
      <div className="space-y-2">
        <p className="mono text-[11px] text-[#0c1210]">{file.path}</p>
        <p className="text-[11.5px] leading-[1.5] text-[#5d6660]">{fileActionLabel(file)}</p>
        {file.purpose && <p className="text-[11.5px] leading-[1.5] text-[#5d6660]">{file.purpose}</p>}
        {file.diff ? (
          <>
            <p className="mono text-[8.5px] uppercase tracking-[0.1em] text-[#8a918b]">Diff against the existing file</p>
            <DiffPane diff={file.diff} />
          </>
        ) : (
          <>
            <p className="mono text-[8.5px] uppercase tracking-[0.1em] text-[#8a918b]">New file content</p>
            <pre className="code-pane max-h-[320px] overflow-auto text-[10.5px]">
              <code>{file.content}</code>
            </pre>
          </>
        )}
      </div>
    </div>
  );
}

/** Message for a failed preview or pull request, with an install or update link when the App is missing. */
function ActionError({ info, installUrl, loading }) {
  return (
    <div role="alert" className="rounded-[4px] border border-[#e4b5a5] bg-[#f7e7e1] p-3 text-[11.5px] leading-[1.5] text-[#8e371d]">
      <p>{info.message}</p>
      {info.blockers.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-4">
          {info.blockers.map((blocker) => (
            <li key={blocker}>{blocker}</li>
          ))}
        </ul>
      )}
      {info.needsGithubApp && (
        <p className="mt-2">
          {loading ? (
            "Checking the GitHub App…"
          ) : installUrl ? (
            <a href={installUrl} target="_blank" rel="noreferrer" className="font-medium underline">
              Install or update the GitHub App
            </a>
          ) : (
            "Install or update the OpsIntel GitHub App on this account. The server has no install link configured; ask an administrator."
          )}
        </p>
      )}
    </div>
  );
}

function PreviewSection({ project, preview, onRun }) {
  const data = preview.data;

  if (preview.isPending) {
    return <LoadingState label="Detecting the stack and planning files…" />;
  }
  if (preview.isError) {
    const info = onboardingErrorInfo(preview.error);
    return (
      <div className="space-y-3">
        <ActionError info={info} installUrl={null} loading={false} />
        <button type="button" onClick={onRun} className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11.5px] text-[#0c1210] hover:bg-white">
          Try again
        </button>
      </div>
    );
  }
  if (!data) {
    const stored = project.stackDetection;
    return (
      <div className="space-y-3">
        {stored && (
          <p className="text-[11.5px] leading-[1.5] text-[#5d6660]">
            Last detection: {stored.stack}
            {stored.reason ? ` · ${stored.reason}` : ""}
          </p>
        )}
        <button type="button" onClick={onRun} className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#0f5f4f]">
          Run preview
        </button>
      </div>
    );
  }

  // Stack UNKNOWN: show the reason and stop. No files, no pull request.
  if (data.stack === "UNKNOWN") {
    return (
      <div className="space-y-2 rounded-[4px] border border-[var(--line)] bg-[#fbf9f4] p-4">
        <p className="text-[12.5px] font-medium text-[#0c1210]">No supported stack detected.</p>
        <p className="text-[11.5px] leading-[1.6] text-[#5d6660]">
          {data.reason || "The detection did not record a reason."}
        </p>
        <p className="text-[11px] text-[#8a918b]">OpsIntel supports NestJS and FastAPI repositories today.</p>
      </div>
    );
  }

  const hasFiles = data.files.length > 0;
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <p className="mono text-[8.5px] uppercase tracking-[0.1em] text-[#8a918b]">Detected stack</p>
        <p className="text-[13px] font-medium text-[#0c1210]">{data.stack === "NESTJS" ? "NestJS" : data.stack === "FASTAPI" ? "FastAPI" : data.stack}</p>
        <p className="text-[11.5px] leading-[1.5] text-[#5d6660]">{data.reason || "No reason recorded."}</p>
        {data.settings && (
          <p className="mono text-[10px] text-[#8a918b]">
            {data.settings.packageManager} · {data.settings.installCommand}
            {data.settings.startCommand ? ` · start: ${data.settings.startCommand}` : ""}
          </p>
        )}
      </div>

      {data.blockers.length > 0 && (
        <div role="alert" className="rounded-[4px] border border-[#e4b5a5] bg-[#f7e7e1] p-3">
          <p className="mono text-[8.5px] uppercase tracking-[0.1em] text-[#8e371d]">Blockers</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11.5px] leading-[1.5] text-[#8e371d]">
            {data.blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </div>
      )}

      {hasFiles ? (
        <FileTabs key={data.files.map((f) => f.path).join("|")} files={data.files} />
      ) : (
        <p className="text-[11.5px] text-[#5d6660]">No files to add. The repository already has the onboarding files.</p>
      )}

      {data.manualSteps.length > 0 && (
        <div>
          <p className="mono mb-1.5 text-[8.5px] uppercase tracking-[0.1em] text-[#8a918b]">Manual steps</p>
          <ul className="list-disc space-y-1 pl-4 text-[11.5px] leading-[1.6] text-[#4c544f]">
            {data.manualSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function PullRequestSection({ project, preview }) {
  const openPr = useOpenOnboardingPullRequestMutation();
  const [error, setError] = useState(null);
  const install = useGithubInstallation({ enabled: error?.needsGithubApp === true });
  const data = preview.data;
  const openable = OPENABLE_ONBOARDING_STATES.includes(project.onboardingState);
  const canOpen =
    openable &&
    Boolean(data) &&
    data.stack !== "UNKNOWN" &&
    data.files.length > 0 &&
    data.blockers.length === 0;

  return (
    <div className="space-y-3 border-t border-[var(--line)] pt-5">
      {project.onboardingPrUrl && (
        <p className="text-[12px] text-[#0c1210]">
          Pull request{project.onboardingPrNumber ? ` #${project.onboardingPrNumber}` : ""}:{" "}
          <a href={project.onboardingPrUrl} target="_blank" rel="noreferrer" className="underline">
            {project.onboardingPrUrl}
          </a>
          {project.onboardingBranch && <span className="mono block text-[10px] text-[#8a918b]">branch {project.onboardingBranch}</span>}
        </p>
      )}
      {error && <ActionError info={error} installUrl={install.data?.installUrl} loading={install.isFetching} />}
      {openable && (
        <button
          type="button"
          disabled={!canOpen || openPr.isPending}
          onClick={() =>
            openPr.mutate(project.id, {
              onSuccess: () => setError(null),
              onError: (err) => setError(onboardingErrorInfo(err)),
            })
          }
          className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3.5 py-2 text-[12px] font-medium text-white hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {openPr.isPending ? "Opening pull request…" : "Open pull request"}
        </button>
      )}
      {openable && !canOpen && data && (
        <p className="text-[11px] text-[#8a918b]">
          {data.stack === "UNKNOWN"
            ? "A pull request needs a supported stack."
            : data.blockers.length > 0
              ? "Resolve the blockers above before opening a pull request."
              : "Nothing to add: the repository already has the onboarding files."}
        </p>
      )}
    </div>
  );
}

/**
 * Onboarding stepper for one connected repository: preview, pull request,
 * then polling of the state until the checks pass or fail.
 */
export default function RepositoryOnboarding({ project }) {
  const preview = useOnboardingPreviewMutation();
  const runPreview = preview.mutate;
  const autoRan = useRef(false);
  const state = project.onboardingState;
  const waiting = WAITING_ONBOARDING_STATES.includes(state);
  const timedOut = hasTimedOutWaiting(project);

  // A newly connected repository gets its preview straight away, once.
  useEffect(() => {
    if (autoRan.current || state !== "NOT_STARTED") return;
    autoRan.current = true;
    runPreview(project.id);
  }, [project.id, state, runPreview]);

  return (
    <div className="space-y-6">
      <section className="console-panel space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="mono-label text-[#8a918b]">onboarding</p>
          <span className="mono text-[9.5px] uppercase tracking-[0.1em] text-[#5d6660]">
            {ONBOARDING_STATE_LABELS[state] ?? state ?? EMPTY_VALUE}
          </span>
        </div>
        <StepList project={project} />

        {state === "FAILED" && (
          <div role="alert" className="rounded-[4px] border border-[#e4b5a5] bg-[#f7e7e1] p-3">
            <p className="text-[12px] font-medium text-[#8e371d]">Checks failed.</p>
            {/* Plain text: the failure reason can contain anything the workflow printed. */}
            <p className="mt-1 whitespace-pre-wrap break-words text-[11.5px] leading-[1.6] text-[#8e371d]">
              {project.onboardingFailureReason || "No reason was recorded."}
            </p>
          </div>
        )}

        {waiting && !timedOut && (
          <p className="text-[11.5px] leading-[1.5] text-[#5d6660]" role="status" aria-live="polite">
            Waiting for the first workflow run on the pull request. This page checks every {ONBOARDING_POLL_INTERVAL_MS / 1000} seconds.
            {project.onboardingStartedAt ? ` Started ${formatDateTime(project.onboardingStartedAt)}.` : ""}
          </p>
        )}
        {waiting && timedOut && (
          <p className="text-[11.5px] leading-[1.5] text-[#8e371d]" role="status">
            Stopped waiting after {ONBOARDING_MAX_WAIT_MINUTES} minutes. Refresh the page to check again.
          </p>
        )}
        {state === "VALIDATED" && (
          <p className="text-[12px] font-medium text-[#0f5f4f]">The onboarding checks passed.</p>
        )}
      </section>

      <section className="console-panel space-y-4 p-4" aria-labelledby="onboarding-preview-heading">
        <h2 id="onboarding-preview-heading" className="mono-label text-[#8a918b]">
          preview
        </h2>
        <PreviewSection project={project} preview={preview} onRun={() => runPreview(project.id)} />
        {preview.data && preview.data.stack !== "UNKNOWN" && <PullRequestSection project={project} preview={preview} />}
        {!preview.data && project.onboardingPrUrl && <PullRequestSection project={project} preview={preview} />}
      </section>
    </div>
  );
}
