// Page transitions. Adapters run leave() while the next page loads.
import { gsap } from 'gsap';
import { ease, prefersReducedMotion } from './env';

export type Transition = {
  leave: (curtain: HTMLElement) => Promise<unknown> | gsap.core.Animation;
  enter: (curtain: HTMLElement) => Promise<unknown> | gsap.core.Animation;
};

let current: Transition = {
  leave: (c) =>
    gsap
      .timeline()
      .set(c, { autoAlpha: 1 })
      .fromTo(
        c.querySelector('.curtain__panel'),
        { yPercent: 100 },
        { yPercent: 0, duration: 0.18, ease: ease.inOut }
      ),
  enter: (c) =>
    gsap
      .timeline()
      .to(c.querySelector('.curtain__panel'), {
        yPercent: -100,
        duration: 0.22,
        ease: ease.inOut,
      })
      .set(c, { autoAlpha: 0 }),
};

const reduced: Transition = {
  leave: (c) =>
    gsap
      .timeline()
      .set(c, { autoAlpha: 1 })
      .fromTo(c, { opacity: 0 }, { opacity: 1, duration: 0.18 }),
  enter: (c) => gsap.to(c, { autoAlpha: 0, duration: 0.18 }),
};

export const setTransition = (t: Transition) => {
  current = t;
};
const pick = () => (prefersReducedMotion() ? reduced : current);
const curtain = () => document.getElementById('curtain') as HTMLElement;

export const playLeave = () => {
  const c = curtain();
  if (!c) return Promise.resolve();
  return Promise.resolve(pick().leave(c));
};
export const playEnter = () => {
  const c = curtain();
  if (!c) return Promise.resolve();
  return Promise.resolve(pick().enter(c));
};
