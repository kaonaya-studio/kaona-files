// Page-wide helper: a range input gets --fill (its value as a percentage) for the filled track.
function setFill(input: HTMLInputElement): void {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const pct = max > min ? ((Number(input.value) - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--fill', `${Math.max(0, Math.min(100, pct))}%`);
}

export function installUiPolish(root: Document = document): void {
  const adopt = () => {
    root.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach(setFill);
  };
  new MutationObserver(adopt).observe(root.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['value', 'min', 'max'],
  });
  root.addEventListener(
    'input',
    (e) => {
      const t = e.target as HTMLInputElement | null;
      if (t && t.type === 'range') setFill(t);
    },
    true
  );
  adopt();
}
