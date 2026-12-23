// Phase 1D fingerprints encode paths in JavaScript's UTF-16 code-unit order.
export function compareCodeUnits(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function alphabetical(left: string, right: string): number {
  return left.localeCompare(right, 'en-US', { sensitivity: 'variant', caseFirst: 'lower' })
    || compareCodeUnits(left, right);
}
