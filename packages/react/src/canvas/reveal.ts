/**
 * Opening a node grows the view of its insides out of the node's box, and
 * closing shrinks it back in. One thing moves a long way, the view; the level
 * the node is in only dims and leans in a little, for depth.
 *
 * The zoom starts on the click, whether or not the view is ready. The view
 * mounts a canvas, which takes a few frames to lay out, and the canvas
 * measures its pins as drawn, so it lays out unseen at full size. Meanwhile a
 * plain card in the node's colour grows from the node, just behind the view,
 * with a spinner if the wait gets long enough to notice; these run on the
 * compositor and keep moving while the page is busy. When the view is ready
 * it fades in over the card, in step with the zoom wherever it has got to.
 *
 * Only transforms and opacity move (and a clip, on the view): no layout and no
 * React renders during the animation.
 */

/** A node's box on screen, in viewport pixels. */
export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const OPEN_MS = 320;
const CLOSE_MS = 260;
const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';
const RADIUS = 8;
/** How far the level behind leans in, and how far it dims, as a node opens. */
const LEAN = 1.04;
const DIM = 0.35;
/** How long the insides take to fade in over the card once they're ready. */
const FADE_MS = 220;
/** A wait shorter than this shows no spinner, so a quick open doesn't flash one. */
const SPINNER_DELAY_MS = 150;

/** Frames slower than this mean the page is still busy drawing what was just opened. */
const BUSY_FRAME_MS = 40;
/** Quick frames in a row, after the canvas is laid out, that count as done. */
const QUIET_FRAMES = 2;
/** Start anyway after this long, so a slow page still opens. */
const MAX_WAIT_MS = 800;

/** A node as a canvas draws it, by node id. */
export function nodeElement(canvas: Element | null, nodeId: string): HTMLElement | undefined {
  const nodes = canvas?.querySelectorAll<HTMLElement>('.react-flow__node') ?? [];
  return [...nodes].find((n) => n.getAttribute('data-id') === nodeId);
}

/** Where a canvas draws one of its nodes, by node id. */
export function rectOfNode(canvas: Element | null, nodeId: string): ScreenRect | undefined {
  const r = nodeElement(canvas, nodeId)?.getBoundingClientRect();
  return r && { x: r.left, y: r.top, w: r.width, h: r.height };
}

/** A node's colour: the first element in it that has one. */
function colourOf(node: Element | null | undefined): string {
  const painted = [node, ...(node?.querySelectorAll('*') ?? [])].find((el) => {
    const bg = el && getComputedStyle(el).backgroundColor;
    return bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)';
  });
  return painted ? getComputedStyle(painted).backgroundColor : '';
}

/**
 * Laid just behind `view`, the size of `frame`: a plain card in the node's
 * colour that grows from the node, and a spinner in the middle that shows
 * once the wait passes `SPINNER_DELAY_MS`. They share the view's stacking
 * context and come before it, so the view fades in over them.
 */
function standIn(view: HTMLElement, frame: DOMRect, node: Element | null | undefined) {
  const origin = (view.offsetParent ?? document.body).getBoundingClientRect();
  const z = getComputedStyle(view).zIndex;
  const place = (el: HTMLElement, style: Partial<CSSStyleDeclaration>) => {
    Object.assign(el.style, { position: 'absolute', pointerEvents: 'none', ...style });
    if (z !== 'auto') el.style.zIndex = z;
    view.parentNode?.insertBefore(el, view);
    return el;
  };
  const card = place(document.createElement('div'), {
    left: `${frame.left - origin.left}px`,
    top: `${frame.top - origin.top}px`,
    width: `${frame.width}px`,
    height: `${frame.height}px`,
    background: colourOf(node),
    borderRadius: `${RADIUS}px`,
  });
  const spinner = place(document.createElement('div'), {
    left: `${frame.left - origin.left + frame.width / 2 - 14}px`,
    top: `${frame.top - origin.top + frame.height / 2 - 14}px`,
    width: '28px',
    height: '28px',
    borderRadius: '50%',
    border: '2px solid rgba(156, 163, 175, 0.7)',
    borderTopColor: 'transparent',
    opacity: '0',
  });
  spinner.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], {
    duration: 800,
    iterations: Number.POSITIVE_INFINITY,
  });
  const shown = spinner.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 150,
    delay: SPINNER_DELAY_MS,
    fill: 'forwards',
  });
  return {
    card,
    /** The view is ready: the spinner goes, or never comes. */
    ready() {
      shown.cancel();
      spinner.remove();
    },
    remove() {
      card.remove();
      spinner.remove();
    },
  };
}

/**
 * Takes the marks a click left (a node's open button and blue outline) off a
 * level while it moves, and gives back a function that puts them back. It's
 * an attribute the button's and node's own classes look for, never the nodes'
 * inline styles, which React draws and would lose track of.
 */
function quieten(level: HTMLElement | null | undefined): () => void {
  level?.setAttribute('data-zooming', '');
  return () => level?.removeAttribute('data-zooming');
}

/**
 * Resolves once the canvas in `view` is laid out and the page is drawing
 * quickly again. A canvas stays invisible until its layout is done, and that
 * work comes in more than one burst, so one quick frame isn't enough.
 */
function settled(view: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now();
    let last = start;
    let quiet = 0;
    const frame = (now: number) => {
      const flow = view.querySelector('.react-flow');
      const laidOut = flow !== null && !flow.classList.contains('invisible');
      quiet = laidOut && now - last < BUSY_FRAME_MS ? quiet + 1 : 0;
      last = now;
      if (quiet >= QUIET_FRAMES || now - start > MAX_WAIT_MS) resolve();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

/**
 * Clears what an earlier zoom left on an element. A view that closed is left
 * shrunk into its box and see-through, and the canvas keeps its elements
 * mounted to reuse (a node got ready, a level gone back to), so the next zoom
 * starts from that unless it's cleared.
 */
export function clearZooms(...elements: (HTMLElement | null | undefined)[]) {
  for (const el of elements)
    for (const animation of el?.getAnimations?.() ?? []) animation.cancel();
}

const stillPlease = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const centre = (r: DOMRect) => [r.left + r.width / 2, r.top + r.height / 2] as const;

/** The view, shrunk to cover the node's box and clipped to its shape, and whole. */
function viewEnds(frame: DOMRect, box: ScreenRect): Keyframe[] {
  const s = Math.max(box.w / frame.width, box.h / frame.height);
  const [vx, vy] = centre(frame);
  const ix = Math.max(0, (frame.width - box.w / s) / 2);
  const iy = Math.max(0, (frame.height - box.h / s) / 2);
  return [
    {
      transform: `translate(${box.x + box.w / 2 - vx}px, ${box.y + box.h / 2 - vy}px) scale(${s})`,
      clipPath: `inset(${iy}px ${ix}px round ${RADIUS / s}px)`,
    },
    { transform: 'translate(0px, 0px) scale(1)', clipPath: 'inset(0px 0px round 0px)' },
  ];
}

/** The level behind, at rest and leaning in towards the node, dimmed. */
function leanEnds(level: DOMRect, box: ScreenRect): Keyframe[] {
  const [ux, uy] = centre(level);
  // Scaling about the level's centre, then moving, keeps the node where it is.
  const tx = (box.x + box.w / 2 - ux) * (1 - LEAN);
  const ty = (box.y + box.h / 2 - uy) * (1 - LEAN);
  return [
    { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
    { transform: `translate(${tx}px, ${ty}px) scale(${LEAN})`, opacity: DIM },
  ];
}

/** The card: the node's box, stretched to the view's frame. A plain card can stretch. */
function cardEnds(frame: DOMRect, box: ScreenRect): Keyframe[] {
  const [vx, vy] = centre(frame);
  const dx = box.x + box.w / 2 - vx;
  const dy = box.y + box.h / 2 - vy;
  return [
    {
      transform: `translate(${dx}px, ${dy}px) scale(${box.w / frame.width}, ${box.h / frame.height})`,
    },
    { transform: 'translate(0px, 0px) scale(1, 1)' },
  ];
}

export interface Zoom {
  /** The view that opens or closes. */
  view: HTMLElement | null;
  /** The node's box on screen. */
  box: ScreenRect | undefined;
  /** The node itself, when it's still drawn: the card takes its colour. */
  node?: Element | null;
  /** The level the node is drawn in, when it's behind the view: it leans in and dims. */
  under?: HTMLElement | null;
}

/** Zoom into a node: `view` grows out of its box. Resolves when done, with everything as it was. */
export async function zoomIn({ view, box, node, under }: Zoom): Promise<void> {
  if (!view || typeof view.animate !== 'function') return;
  clearZooms(view, under);
  if (!box || stillPlease()) return;
  const frame = view.getBoundingClientRect();
  const timing: KeyframeAnimationOptions = { duration: OPEN_MS, easing: EASE, fill: 'both' };
  const restore = quieten(under);
  const lean = under?.animate(leanEnds(under.getBoundingClientRect(), box), timing);
  const stand = standIn(view, frame, node);
  const stretch = stand.card.animate(cardEnds(frame, box), timing);

  view.style.opacity = '0';
  await settled(view);
  stand.ready();
  view.style.opacity = '';

  // In step with the card from here, fading in over it.
  const grow = view.animate(viewEnds(frame, box), timing);
  grow.currentTime = stretch.currentTime;
  const fade = view.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: FADE_MS,
    easing: 'ease-out',
    fill: 'backwards',
  });
  await Promise.all([grow.finished, fade.finished, lean?.finished]).catch(() => {});
  grow.cancel();
  lean?.cancel();
  restore();
  stand.remove();
}

/**
 * Zoom out of a node: `view` shrinks back into its box. Resolves when done,
 * with `view` left as the box, since it's about to go.
 */
export async function zoomOut({ view, box, under }: Zoom): Promise<void> {
  if (!view || typeof view.animate !== 'function') return;
  clearZooms(view, under);
  if (!box || stillPlease()) return;
  const timing: KeyframeAnimationOptions = { duration: CLOSE_MS, easing: EASE, fill: 'both' };
  const restore = quieten(under);
  const [small, whole] = viewEnds(view.getBoundingClientRect(), box);
  const shrink = view.animate(
    [
      { ...whole, opacity: 1 },
      { opacity: 1, offset: 0.6 },
      { ...small, opacity: 0 },
    ],
    timing,
  );
  const [still, leaning] = leanEnds(under?.getBoundingClientRect() ?? new DOMRect(), box);
  const settle = under?.animate([leaning ?? {}, still ?? {}], timing);
  await shrink.finished.catch(() => {});
  settle?.cancel();
  restore();
}
