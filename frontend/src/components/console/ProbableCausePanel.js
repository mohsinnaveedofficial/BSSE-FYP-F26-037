"use client";

import { formatDateTime } from "@/lib/format";
import { explanationFallbackText, explanationSourceLabel } from "@/lib/remediation";
import { ConsolePanel } from "./ConsolePanel";

const HINT_NOTE =
  "This is a hint, not a verified cause. It can be wrong. Check the evidence before acting on it.";

function Text({ value }) {
  return typeof value === "string" && value.trim() ? value : null;
}

/**
 * The stored LLM or rule-based explanation for an incident. Every value is
 * rendered as text, so model output can never inject markup.
 */
export function ProbableCausePanel({ explanation }) {
  if (!explanation) {
    return (
      <ConsolePanel label="Probable cause">
        <p className="px-4 py-6 text-[12px] text-[#5d6660]">
          No explanation is stored for this incident yet.
        </p>
      </ConsolePanel>
    );
  }

  const content = explanation.content ?? {};
  const evidencePoints = Array.isArray(content.evidence_points) ? content.evidence_points : [];
  const whatToCheck = Array.isArray(content.what_to_check) ? content.what_to_check : [];
  const sourceLabel = explanationSourceLabel(explanation);
  const fallback =
    explanation.source === "rule_based" ? explanationFallbackText(explanation.fallbackReason) : null;
  const hasContent = Boolean(Text(content.summary) || Text(content.likely_cause));

  return (
    <ConsolePanel
      label="Probable cause"
      aside={
        <span className="mono text-right text-[9px] text-[#a8ada7]">
          {sourceLabel}
          {explanation.generatedAt ? ` · ${formatDateTime(explanation.generatedAt)}` : ""}
        </span>
      }
    >
      <div className="space-y-4 px-4 py-4">
        {fallback && (
          <p className="rounded-[4px] border border-[var(--line)] bg-[#fbf9f4] px-3 py-2 text-[11px] leading-[1.5] text-[#4c544f]">
            {fallback}
          </p>
        )}

        {!hasContent ? (
          <p className="text-[12px] text-[#5d6660]">The stored explanation has no summary text.</p>
        ) : (
          <>
            {Text(content.summary) && (
              <p className="text-[12.5px] leading-[1.6] text-[#0c1210]">{content.summary}</p>
            )}
            {Text(content.likely_cause) && (
              <div>
                <h3 className="mono-label text-[#8a918b]">Likely cause</h3>
                <p className="mt-1.5 text-[12px] leading-[1.6] text-[#28312b]">{content.likely_cause}</p>
              </div>
            )}
          </>
        )}

        {Text(content.confidence_wording) && (
          <p className="text-[11.5px] text-[#4c544f]">
            <span className="mono text-[9px] uppercase tracking-[0.08em] text-[#8a918b]">Confidence </span>
            {content.confidence_wording}
          </p>
        )}

        {evidencePoints.length > 0 && (
          <div>
            <h3 className="mono-label text-[#8a918b]">Evidence points</h3>
            <ul className="mt-1.5 space-y-1.5">
              {evidencePoints.map((point, index) => (
                <li key={`${point.field}-${index}`} className="text-[11.5px] leading-[1.5] text-[#28312b]">
                  {point.field && (
                    <span className="mono mr-1.5 text-[9.5px] text-[#0f5f4f]">{point.field}</span>
                  )}
                  {point.observation}
                </li>
              ))}
            </ul>
          </div>
        )}

        {whatToCheck.length > 0 && (
          <div>
            <h3 className="mono-label text-[#8a918b]">What to check</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11.5px] leading-[1.5] text-[#28312b]">
              {whatToCheck.map((item, index) => (
                <li key={`${index}-${item}`}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        <p className="border-t border-[var(--line)] pt-3 text-[10.5px] leading-[1.5] text-[#6d756f]">
          {HINT_NOTE}
        </p>
      </div>
    </ConsolePanel>
  );
}
