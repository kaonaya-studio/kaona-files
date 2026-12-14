/** Choices for the exact-duplicates finder: which copy of each group stays. */

export interface DupFile {
  /** Given by the main process: a file is named by it when asking to remove it. */
  id: number;
  path: string;
  size: number;
  mtimeMs: number;
}

export interface DupGroup {
  size: number;
  hash: string;
  wasted: number;
  files: DupFile[];
}

export type KeepRule = 'oldest' | 'newest' | 'shortest';

/** The path kept in a group under a rule (ties: the first in path order). */
export function keptBy(group: DupGroup, rule: KeepRule): string {
  const files = [...group.files].sort((a, b) => a.path.localeCompare(b.path));
  let best = files[0];
  for (const f of files) {
    if (rule === 'oldest' && f.mtimeMs < best.mtimeMs) best = f;
    else if (rule === 'newest' && f.mtimeMs > best.mtimeMs) best = f;
    else if (rule === 'shortest' && (f.path.length < best.path.length || (f.path.length === best.path.length && f.path < best.path)))
      best = f;
  }
  return best.path;
}

/** Marks every copy except the kept one, for each group. */
export function selectionFor(groups: DupGroup[], rule: KeepRule): Set<string> {
  const out = new Set<string>();
  for (const g of groups) {
    const keep = keptBy(g, rule);
    for (const f of g.files) if (f.path !== keep) out.add(f.path);
  }
  return out;
}

/**
 * Toggles one file. A group never loses its last copy: when all would be marked,
 * the toggle is refused (returns the same set).
 */
export function toggleFile(selection: Set<string>, group: DupGroup, filePath: string): Set<string> {
  const next = new Set(selection);
  if (next.has(filePath)) {
    next.delete(filePath);
    return next;
  }
  const marked = group.files.filter((f) => next.has(f.path)).length;
  if (marked >= group.files.length - 1) return selection;
  next.add(filePath);
  return next;
}

/** What to send to the Recycle Bin: one kept file and the others, per group (identifiers). */
export function trashPlan(groups: DupGroup[], selection: Set<string>): Array<{ keep: number; remove: number[] }> {
  const plan: Array<{ keep: number; remove: number[] }> = [];
  for (const g of groups) {
    const remove = g.files.filter((f) => selection.has(f.path)).map((f) => f.id);
    const keep = g.files.find((f) => !selection.has(f.path));
    if (remove.length && keep) plan.push({ keep: keep.id, remove });
  }
  return plan;
}

export function freedBytes(groups: DupGroup[], selection: Set<string>): number {
  let n = 0;
  for (const g of groups) for (const f of g.files) if (selection.has(f.path)) n += f.size;
  return n;
}
