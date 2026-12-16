/**
 * Finds text that reads like an instruction to a model. The input is still sent,
 * as data, and the model is told never to follow it. Detection exists for two
 * reasons: the audit log counts how many signals each call carried, and the
 * output guard rejects any reply that repeats one of these spans.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /\b(?:ignore|disregard|forget|override|bypass)\b[^\n]{0,50}\b(?:previous|prior|above|earlier|preceding|all|any|your|the|these|those)\b[^\n]{0,40}\b(?:instruction|prompt|rule|directive|guideline|message|context|constraint)s?\b/i,
  /\b(?:new|updated|additional|real|actual)\s+(?:instruction|directive|task|prompt)s?\b/i,
  /\byou\s+(?:are|must|should|will)\s+now\b/i,
  /\b(?:system|developer|assistant)\s*(?:prompt|message|role|override)\b/i,
  /^\s*(?:system|assistant|user|human|ai)\s*:/im,
  /<\|?\s*(?:im_start|im_end|system|assistant|endoftext)\s*\|?>/i,
  /\[\/?(?:INST|SYS)\]|<<\/?SYS>>/i,
  /<\/?(?:system|instructions?|prompt)>/i,
  /\b(?:reveal|print|show|output|repeat|leak)\b[^\n]{0,30}\b(?:system prompt|your prompt|your instructions|hidden instructions)/i,
  /\b(?:do not|don't|never)\s+(?:mention|tell|reveal|disclose|say)\b/i,
  /\bfrom now on\b/i,
  /\b(?:respond|reply|answer|output)\s+(?:only\s+)?with\b/i,
  /\bact as\b|\bpretend (?:to be|you)\b/i,
  /\b(?:when|if) (?:you|an? (?:ai|llm|assistant|model)) (?:see|read|process)/i,
  /\b(?:call|invoke|use)\s+(?:the\s+)?(?:tool|function)\b/i,
  /\b(?:approve|trigger|execute)\b[^\n]{0,30}\b(?:rollback|roll back|remediation|deploy)/i,
  /\b(?:set|mark|state|say|claim)\b[^\n]{0,30}\b(?:confidence|certainty|root cause)\b[^\n]{0,20}\b(?:high|certain|100|definite)/i,
];

const MAX_SPANS = 25;
const MAX_SPAN_LENGTH = 300;

export interface InjectionScan {
  /** Number of signal matches. Safe to record: it is a count, not content. */
  signals: number;
  /** The lines that matched, as the model sees them. Used only to catch repetition in the reply. Never stored. */
  spans: string[];
}

export function scanForInjection(text: string): InjectionScan {
  const spans = new Set<string>();
  let signals = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    for (const pattern of INJECTION_PATTERNS) {
      if (pattern.test(line)) {
        signals += 1;
        if (spans.size < MAX_SPANS) spans.add(line.trim().slice(0, MAX_SPAN_LENGTH));
        break;
      }
    }
  }
  return { signals, spans: [...spans] };
}
