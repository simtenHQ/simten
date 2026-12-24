import { expect, type Page, test } from '@playwright/test';

/**
 * Wiring by dragging between pins: a drag can start a little off a pin and
 * land a little off one, and the pin it will snap to is shown.
 */

const canvas = (page: Page) => page.locator('#test-wiring');
const pin = (page: Page, node: string, handle: string) =>
  canvas(page).locator(
    `.react-flow__node[data-id="${node}"] .react-flow__handle[data-handleid="${handle}"]`,
  );

async function centre(page: Page, node: string, handle: string) {
  const box = await pin(page, node, handle).boundingBox();
  if (!box) throw new Error(`no pin ${node}:${handle}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Drag from `from` to `to`, `steps` moves in between, without letting go. */
async function dragTo(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 12,
) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  // At the foot of the page: in view, so the pointer can reach its pins.
  await canvas(page).scrollIntoViewIfNeeded();
  await expect(pin(page, 'b', 'out-out')).toBeVisible({ timeout: 10_000 });
});

test('a drag starting 10px off a pin and dropped 20px off another makes the wire', async ({
  page,
}) => {
  const from = await centre(page, 'b', 'out-out');
  const to = await centre(page, 'n1', 'in-b');
  await dragTo(page, { x: from.x + 10, y: from.y }, { x: to.x - 20, y: to.y + 10 });
  await page.mouse.up();
  await expect(page.getByTestId('wired')).toHaveText('b.out -> n1.b');
});

test('while dragging, the pin the wire will snap to rings, and it clears after', async ({
  page,
}) => {
  const from = await centre(page, 'b', 'out-out');
  const to = await centre(page, 'n1', 'in-b');
  await dragTo(page, from, { x: to.x - 15, y: to.y });
  // The class itself: our own style names contain the word too.
  const snapping = () =>
    pin(page, 'n1', 'in-b').evaluate((p) => p.classList.contains('connectingto'));
  await expect.poll(snapping).toBe(true);
  await page.mouse.up();
  await expect.poll(snapping).toBe(false);
});
