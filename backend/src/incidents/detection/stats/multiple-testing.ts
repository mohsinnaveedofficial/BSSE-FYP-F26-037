/**
 * Holm-Bonferroni step-down adjusted p-values. Controls the family-wise error
 * rate at alpha for any dependence between the tests, and is uniformly more
 * powerful than plain Bonferroni. Returned values are in the input order.
 */
export function holmAdjust(pValues: number[]): number[] {
  const m = pValues.length;
  const order = pValues
    .map((p, i) => ({ p, i }))
    .sort((a, b) => a.p - b.p);
  const adjusted = new Array<number>(m);
  let running = 0;
  order.forEach(({ p, i }, rank) => {
    const value = Math.min(1, (m - rank) * p);
    running = Math.max(running, value);
    adjusted[i] = running;
  });
  return adjusted;
}
