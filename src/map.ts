// Route log for the canyon floor: one quiet row per checkpoint. Number, name,
// when, and a thin depth bar ending where that checkpoint sits. Rows link back.
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function startMap() {
  const host = document.getElementById('mapCamps');
  if (!host) return;
  const camps = Array.from(document.querySelectorAll<HTMLElement>('main [data-camp]'));
  const MAXD = 2029;
  host.innerHTML = camps.map((c, i) => {
    const floor = i === camps.length - 1;
    const depth = Number((c.dataset.elevM || '0').replace(/,/g, ''));
    const name = floor ? 'Canyon floor' : c.dataset.camp || '';
    const when = floor ? 'everything, in one place' : c.querySelector('.camp__meta span:last-child')?.textContent?.trim() ?? '';
    const pct = Math.max(2, (depth / MAXD) * 100).toFixed(1);
    return `<a class="log__row${floor ? ' log__row--floor' : ''}" href="#${c.id}">
      <span class="log__n mono">${floor ? '▼' : String(i + 1).padStart(2, '0')}</span>
      <span class="log__name">${esc(name)}<em class="mono">${esc(when)}</em></span>
      <span class="log__bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
      <span class="log__d mono">−${c.dataset.elevM} m</span>
    </a>`;
  }).join('');
}
