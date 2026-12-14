// Update screen helpers: semantic version comparison and short release notes.

/** 1 if a > b, -1 if a < b, 0 if equal. Pre-release tags ("2.5.0-beta") sort before the release. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, pre = ''] = String(v || '').trim().replace(/^v/i, '').split('-', 2);
    return { nums: core.split('.').map((n) => parseInt(n, 10) || 0), pre };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length, 3); i++) {
    const d = (x.nums[i] || 0) - (y.nums[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre > y.pre ? 1 : -1;
}

/** Splits on separators that are not inside parentheses. */
function splitTopLevel(text: string, separators: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[') depth++;
    else if ((ch === ')' || ch === ']') && depth > 0) depth--;
    if (depth === 0) {
      const rest = text.slice(i);
      const m = separators.exec(rest);
      if (m && m.index === 0) {
        parts.push(cur);
        cur = '';
        i += m[0].length - 1;
        continue;
      }
    }
    cur += ch;
  }
  parts.push(cur);
  return parts;
}

/**
 * Release notes as at most `max` short bullets. Accepts notes already written as lines or bullets
 * ("- …", "• …"), or a single sentence such as "Kaona Files 2.4.5 : a (x, y), b, c." which is cut
 * on its top-level commas / semicolons after the "<App> <version> :" prefix.
 */
export function releaseNoteBullets(notes: string | undefined | null, max = 4): string[] {
  const text = String(notes || '').replace(/\r/g, '').trim();
  if (!text) return [];
  let items = text
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*•·–]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
  if (items.length <= 1) {
    const body = (items[0] || text).replace(/^[^:]{0,60}\b\d+\.\d+(?:\.\d+)?[^:]{0,20}:\s*/, '');
    items = splitTopLevel(body, /^(?:;\s*|,\s+)/);
  }
  return items
    .map((s) => s.trim().replace(/[.;,]\s*$/, ''))
    .filter(Boolean)
    .slice(0, max)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1));
}
