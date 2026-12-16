/** Display helpers shared by the console pages. Missing values render as an em dash. */

export const EMPTY_VALUE = "\u2014";

export function formatDateTime(value) {
  if (!value) return EMPTY_VALUE;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? EMPTY_VALUE : date.toLocaleString();
}

/** "12 min ago", "3 h ago", "5 d ago". Falls back to a full date after a week. */
export function formatRelative(value, now = Date.now()) {
  if (!value) return EMPTY_VALUE;
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return EMPTY_VALUE;
  const minutes = Math.round((now - then) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Date(value).toLocaleDateString();
}

/** Milliseconds as "45s", "18m" or "2h 5m". */
export function formatDuration(ms) {
  if (ms == null || Number.isNaN(ms) || ms < 0) return EMPTY_VALUE;
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))}s`;
  const totalMinutes = Math.round(ms / 60_000);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
}

export function shortSha(sha) {
  return sha ? sha.slice(0, 7) : EMPTY_VALUE;
}

export function firstLine(text) {
  if (!text) return EMPTY_VALUE;
  return text.split("\n")[0];
}

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Human label for a backend enum such as "IN_PROGRESS" or "super_admin". */
export function humanize(value) {
  if (!value) return EMPTY_VALUE;
  return String(value).replace(/[_-]+/g, " ").toLowerCase();
}
