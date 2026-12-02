// Fixed elevation rail: where you are on the route, camp ticks to jump,
// j / k between camps. Eased so it never snaps ahead of the page.
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

export function startNav(reduced: boolean) {
  const hero = document.getElementById('hero')!;
  const camps = Array.from(document.querySelectorAll<HTMLElement>('main [data-camp]'));
  const elev = camps.map((c) => Number((c.dataset.elevM || '0').replace(/,/g, '')));
  const ticks = document.getElementById('profileTicks')!;
  const fill = document.getElementById('profileFill')!;
  const name = document.getElementById('profileName')!;
  const alti = document.getElementById('alti')!;
  const n = camps.length;

  camps.forEach((c, i) => {
    const a = document.createElement('a');
    a.href = `#${c.id}`;
    a.className = 'tick';
    a.style.left = `${((i + 1) / n) * 100}%`;
    const label = c.id === 'summit' ? 'Summit' : `Camp ${String(i + 1).padStart(2, '0')}`;
    a.setAttribute('aria-label', `${label}: ${c.dataset.camp}, ${c.dataset.elevM} metres`);
    a.innerHTML = `<span class="tick__tip mono">${label} · ${c.dataset.camp}</span>`;
    ticks.appendChild(a);
  });

  let target = 0, shown = 0, raf = 0;
  const tops = () => camps.map((c) => c.getBoundingClientRect().top + window.scrollY);

  function read() {
    const y = window.scrollY + window.innerHeight * 0.5;
    const ts = tops();
    const heroEnd = hero.offsetTop + hero.offsetHeight - window.innerHeight * 0.5;
    // position in "camp units": 0 = base camp (hero end), i+1 = at camp i
    if (y <= heroEnd) target = 0;
    else if (y < ts[0]) target = (y - heroEnd) / Math.max(1, ts[0] - heroEnd);
    else {
      let i = 0;
      while (i < n - 1 && y >= ts[i + 1]) i++;
      target = i === n - 1 ? n : i + 1 + (y - ts[i]) / Math.max(1, ts[i + 1] - ts[i]);
    }
    target = Math.min(n, target);
    document.body.classList.toggle('is-climbing', window.scrollY > hero.offsetTop + hero.offsetHeight - window.innerHeight * 0.6);
    if (reduced) { shown = target; paint(); return; }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function tick() {
    raf = 0;
    const d = target - shown;
    shown = Math.abs(d) < 0.002 ? target : shown + d * 0.1;
    paint();
    if (shown !== target) raf = requestAnimationFrame(tick);
  }
  function paint() {
    fill.style.transform = `scaleX(${(shown / n).toFixed(4)})`;
    const i = Math.floor(shown);
    const e = i <= 0 ? shown * elev[0] : i >= n ? elev[n - 1] : elev[i - 1] + (elev[i] - elev[i - 1]) * (shown - i);
    alti.textContent = fmt(e);
    const cur = Math.min(n, Math.floor(shown + 0.02));
    name.textContent = cur <= 0 ? 'Base camp' : camps[cur - 1].id === 'summit' ? 'Summit' : `Camp ${String(cur).padStart(2, '0')} · ${camps[cur - 1].dataset.camp}`;
    Array.from(ticks.children).forEach((t, k) => t.classList.toggle('is-reached', k < cur));
  }

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== 'j' && e.key !== 'k')) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const y = window.scrollY + 8;
    const ts = tops().map((t) => t - 72);
    const behavior = reduced ? 'auto' : 'smooth';
    if (e.key === 'j') {
      const next = ts.find((t) => t > y);
      if (next !== undefined) window.scrollTo({ top: next, behavior });
    } else {
      const prev = ts.filter((t) => t < y - 20).pop();
      window.scrollTo({ top: prev ?? 0, behavior });
    }
  });
  window.addEventListener('scroll', read, { passive: true });
  window.addEventListener('resize', read);
  read();
}
