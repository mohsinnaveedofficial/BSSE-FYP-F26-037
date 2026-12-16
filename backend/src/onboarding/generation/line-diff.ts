const MAX_CELLS = 4_000_000;
const CONTEXT_LINES = 3;

type Op = { kind: ' ' | '-' | '+'; line: string };

/**
 * Line diff in unified style, with up to three lines of context around each
 * change. Returns an empty string when the texts are equal.
 */
export function unifiedDiff(
  oldText: string,
  newText: string,
  oldLabel: string,
  newLabel: string,
): string {
  if (oldText === newText) {
    return '';
  }
  const a = oldText.split('\n');
  const b = newText.split('\n');
  const header = `--- ${oldLabel}\n+++ ${newLabel}`;
  if (a.length * b.length > MAX_CELLS) {
    return `${header}\n(diff omitted: the file is too large to compare line by line)`;
  }

  // suffix[i][j] = LCS length of a[i..] and b[j..], flattened.
  const width = b.length + 1;
  const suffix = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      suffix[i * width + j] =
        a[i] === b[j]
          ? suffix[(i + 1) * width + j + 1] + 1
          : Math.max(suffix[(i + 1) * width + j], suffix[i * width + j + 1]);
    }
  }

  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      ops.push({ kind: ' ', line: a[i] });
      i++;
      j++;
    } else if (
      j >= b.length ||
      (i < a.length && suffix[(i + 1) * width + j] >= suffix[i * width + j + 1])
    ) {
      ops.push({ kind: '-', line: a[i] });
      i++;
    } else {
      ops.push({ kind: '+', line: b[j] });
      j++;
    }
  }

  const changed = ops.map((op) => op.kind !== ' ');
  const keep = ops.map(() => false);
  changed.forEach((isChanged, index) => {
    if (!isChanged) {
      return;
    }
    for (
      let k = Math.max(0, index - CONTEXT_LINES);
      k <= Math.min(ops.length - 1, index + CONTEXT_LINES);
      k++
    ) {
      keep[k] = true;
    }
  });

  const out: string[] = [header];
  let gap = false;
  ops.forEach((op, index) => {
    if (!keep[index]) {
      gap = true;
      return;
    }
    if (gap) {
      out.push('...');
      gap = false;
    }
    out.push(`${op.kind}${op.line}`);
  });
  return out.join('\n');
}
