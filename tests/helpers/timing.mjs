import assert from 'node:assert/strict';

const ms = (fn) => {
  const t = process.hrtime.bigint();
  try {
    fn();
  } catch {
    // a refusal is a fine answer: only the time matters here
  }
  return Number(process.hrtime.bigint() - t) / 1e6;
};

/**
 * Checks that `run(input)` stays linear: `make(n)` builds an input of about n bytes, and the
 * input twice as large must not cost much more than twice the time. A quadratic parser takes four
 * times longer, and seconds instead of milliseconds at these sizes. Short times are noise, so
 * the ratio only counts above `floorMs`; `budgetMs` bounds the large input in any case.
 */
export function assertLinear(label, make, run, { size = 512 * 1024, floorMs = 120, budgetMs = 2500 } = {}) {
  const small = make(size);
  const large = make(size * 2);
  ms(() => run(make(4096))); // warm up
  const a = Math.min(ms(() => run(small)), ms(() => run(small)));
  const b = Math.min(ms(() => run(large)), ms(() => run(large)));
  assert.ok(b < budgetMs, `${label}: ${Math.round(b)} ms for ${size * 2} bytes (budget ${budgetMs} ms)`);
  if (b > floorMs) assert.ok(b < a * 3 + floorMs, `${label}: ${Math.round(a)} ms then ${Math.round(b)} ms when the input doubles`);
}

/** A string of about n characters made of `piece` repeated. */
export const repeat = (piece, n) => piece.repeat(Math.max(1, Math.floor(n / piece.length)));
