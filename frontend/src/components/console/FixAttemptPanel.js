"use client";

import Link from "next/link";
import { useState } from "react";
import {
  isAdminRole,
  useAbandonFixAttemptMutation,
  useFixAttempt,
  useIncidentFixAttempts,
  useMe,
} from "@/lib/api/hooks";
import { EMPTY_VALUE, formatRelative } from "@/lib/format";
import {
  fixAttemptOutcomeText,
  fixAttemptStatusLabel,
  isFixAttemptRunning,
} from "@/lib/remediation";
import { ConsolePanel } from "./ConsolePanel";
import { ErrorState, LoadingState } from "./QueryStates";
import { FixDiffViewer, FixStatusBadge, FixStepTracker, FixTestComparison } from "./FixAttemptParts";

function isSafeHttpsUrl(value) {
  return typeof value === "string" && value.startsWith("https://");
}

function FixPrOffNote({ projectId }) {
  return (
    <div className="rounded-[4px] border border-[var(--line)] bg-[#fbf9f4] px-3 py-2.5 text-[11.5px] leading-[1.55] text-[#4c544f]">
      <p className="font-medium text-[#28312b]">Fix pull requests are switched off for this project.</p>
      <p className="mt-1">
        An admin can turn them on in this repository&apos;s Settings tab. Turning them on lets OpsIntel
        send redacted code and logs to the AI model and open a pull request on a new branch.
      </p>
      {projectId && (
        <Link
          href={`/repositories/${projectId}?tab=settings`}
          className="mt-2 inline-block text-[11.5px] text-[#0f5f4f] hover:underline"
        >
          Open repository settings
        </Link>
      )}
    </div>
  );
}

function AbandonControl({ attemptId }) {
  const [confirming, setConfirming] = useState(false);
  const abandon = useAbandonFixAttemptMutation();

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11.5px] text-[#4c544f] hover:bg-white"
      >
        Abandon attempt
      </button>
    );
  }

  return (
    <div className="space-y-2 rounded-[4px] border border-[var(--line)] bg-[#fbf9f4] p-3">
      <p className="text-[11.5px] leading-[1.5] text-[#4c544f]">
        Stop this attempt? No pull request will be opened from it.
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={abandon.isPending}
          onClick={() => abandon.mutate({ id: attemptId }, { onSettled: () => setConfirming(false) })}
          className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0f5f4f] disabled:opacity-50"
        >
          {abandon.isPending ? "Stopping…" : "Confirm: abandon"}
        </button>
        <button
          type="button"
          disabled={abandon.isPending}
          onClick={() => setConfirming(false)}
          className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11.5px] text-[#4c544f] hover:bg-white disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function AttemptOutcome({ attempt }) {
  const text = fixAttemptOutcomeText(attempt);
  const prUrl = isSafeHttpsUrl(attempt.prUrl) ? attempt.prUrl : null;
  const hasPr = Boolean(prUrl || attempt.prNumber);

  if (!text && !hasPr) return null;

  return (
    <div className="space-y-2 rounded-[4px] border border-[var(--line)] bg-[#fbf9f4] px-3 py-2.5">
      {hasPr && (
        <div className="flex flex-wrap items-center gap-2">
          {prUrl ? (
            <a
              href={prUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#0f5f4f] hover:underline"
            >
              {attempt.prNumber ? `Pull request #${attempt.prNumber}` : "Open pull request"}
              <i className="ri-external-link-line text-[12px]" aria-hidden="true" />
            </a>
          ) : (
            <span className="text-[12px] font-medium text-[#0f5f4f]">Pull request #{attempt.prNumber}</span>
          )}
          {attempt.branch && <span className="mono text-[10px] text-[#8a918b]">branch {attempt.branch}</span>}
        </div>
      )}
      {text && <p className="text-[11.5px] leading-[1.55] text-[#28312b]">{text}</p>}
      {attempt.status === "PR_OPENED" && (
        <p className="text-[10.5px] text-[#6d756f]">A person must review and merge this pull request.</p>
      )}
    </div>
  );
}

function SectionHeading({ children }) {
  return <h3 className="mono-label mb-2 text-[#8a918b]">{children}</h3>;
}

/**
 * Fix attempts for one incident. Polls every 5 seconds while an attempt runs,
 * and stops once it reaches a final state. Renders nothing when no attempt
 * exists, unless fix PRs are off for the project and a suspect exists.
 */
export function FixAttemptPanel({ incidentId, projectId, projectFixPrEnabled, hasSuspect }) {
  const me = useMe();
  const isAdmin = isAdminRole(me.data?.role);
  const attemptsQuery = useIncidentFixAttempts(incidentId);
  const attempts = attemptsQuery.data ?? [];
  const latest = attempts[0];
  const detailQuery = useFixAttempt(latest?.id);
  const fixPrOff = projectFixPrEnabled === false && Boolean(hasSuspect);

  if (attemptsQuery.isPending) {
    return (
      <ConsolePanel label="Fix attempt">
        <LoadingState label="Checking for fix attempts…" />
      </ConsolePanel>
    );
  }

  if (attemptsQuery.isError) {
    return (
      <ConsolePanel label="Fix attempt">
        <ErrorState
          error={attemptsQuery.error}
          onRetry={() => attemptsQuery.refetch()}
          title="Could not load fix attempts."
        />
      </ConsolePanel>
    );
  }

  if (!latest) {
    if (!fixPrOff) return null;
    return (
      <ConsolePanel label="Fix attempt">
        <div className="px-4 py-4">
          <FixPrOffNote projectId={projectId} />
        </div>
      </ConsolePanel>
    );
  }

  // The detail record carries the full patch and test runs. The list entry is
  // shown until the detail request has loaded.
  const attempt = detailQuery.data ?? latest;
  const running = isFixAttemptRunning(attempt);
  const earlier = attempts.slice(1);

  return (
    <ConsolePanel
      label="Fix attempt"
      aside={
        <span className="mono text-[9px] text-[#a8ada7]">
          attempt {attempt.attemptNumber ?? EMPTY_VALUE}
        </span>
      }
    >
      <div className="space-y-5 px-4 py-4">
        {fixPrOff && <FixPrOffNote projectId={projectId} />}

        {detailQuery.isError && (
          <p role="alert" className="text-[11px] text-[#b23d19]">
            Could not refresh this attempt. The values shown may be out of date.{" "}
            <button type="button" onClick={() => detailQuery.refetch()} className="underline">
              Try again
            </button>
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <FixStatusBadge status={attempt.status} />
          <span className="text-[11px] text-[#8a918b]">
            {fixAttemptStatusLabel(attempt.status)}
            {attempt.startedAt ? ` · started ${formatRelative(attempt.startedAt)}` : ""}
          </span>
        </div>

        <div>
          <SectionHeading>Progress</SectionHeading>
          <FixStepTracker attempt={attempt} />
        </div>

        <AttemptOutcome attempt={attempt} />

        <div className="text-[11px] text-[#5d6660]">
          {attempt.model ? (
            <p>
              Model <span className="mono text-[#28312b]">{attempt.model}</span>
              {attempt.promptVersion && (
                <>
                  {" "}· prompt <span className="mono text-[#28312b]">{attempt.promptVersion}</span>
                </>
              )}
            </p>
          ) : (
            <p>{running ? "No model call has finished yet." : "No model call was made for this attempt."}</p>
          )}
        </div>

        {attempt.rationale && (
          <div>
            <SectionHeading>Rationale</SectionHeading>
            <p className="whitespace-pre-line text-[12px] leading-[1.6] text-[#28312b]">{attempt.rationale}</p>
          </div>
        )}

        {attempt.validation?.errors?.length > 0 && (
          <div>
            <SectionHeading>Validation errors</SectionHeading>
            <ul className="list-disc space-y-1 pl-4 text-[11.5px] leading-[1.5] text-[#b23d19]">
              {attempt.validation.errors.map((message, index) => (
                <li key={`${index}-${message}`}>{message}</li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <SectionHeading>Proposed patch</SectionHeading>
          {attempt.validation && (
            <p className="mono mb-2 text-[10px] text-[#8a918b]">
              {attempt.validation.files?.length ?? EMPTY_VALUE} file(s), {attempt.validation.changedLines ?? EMPTY_VALUE}{" "}
              changed line(s)
            </p>
          )}
          <FixDiffViewer patch={attempt.patch} />
        </div>

        <div>
          <SectionHeading>Tests: before and after the patch</SectionHeading>
          <FixTestComparison attempt={attempt} />
        </div>

        {isAdmin && running && (
          <div className="border-t border-[var(--line)] pt-4">
            <AbandonControl attemptId={attempt.id} />
          </div>
        )}
        {!isAdmin && running && (
          <p className="border-t border-[var(--line)] pt-4 text-[10.5px] text-[#8a918b]">
            Only admins can stop a running attempt.
          </p>
        )}

        {earlier.length > 0 && (
          <details className="border-t border-[var(--line)] pt-4">
            <summary className="cursor-pointer text-[11.5px] text-[#4c544f] hover:text-[#0c1210]">
              Earlier attempts ({earlier.length})
            </summary>
            <ul className="mt-3 divide-y divide-[var(--line)]">
              {earlier.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-2 py-2 text-[11px]">
                  <span className="mono text-[#8a918b]">attempt {item.attemptNumber ?? EMPTY_VALUE}</span>
                  <FixStatusBadge status={item.status} />
                  <span className="text-[#a8ada7]">
                    {item.startedAt ? formatRelative(item.startedAt) : EMPTY_VALUE}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </ConsolePanel>
  );
}
