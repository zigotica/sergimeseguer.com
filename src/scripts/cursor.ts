const INITIALIZED_KEY = '__siteCursorInitialized';

type CursorState = {
  destroy: () => void;
};

type CursorDocument = Document & {
  [INITIALIZED_KEY]?: CursorState;
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

function randomShape(n: number): number[][] {
  const cx = 24;
  const cy = 24;
  const r = 20;
  const points: number[][] = [];

  for (let i = 0; i < n; i++) {
    const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
    const jitter = 0.55 + Math.random() * 0.45;
    points.push([
      cx + Math.cos(angle) * r * jitter,
      cy + Math.sin(angle) * r * jitter,
    ]);
  }

  return points;
}

function resample(poly: number[][], n: number): number[][] {
  const lengths = poly.map((point, index) => {
    const next = poly[(index + 1) % poly.length];
    return Math.hypot(next[0] - point[0], next[1] - point[1]);
  });
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const step = total / n;
  const points: number[][] = [];

  for (let i = 0; i < n; i++) {
    let distance = i * step;
    let segment = 0;
    let segmentT = 0;

    for (let j = 0; j < poly.length; j++) {
      if (distance <= lengths[j] + 1e-9) {
        segment = j;
        segmentT = distance / (lengths[j] || 1);
        break;
      }
      distance -= lengths[j];
    }

    const start = poly[segment];
    const end = poly[(segment + 1) % poly.length];
    points.push([
      lerp(start[0], end[0], segmentT),
      lerp(start[1], end[1], segmentT),
    ]);
  }

  return points;
}

function getInteractiveElement(target: EventTarget | null): Element | null {
  return target instanceof Element
    ? target.closest('a, button, [role="button"]')
    : null;
}

export function destroyCursor(): void {
  const documentWithState = document as CursorDocument;
  documentWithState[INITIALIZED_KEY]?.destroy();
}

export function initCursor(): void {
  const documentWithState = document as CursorDocument;
  if (documentWithState[INITIALIZED_KEY]) return;

  const cursor = document.querySelector<HTMLElement>('[data-cursor]');
  if (!cursor) return;

  const ring = cursor.querySelector<HTMLElement>('[data-cursor-ring]');
  const poly = cursor.querySelector<SVGPolygonElement>('[data-cursor-polygon]');
  const hairlineX = cursor.querySelector<HTMLElement>('[data-cursor-hairline-x]');
  const hairlineY = cursor.querySelector<HTMLElement>('[data-cursor-hairline-y]');
  if (!ring || !poly || !hairlineX || !hairlineY) return;

  // Keep narrowed DOM refs for event and animation closures.
  const cursorRing = ring;
  const cursorPoly = poly;
  const cursorHairlineX = hairlineX;
  const cursorHairlineY = hairlineY;

  const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const prefersReducedMotion = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

  if (isTouchDevice || prefersReducedMotion) {
    cursorRing.style.display = 'none';
    cursorPoly.style.display = 'none';
    cursorHairlineX.style.display = 'none';
    cursorHairlineY.style.display = 'none';
    return;
  }

  const heroTarget = document.querySelector<HTMLElement>('[data-cursor-target]');
  document.body.classList.add('has-custom-cursor');

  let mx = 0;
  let my = 0;
  let rx = 0;
  let ry = 0;
  let morphT = 0;
  let animationFrame: number | undefined;
  let destroyed = false;

  const MAX_PTS = 9;
  let fromShape = resample(randomShape(8), MAX_PTS);
  let toShape = resample(randomShape(5), MAX_PTS);

  const onMousemove = (event: MouseEvent): void => {
    mx = event.clientX;
    my = event.clientY;
    cursorHairlineX.style.setProperty('--cursor-y', `${my}px`);
    cursorHairlineY.style.setProperty('--cursor-x', `${mx}px`);
  };

  const onPointerover = (event: PointerEvent): void => {
    const current = getInteractiveElement(event.target);
    const previous = getInteractiveElement(event.relatedTarget);
    if (current && current !== previous) cursorRing.classList.add('is-hovering');
  };

  const onPointerout = (event: PointerEvent): void => {
    const current = getInteractiveElement(event.target);
    const next = getInteractiveElement(event.relatedTarget);
    if (current && current !== next) cursorRing.classList.remove('is-hovering');
  };

  const onHeroEnter = (): void => document.body.classList.add('cursor-targeting');
  const onHeroLeave = (): void => document.body.classList.remove('cursor-targeting');

  function scheduleAnim(): void {
    if (destroyed || document.hidden || animationFrame !== undefined) return;
    animationFrame = requestAnimationFrame(animRing);
  }

  function animRing(): void {
    animationFrame = undefined;
    if (destroyed || document.hidden) return;

    const dx = mx - rx;
    const dy = my - ry;
    if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
      rx += dx * 0.12;
      ry += dy * 0.12;
      cursorRing.style.setProperty('--cursor-x', `${rx.toFixed(1)}px`);
      cursorRing.style.setProperty('--cursor-y', `${ry.toFixed(1)}px`);
    }

    morphT += 0.007;
    if (morphT >= 1) {
      morphT = 0;
      fromShape = toShape;
      const nextN = 3 + Math.floor(Math.random() * 7);
      toShape = resample(randomShape(nextN), MAX_PTS);
    }

    const et = easeInOut(morphT);
    let points = '';
    for (let i = 0; i < MAX_PTS; i++) {
      if (i > 0) points += ' ';
      points += `${lerp(fromShape[i][0], toShape[i][0], et).toFixed(2)},${lerp(fromShape[i][1], toShape[i][1], et).toFixed(2)}`;
    }
    cursorPoly.setAttribute('points', points);
    scheduleAnim();
  }

  const onVisibilityChange = (): void => {
    if (document.hidden) {
      if (animationFrame !== undefined) {
        cancelAnimationFrame(animationFrame);
        animationFrame = undefined;
      }
    } else {
      scheduleAnim();
    }
  };

  const destroy = (): void => {
    destroyed = true;
    if (animationFrame !== undefined) cancelAnimationFrame(animationFrame);
    document.removeEventListener('mousemove', onMousemove);
    document.removeEventListener('pointerover', onPointerover);
    document.removeEventListener('pointerout', onPointerout);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    heroTarget?.removeEventListener('mouseenter', onHeroEnter);
    heroTarget?.removeEventListener('mouseleave', onHeroLeave);
    document.body.classList.remove('has-custom-cursor', 'cursor-targeting');
    delete documentWithState[INITIALIZED_KEY];
  };

  documentWithState[INITIALIZED_KEY] = { destroy };
  document.addEventListener('mousemove', onMousemove, { passive: true });
  document.addEventListener('pointerover', onPointerover, { passive: true });
  document.addEventListener('pointerout', onPointerout, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);
  heroTarget?.addEventListener('mouseenter', onHeroEnter, { passive: true });
  heroTarget?.addEventListener('mouseleave', onHeroLeave, { passive: true });
  scheduleAnim();
}
