"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  isAdminRole,
  queryKeys,
  useApproveRemediationMutation,
  useIncidentRemediations,
  useMe,
  useProjectReleases,
  useRejectRemediationMutation,
  useRequestRemediationMutation,
} from "@/lib/api/hooks";
import {
  formatRelative,
  formatDateTime,
  EMPTY_VALUE,
} from "@/lib/format";
import {
  fixPrConsequences,
  formatUncalibratedScore,
  isInFlight,
  isOpen,
  newIdempotencyKey,
  REMEDIATION_STATUS_LABELS,
  REMEDIATION_STATUS_TONE,
  REMEDIATION_TYPE_LABELS,
  releaseRef,
  remediationErrorMessage,
  requestedByLabel,
  rollbackConsequences,
} from "@/lib/remediation";
import { EmptyState, ErrorState, LoadingState } from "./QueryStates";

const TONE_CLASS = {
  good: "border-[#b8d5c9] bg-[#e6f0eb] text-[#0f5f4f]",
  warn: "border-[#e6d4a9] bg-[#f7f0dc] text-[#86621a]",
  bad: "border-[#e4b5a5] bg-[#f7e7e1] text-[#8e371d]",
  muted: "border-[var(--line)] bg-[#f4f2ec] text-[#5d6660]",
};

export function StatusBadge({ status }) {
  const tone = REMEDIATION_STATUS_TONE[status] ?? "muted";
  return (
    <span className={`mono inline-flex items-center rounded-[3px] border px-1.5 py-px text-[8.5px] uppercase tracking-[0.1em] ${TONE_CLASS[tone]}`}>
      {REMEDIATION_STATUS_LABELS[status] ?? status ?? EMPTY_VALUE}
    </span>
  );
}

export function TypeLabel({ type }) {
  return <span>{REMEDIATION_TYPE_LABELS[type] ?? type ?? EMPTY_VALUE}</span>;
}

/** Rule outcomes from the recommendation, in plain words. */
export function ReasonList({ reasons }) {
  if (!reasons?.length) {
    return <p className="text-[11.5px] text-[#7b837d]">No rule details were recorded.</p>;
  }
  return (
    <ul className="space-y-1.5">
      {reasons.map((reason, index) => (
        <li key={`${reason.rule}-${index}`} className="text-[11.5px] leading-[1.55] text-[#3c443f]">
          {reason.detail}
        </li>
      ))}
    </ul>
  );
}

/** Hard stops from the safety rules, for example a migration in the release. */
export function SafetyBlockList({ blocks }) {
  if (!blocks?.length) return null;
  return (
    <div role="alert" className="rounded-[4px] border border-[#e4b5a5] bg-[#f7e7e1] p-3">
      <p className="mono text-[8.5px] uppercase tracking-[0.1em] text-[#8e371d]">Blocked by safety rules</p>
      <ul className="mt-1.5 space-y-1">
        {blocks.map((block) => (
          <li key={`${block.code}-${block.at ?? ""}`} className="text-[11.5px] leading-[1.5] text-[#8e371d]">
            {block.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Verification({ verification }) {
  if (!verification) return null;
  const share = verification.recovery?.measurements?.fiveXxShare;
  return (
    <dl className="mt-2 grid gap-1 text-[10.5px] text-[#5d6660]">
      {verification.health && (
        <div>
          <dt className="inline text-[#8a918b]">Health check: </dt>
          <dd className="inline">
            {verification.health.ok ? `passed after ${verification.health.attempts} attempt(s)` : "failed"}
          </dd>
        </div>
      )}
      {share && typeof share.current === "number" && (
        <div>
          <dt className="inline text-[#8a918b]">5xx share after rollback: </dt>
          <dd className="inline">
            {(share.current * 100).toFixed(2)}% (limit {(share.limit * 100).toFixed(2)}%)
          </dd>
        </div>
      )}
    </dl>
  );
}

/** Progress while the job runs. Only states the API reports; no invented steps. */
export function ExecutionProgress({ remediation }) {
  const started = remediation.executionStartedAt ?? remediation.decidedAt;
  const executing = isInFlight(remediation);
  const detail =
    remediation.type === "PROPOSE_PR"
      ? "The repository's tests run in a sandbox. The steps and the proposed patch appear in the fix attempt panel below."
      : "The rollback waits for the deploy, then runs the health and recovery checks.";
  return (
    <div className="rounded-[4px] border border-[#e6d4a9] bg-[#fbf6e8] p-3" role="status" aria-live="polite">
      <div className="flex items-center gap-2">
        <i className={`${executing ? "ri-loader-3-line animate-spin" : "ri-time-line"} text-[13px] text-[#86621a]`} />
        <p className="text-[12px] font-medium text-[#5d4a16]">
          {remediation.status === "EXECUTING" ? "Executing" : "Approved, waiting to start"}
        </p>
      </div>
      <p className="mt-1 text-[11px] leading-[1.5] text-[#6f5a25]">
        {started ? `Started ${formatRelative(started)}. ` : ""}
        {detail} This panel refreshes every 5 seconds.
      </p>
    </div>
  );
}

/** Pull request link from a PROPOSE_PR result. Only https links are rendered. */
function PullRequestLink({ verification }) {
  const url = typeof verification?.prUrl === "string" && verification.prUrl.startsWith("https://")
    ? verification.prUrl
    : null;
  const number = verification?.prNumber;
  if (!url && !number) return null;
  return (
    <p className="mt-2 text-[12px]">
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 font-medium text-[#0f5f4f] hover:underline"
        >
          {number ? `Pull request #${number}` : "Open pull request"}
          <i className="ri-external-link-line text-[12px]" aria-hidden="true" />
        </a>
      ) : (
        <span className="font-medium text-[#0f5f4f]">Pull request #{number}</span>
      )}
    </p>
  );
}

/** Final result for a remediation that has ended. */
export function ExecutionResult({ remediation, incidentState }) {
  const { status, type } = remediation;
  if (type === "PROPOSE_PR" && status === "SUCCEEDED") {
    return (
      <div className="rounded-[4px] border border-[#b8d5c9] bg-[#e6f0eb] p-3">
        <p className="text-[12px] font-medium text-[#0f5f4f]">Pull request opened.</p>
        <PullRequestLink verification={remediation.verification} />
        <p className="mt-2 text-[11px] leading-[1.5] text-[#3c5149]">
          A person must review and merge it. OpsIntel never merges.
        </p>
      </div>
    );
  }
  if (type === "PROPOSE_PR" && status === "FAILED") {
    return (
      <div className="rounded-[4px] border border-[#e4b5a5] bg-[#f7e7e1] p-3">
        <p className="text-[12px] font-medium text-[#8e371d]">No pull request was opened. Nothing was changed.</p>
        <p className="mt-1 text-[11.5px] leading-[1.5] text-[#8e371d]">
          {remediation.failureReason || "No reason was recorded."}
        </p>
      </div>
    );
  }
  if (status === "SUCCEEDED") {
    return (
      <div className="rounded-[4px] border border-[#b8d5c9] bg-[#e6f0eb] p-3">
        <p className="text-[12px] font-medium text-[#0f5f4f]">
          {type === "ROLLBACK"
            ? "Rollback succeeded. The incident is resolved."
            : "Developer notified. Production was not changed."}
        </p>
        {type === "ROLLBACK" && incidentState && (
          <p className="mt-1 text-[11px] text-[#3c5149]">Incident state: {incidentState}</p>
        )}
        <Verification verification={remediation.verification} />
      </div>
    );
  }
  if (status === "FAILED") {
    return (
      <div className="rounded-[4px] border border-[#e4b5a5] bg-[#f7e7e1] p-3">
        <p className="text-[12px] font-medium text-[#8e371d]">
          Rollback failed. The incident stays open.
        </p>
        <p className="mt-1 text-[11.5px] leading-[1.5] text-[#8e371d]">
          {remediation.failureReason || "No reason was recorded."}
        </p>
        <Verification verification={remediation.verification} />
      </div>
    );
  }
  if (status === "REFUSED") {
    return (
      <div className="space-y-2">
        <p className="text-[12px] font-medium text-[#8e371d]">Refused. Nothing was changed.</p>
        {remediation.failureReason && (
          <p className="text-[11.5px] text-[#8e371d]">{remediation.failureReason}</p>
        )}
        <SafetyBlockList blocks={remediation.safetyBlocks} />
      </div>
    );
  }
  if (status === "REJECTED") {
    return <p className="text-[12px] text-[#5d6660]">Rejected. The incident stays open.</p>;
  }
  if (status === "EXPIRED") {
    return <p className="text-[12px] text-[#5d6660]">Expired before a decision was made.</p>;
  }
  return null;
}

/**
 * Approve or reject, with a confirmation that states what will happen. Rollback
 * text names the releases when they are in the loaded release list.
 */
export function DecisionDialog({ remediation, kind, projectId, projectName, onClose }) {
  const [comment, setComment] = useState("");
  const [formError, setFormError] = useState("");
  const approve = useApproveRemediationMutation();
  const reject = useRejectRemediationMutation();
  const releases = useProjectReleases(
    projectId,
    { page: 1, perPage: 100 },
    { enabled: Boolean(projectId) && remediation.type === "ROLLBACK" }
  );
  const byId = useMemo(
    () => Object.fromEntries((releases.data?.items ?? []).map((r) => [r.id, r])),
    [releases.data]
  );
  const busy = approve.isPending || reject.isPending;
  const isApprove = kind === "approve";
  const isRollback = remediation.type === "ROLLBACK";
  const isFixPr = remediation.type === "PROPOSE_PR";

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  async function submit() {
    setFormError("");
    try {
      if (isApprove) {
        await approve.mutateAsync({ id: remediation.id, comment });
      } else {
        await reject.mutateAsync({ id: remediation.id, comment });
      }
      onClose();
    } catch (error) {
      setFormError(remediationErrorMessage(error));
    }
  }

  const badRef = releaseRef(remediation.targetReleaseId, byId);
  const previousRef = releaseRef(remediation.rollbackToReleaseId, byId);
  let consequences;
  if (!isApprove) {
    consequences = ["The recommendation is closed. The incident stays open.", "You can request a new one later."];
  } else if (isRollback) {
    consequences = rollbackConsequences({ badRef, previousRef, projectName });
  } else if (isFixPr) {
    consequences = fixPrConsequences();
  } else {
    consequences = ["Marks the recommendation approved and notifies the developer.", "Production is not changed."];
  }

  let approveHeading = "Approve this notification?";
  let approveLabel = "Approve";
  if (isRollback) {
    approveHeading = "Approve this rollback?";
    approveLabel = "Approve rollback";
  } else if (isFixPr) {
    approveHeading = "Approve this fix pull request?";
    approveLabel = "Approve fix PR";
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0c1210]/50 px-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section role="dialog" aria-modal="true" aria-labelledby="decision-title" className="w-full max-w-[520px] rounded-[6px] border border-[var(--line-strong)] bg-[#fbf9f4] p-5 shadow-2xl">
        <p className="mono-label text-[#8a918b]">{isApprove ? "approve" : "reject"} · {REMEDIATION_TYPE_LABELS[remediation.type]}</p>
        <h2 id="decision-title" className="mt-1 text-[17px] font-medium text-[#0c1210]">
          {isApprove ? approveHeading : "Reject this recommendation?"}
        </h2>
        {releases.isPending && isRollback && (
          <p className="mt-3 text-[11.5px] text-[#7b837d]">Loading release details…</p>
        )}
        <ul className="mt-3 space-y-1.5">
          {consequences.map((line) => (
            <li key={line} className="text-[12px] leading-[1.55] text-[#3c443f]">{line}</li>
          ))}
        </ul>
        {isApprove && isRollback && (
          <p className="mt-3 text-[11px] leading-[1.5] text-[#8e371d]">
            The safety rules are checked again on approval and before the deploy. If one now applies, the rollback is refused.
          </p>
        )}
        <label className="mt-4 block">
          <span className="mono text-[8.5px] uppercase tracking-[0.1em] text-[#8a918b]">Comment (optional)</span>
          <textarea
            value={comment}
            maxLength={1000}
            rows={2}
            onChange={(event) => setComment(event.target.value)}
            className="field-input mt-1 w-full rounded-[4px] px-2.5 py-1.5 text-[12px]"
          />
        </label>
        {formError && <p role="alert" className="mt-2 text-[11.5px] text-[#c1441d]">{formError}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#4c544f] hover:bg-white disabled:opacity-50">
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            className={`cursor-pointer rounded-[4px] px-3.5 py-1.5 text-[12px] font-medium text-white disabled:opacity-50 ${isApprove ? "bg-[#0c1210] hover:bg-[#0f5f4f]" : "bg-[#8e371d] hover:bg-[#c1441d]"}`}
          >
            {busy ? "Saving…" : isApprove ? approveLabel : "Reject"}
          </button>
        </div>
      </section>
    </div>
  );
}

/**
 * Member or admin request for an action that is not open yet. A fix PR can be
 * requested only when the incident has a suspect commit. It is disabled, with a
 * pointer to the setting, when fix PRs are off for the project.
 */
export function RequestActions({ incidentId, openTypes, projectId = null, hasSuspect = false, fixPrEnabled = null }) {
  const request = useRequestRemediationMutation();
  const fixPrOff = fixPrEnabled === false;
  const options = [
    { type: "ROLLBACK", label: "Request approval (rollback)" },
    { type: "NOTIFY_ONLY", label: "Request approval (notify only)" },
    ...(hasSuspect ? [{ type: "PROPOSE_PR", label: "Request approval (fix PR)" }] : []),
  ].filter((option) => !openTypes.includes(option.type));
  if (options.length === 0) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const disabled = request.isPending || (option.type === "PROPOSE_PR" && fixPrOff);
          return (
            <button
              key={option.type}
              type="button"
              disabled={disabled}
              onClick={() =>
                request.mutate({ incidentId, type: option.type, idempotencyKey: newIdempotencyKey() })
              }
              className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] bg-white px-3 py-1.5 text-[11.5px] text-[#0c1210] hover:border-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {request.isPending ? "Requesting…" : option.label}
            </button>
          );
        })}
      </div>
      {fixPrOff && hasSuspect && (
        <p className="text-[11px] leading-[1.5] text-[#5d6660]">
          Fix PRs are switched off for this project.{" "}
          {projectId && (
            <Link href={`/repositories/${projectId}?tab=settings`} className="text-[#0f5f4f] hover:underline">
              Turn them on in repository settings
            </Link>
          )}
        </p>
      )}
    </div>
  );
}

/**
 * "Recommended action" panel for one incident: type, reasons, safety blocks,
 * an uncalibrated score, decision buttons for admins, a request button for
 * members, and the progress and result of the latest remediation.
 */
export function RecommendedActionPanel({
  incidentId,
  projectId,
  projectName,
  incidentState,
  hasSuspect = false,
  fixPrEnabled = null,
}) {
  const me = useMe();
  const canDecide = isAdminRole(me.data?.role);
  const list = useIncidentRemediations(incidentId);
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null);

  const items = list.data ?? [];
  const primary = items.find(isOpen) ?? items[0] ?? null;
  const openTypes = items.filter(isOpen).map((r) => r.type);
  const finished = primary && !isOpen(primary) ? primary.status : null;

  // When a rollback finishes, refresh the incident so its state (resolved, open) is current.
  useEffect(() => {
    if (finished === "SUCCEEDED" || finished === "FAILED") {
      queryClient.invalidateQueries({ queryKey: queryKeys.incident(incidentId) });
    }
  }, [finished, incidentId, queryClient]);

  if (list.isPending) {
    return <Shell><LoadingState label="Loading recommendation…" /></Shell>;
  }
  if (list.isError) {
    return (
      <Shell>
        <ErrorState error={list.error} onRetry={() => list.refetch()} title="Could not load the recommended action." />
      </Shell>
    );
  }
  if (!primary) {
    return (
      <Shell>
        <EmptyState
          title="No recommendation for this incident yet."
          description="OpsIntel recommends an action once it has ranked suspect commits and checked the cause."
        />
        {!canDecide && <p className="px-4 pb-4 text-[11.5px] text-[#7b837d]">You can request an action for an admin to review.</p>}
        <div className="px-4 pb-4">
          <RequestActions
            incidentId={incidentId}
            openTypes={[]}
            projectId={projectId}
            hasSuspect={hasSuspect}
            fixPrEnabled={fixPrEnabled}
          />
        </div>
      </Shell>
    );
  }

  const isPending = primary.status === "PENDING";
  const showDecisions = isPending && canDecide;
  const pendingForMember = isPending && !canDecide;

  return (
    <Shell>
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-medium text-[#0c1210]">
            <TypeLabel type={primary.type} />
          </span>
          <StatusBadge status={primary.status} />
        </div>

        {primary.type === "PROPOSE_PR" && (
          <p className="text-[11.5px] leading-[1.55] text-[#4c544f]">
            A pull request with a proposed fix. It is opened only if the repository&apos;s tests pass in a sandbox,
            and it is never merged automatically.
          </p>
        )}
        <p className="mono text-[10px] text-[#5d6660]">{formatUncalibratedScore(primary.confidence)}</p>
        <div>
          <p className="mono mb-1 text-[8.5px] uppercase tracking-[0.1em] text-[#8a918b]">Reasons</p>
          <ReasonList reasons={primary.reasons} />
        </div>

        <SafetyBlockList blocks={primary.safetyBlocks} />

        <p className="mono text-[9.5px] text-[#8a918b]">
          Requested by {requestedByLabel(primary)} · {formatDateTime(primary.createdAt)}
          {isPending && primary.expiresAt ? ` · expires ${formatRelative(primary.expiresAt)}` : ""}
        </p>

        {isInFlight(primary) && <ExecutionProgress remediation={primary} />}
        {!isOpen(primary) && (
          <ExecutionResult remediation={primary} incidentState={incidentState} />
        )}

        {showDecisions && (
          <div className="flex flex-wrap gap-2 border-t border-[var(--line)] pt-4">
            <button type="button" onClick={() => setDialog({ remediation: primary, kind: "approve" })} className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#0f5f4f]">
              Approve
            </button>
            <button type="button" onClick={() => setDialog({ remediation: primary, kind: "reject" })} className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#4c544f] hover:bg-white">
              Reject
            </button>
          </div>
        )}
        {pendingForMember && (
          <p className="border-t border-[var(--line)] pt-4 text-[11.5px] text-[#5d6660]">
            Waiting for an admin to approve or reject this.
          </p>
        )}
        {!isOpen(primary) && (
          <div className="border-t border-[var(--line)] pt-4">
            <RequestActions
              incidentId={incidentId}
              openTypes={openTypes}
              projectId={projectId}
              hasSuspect={hasSuspect}
              fixPrEnabled={fixPrEnabled}
            />
          </div>
        )}
        {isOpen(primary) && !isPending && (
          <p className="text-[11px] text-[#7b837d]">Progress updates every 5 seconds.</p>
        )}

        {items.length > 1 && (
          <details className="border-t border-[var(--line)] pt-3">
            <summary className="mono cursor-pointer text-[9.5px] uppercase tracking-[0.1em] text-[#5d6660]">
              Earlier recommendations ({items.length - 1})
            </summary>
            <ul className="mt-2 space-y-1.5">
              {items.slice(1).map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-2 text-[11px] text-[#5d6660]">
                  <TypeLabel type={item.type} />
                  <StatusBadge status={item.status} />
                  <span className="mono text-[9px] text-[#a8ada7]">{formatDateTime(item.createdAt)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      {dialog && (
        <DecisionDialog
          remediation={dialog.remediation}
          kind={dialog.kind}
          projectId={projectId}
          projectName={projectName}
          onClose={() => setDialog(null)}
        />
      )}
    </Shell>
  );
}

function Shell({ children }) {
  return (
    <section className="console-panel overflow-hidden" aria-labelledby="recommended-action-heading">
      <div className="border-b border-[var(--line)] px-4 py-2.5">
        <h2 id="recommended-action-heading" className="mono-label text-[#8a918b]">recommended action</h2>
      </div>
      {children}
    </section>
  );
}
