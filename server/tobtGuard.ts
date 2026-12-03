// Reject stale or malformed approvals before writing an A-CDM update.
export function validateTobtApproval(current: number | null, predicted: number, expected?: number, previous?: number) {
  if (expected !== undefined && (!Number.isInteger(expected) || expected !== predicted)) throw new Error("TOBT changed. Review the new prediction before confirming.");
  if (previous !== undefined && (!Number.isInteger(previous) || previous !== current)) throw new Error("Current TOBT changed. Review it before confirming.");
}
