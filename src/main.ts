import '@fontsource-variable/big-shoulders-display';
import '@fontsource-variable/inter';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './style.css';
import Lenis from 'lenis';
import { startScene } from './scene';
import { startViewers, startChart, startMeter } from './media';
import { startMap } from './map';

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.classList.add('js');
if (reduced) document.documentElement.classList.add('reduced');

// weighted scroll: the page glides to a stop instead of jumping with the wheel
if (!reduced) {
  const lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.9, anchors: { offset: -72 } });
  (window as unknown as { __lenis: Lenis }).__lenis = lenis;
  const raf = (t: number) => { lenis.raf(t); requestAnimationFrame(raf); };
  requestAnimationFrame(raf);
}

startScene(reduced);
startViewers(reduced);
startChart(reduced);
startMeter();
startMap();

// sections settle in as you reach them
const io = new IntersectionObserver((es) => es.forEach((e) => {
  if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
}), { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
document.querySelectorAll('.camp, .role, .summit, .register section, .panorama').forEach((el) => io.observe(el));
// camp pennants and the summit flag go up once you've reached them
const flags = new IntersectionObserver((es) => es.forEach((e) => {
  if (e.isIntersecting) { e.target.classList.add('is-reached'); flags.unobserve(e.target); }
}), { rootMargin: '0px 0px -45% 0px' });
document.querySelectorAll('.camp, .summit').forEach((el) => flags.observe(el));

requestAnimationFrame(() => document.body.classList.add('is-ready'));
