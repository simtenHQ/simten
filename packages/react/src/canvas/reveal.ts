/**
 * Opening a part grows the view of its insides out of the part's box, and
 * closing shrinks it back in. One thing moves a long way, the view; the level
 * the part is in only dims and leans in a little, for depth.
 *
 * The view mounts a canvas, which takes a few frames to lay out, and the
 * canvas measures its pins as drawn, so it lays out unseen at full size while
 * the zoom is already under way: the level behind leans in, or, opening from
 * the page's own canvas, a plain card in the part's colours grows from it.
 * Those run on the compositor and keep moving while the page is busy. When
 * the view is ready it joins the zoom where it has got to.
 *
 * Only transforms and opacity move (and a clip, on the view): no layout and no
 * React renders during the animation.
 */

/** A part's box on screen, in viewport pixels. */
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
/** How far the level behind leans in, and how far it dims, as a part opens. */
const LEAN = 1.04;
const DIM = 0.35;
/** How long the insides take to fade in when they're ready after the zoom has begun. */
const JOIN_FADE_MS = 140;

/** Frames slower than this mean the page is still busy drawing what was just opened. */
const BUSY_FRAME_MS = 40;
/** Quick frames in a row, after the canvas is laid out, that count as done. */
const QUIET_FRAMES = 2;
/** Start anyway after this long, so a slow page still opens. */
const MAX_WAIT_MS = 800;

function partElement(canvas: Element | null, nodeId: string): HTMLElement | undefined {
  const nodes = canvas?.querySelectorAll<HTMLElement>('.react-flow__node') ?? [];
  return [...nodes].find((n) => n.getAttribute('data-id') === nodeId);
}

/** Where a canvas draws one of its parts, by node id. */
export function rectOfPart(canvas: Element | null, nodeId: string): ScreenRect | undefined {
  const r = partElement(canvas, nodeId)?.getBoundingClientRect();
  return r && { x: r.left, y: r.top, w: r.width, h: r.height };
}

/**
 * A plain card in a part's colours, the size of `frame`, to grow from the
 * part while the view opening from it is laid out. Remove it when done.
 */
export function cardFor(canvas: Element | null, nodeId: string, frame: DOMRect): HTMLElement {
  // The part's colour: the first element in it that has one.
  const part = partElement(canvas, nodeId);
  const painted = [part, ...(part?.querySelectorAll('*') ?? [])].find((el) => {
    const bg = el && getComputedStyle(el).backgroundColor;
    return bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)';
  });
  const look = painted ? getComputedStyle(painted) : null;
  const card = document.createElement('div');
  Object.assign(card.style, {
    position: 'fixed',
    left: `${frame.left}px`,
    top: `${frame.top}px`,
    width: `${frame.width}px`,
    height: `${frame.height}px`,
    background: look?.backgroundColor ?? '',
    borderRadius: `${RADIUS}px`,
    zIndex: '50',
    pointerEvents: 'none',
  });
  document.body.appendChild(card);
  return card;
}

/**
 * Takes the marks a click left (a part's open button and blue outline) off a
 * level while it moves, and gives back a function that puts them back. It's
 * an attribute and a stylesheet rule (`embed.css`), never the parts' own
 * styles, which React draws and would lose track of.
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

const stillPlease = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const centre = (r: DOMRect) => [r.left + r.width / 2, r.top + r.height / 2] as const;

/** The view, shrunk to cover the part's box and clipped to its shape, and whole. */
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

/** The level behind, at rest and leaning in towards the part, dimmed. */
function leanEnds(level: DOMRect, box: ScreenRect): Keyframe[] {
  const [ux, uy] = centre(level);
  // Scaling about the level's centre, then moving, keeps the part where it is.
  const tx = (box.x + box.w / 2 - ux) * (1 - LEAN);
  const ty = (box.y + box.h / 2 - uy) * (1 - LEAN);
  return [
    { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
    { transform: `translate(${tx}px, ${ty}px) scale(${LEAN})`, opacity: DIM },
  ];
}

/** The card: the part's box, stretched to the view's frame. A plain card can stretch. */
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
  /** The part's box on screen. */
  box: ScreenRect | undefined;
  /** The level the part is drawn in, when it's behind the view: it leans in and dims. */
  under?: HTMLElement | null;
  /** Opening from elsewhere, a card to grow from the part while the view is laid out (`cardFor`). */
  card?: HTMLElement | null;
  /** Shown while the view is still being laid out, if that takes long enough to notice. */
  waiting?: HTMLElement | null;
}

/** Zoom into a part: `view` grows out of its box. Resolves when done, with everything as it was. */
export async function zoomIn({ view, box, under, card, waiting }: Zoom): Promise<void> {
  if (!view || !box || stillPlease() || typeof view.animate !== 'function') {
    card?.remove();
    return;
  }
  const frame = view.getBoundingClientRect();
  const timing: KeyframeAnimationOptions = { duration: OPEN_MS, easing: EASE, fill: 'both' };
  const restore = quieten(under);
  const lean = under?.animate(leanEnds(under.getBoundingClientRect(), box), timing);
  const stretch = card?.animate(cardEnds(frame, box), timing);
  const lead = stretch ?? lean;

  view.style.opacity = '0';
  waiting?.setAttribute('data-waiting', '');
  await settled(view);
  waiting?.removeAttribute('data-waiting');
  view.style.opacity = '';

  // In step with the zoom from here, fading in over what's already moving.
  const grow = view.animate(viewEnds(frame, box), timing);
  grow.currentTime = lead?.currentTime ?? 0;
  view.animate([{ opacity: 0 }, { opacity: 1 }], { duration: JOIN_FADE_MS, easing: 'ease-out' });
  await Promise.all([grow.finished, lean?.finished, stretch?.finished]).catch(() => {});
  grow.cancel();
  lean?.cancel();
  restore();
  card?.remove();
}

/**
 * Zoom out of a part: `view` shrinks back into its box. Resolves when done,
 * with `view` left as the box, since it's about to go.
 */
export async function zoomOut({ view, box, under }: Zoom): Promise<void> {
  if (!view || !box || stillPlease() || typeof view.animate !== 'function') return;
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
