import '@fontsource-variable/big-shoulders-display';
import '@fontsource-variable/inter';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './style.css';
import { startTopo } from './topo';
import { startRoute } from './route';
import { startViewers, startChart, startMeter } from './media';
import { startMap } from './map';

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.classList.add('js');
if (reduced) document.documentElement.classList.add('reduced');

const topo = startTopo(document.getElementById('topo') as HTMLCanvasElement, reduced);
const route = startRoute({
  reduced,
  onProgress: (y, p) => {
    topo.setScroll(y, p);
    // the air gets colder on the way up
    document.documentElement.style.setProperty('--alt', p.toFixed(3));
  },
});
startViewers(reduced);
startChart(reduced);
startMeter();
startMap(route.campLens);

// sections settle in as you reach them
const io = new IntersectionObserver((es) => es.forEach((e) => {
  if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
}), { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
document.querySelectorAll('.camp, .waypoint, .summit, .register section, .panorama').forEach((el) => io.observe(el));

document.getElementById('printCv')?.addEventListener('click', () => window.print());
requestAnimationFrame(() => document.body.classList.add('is-ready'));
