// No automatic network request during the first 5 minutes after launch.
// Only the user's own actions (the "Check for updates" button) may reach the network sooner.
export const AUTO_UPDATE_CHECK_DELAY_MS = 5 * 60 * 1000;

/** Runs `check` once, no earlier than AUTO_UPDATE_CHECK_DELAY_MS from now. Returns a cancel function. */
export function scheduleAutoUpdateCheck(
  check: () => void,
  setTimer: (fn: () => void, ms: number) => unknown = (fn, ms) => setTimeout(fn, ms),
  clearTimer: (id: unknown) => void = (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
): () => void {
  const id = setTimer(check, AUTO_UPDATE_CHECK_DELAY_MS);
  return () => clearTimer(id);
}
