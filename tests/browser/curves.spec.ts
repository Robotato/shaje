import { expect, test, type Page } from '@playwright/test';
import { downloaded, expectReady, openShaje, playingPitch, setText } from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await openShaje(page);
  await setText(page, 'We were all away.');
  await plotOf(page).scrollIntoViewIfNeeded();
});

const plotOf = (page: Page) => page.getByRole('group', { name: /curve\. / });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

type Curves = Record<string, Partial<Record<string, [number, number][]>>>;
interface SavedLine {
  edits: Curves;
}
async function savedLine(page: Page): Promise<SavedLine> {
  const file = JSON.parse((await downloaded(page, 'Save')).bytes.toString());
  return file.nodes.n0001;
}

/** The plot's place on screen, and the height of its zero line and top value. */
async function layoutOf(page: Page) {
  const box = (await plotOf(page).boundingBox())!;
  const heights = await plotOf(page).evaluate(plot => [...plot.querySelectorAll('.grid, .zero')].map(line => Number(line.getAttribute('y1'))));
  return { box, top: box.y + heights[0], zero: box.y + heights[2] };
}

test('what is drawn is what is stored, and it is heard', async ({ page }) => {
  const before = await downloaded(page, 'Download WAV');
  await button(page, 'Draw').click();
  await plotOf(page).scrollIntoViewIfNeeded();
  const { box, top, zero } = await layoutOf(page);
  const pitchAt = (across: number) => 8 * Math.sin(across * 7); // semitones, for 0 to 1 across the plot
  const place = (across: number) => [box.x + across * box.width, zero - (pitchAt(across) / 12) * (zero - top)] as const;
  await page.mouse.move(...place(0.1));
  await page.mouse.down();
  for (let i = 1; i <= 60; i++) await page.mouse.move(...place(0.1 + (0.5 * i) / 60));
  await page.mouse.up();

  // Find where each syllable is on screen from the lines at their edges, then compare the stored points with the pen.
  const { edits } = await savedLine(page);
  const edges = await plotOf(page).evaluate(plot => [...plot.querySelectorAll('.syllable-edge, .word-edge')].map(line => Number(line.getAttribute('x1'))));
  const places = [...new Set(edges)].sort((a, b) => a - b);
  let compared = 0;
  Object.values(edits).forEach(({ pitch }, i) => {
    for (const [position, offset] of pitch!) {
      const across = (places[i] + position * (places[i + 1] - places[i])) / box.width;
      if (across < 0.12 || across > 0.58) continue; // outside the stroke
      compared++;
      expect(Math.abs(offset - pitchAt(across))).toBeLessThan(0.5); // one 10 ms step at the steepest part
    }
  });
  expect(compared).toBeGreaterThan(30);
  expect((await downloaded(page, 'Download WAV')).bytes.equals(before.bytes)).toBe(false);

  await button(page, 'Undo').click(); // one stroke is one step
  expect((await savedLine(page)).edits).toEqual({});
  expect((await downloaded(page, 'Download WAV')).bytes.equals(before.bytes)).toBe(true);
});

test('drawing is heard while the line plays', async ({ page }) => {
  await page.getByRole('slider', { name: 'Melody' }).fill('0');
  await page.getByRole('checkbox', { name: 'Loop' }).check();
  await button(page, 'Draw').click();
  await button(page, 'Play').click();
  await page.waitForTimeout(500);
  await plotOf(page).scrollIntoViewIfNeeded();
  const { box, top, zero } = await layoutOf(page);
  const sevenUp = zero - (7 / 12) * (zero - top);
  await page.mouse.move(box.x + 2, sevenUp);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 2, sevenUp, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(Math.abs((await playingPitch(page)) - 175 * 2 ** (7 / 12))).toBeLessThan(12);
});

test('shifting moves one syllable of the chosen curve and keeps its shape', async ({ page }) => {
  const { box, top, zero } = await layoutOf(page);
  const drag = async (from: number, to: number) => {
    await page.mouse.move(box.x + box.width * 0.5, from);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, (from + to) / 2);
    await page.mouse.move(box.x + box.width * 0.7, to); // sideways movement does not matter
    await page.mouse.up();
  };
  await button(page, 'Weight').click();
  await drag(zero, zero - (zero - top) / 2);
  const { edits } = await savedLine(page);
  expect(Object.values(edits)).toHaveLength(1);
  expect(Object.values(edits)[0]).toEqual({ weight: [[0, expect.closeTo(0.3, 1)]] });
  await expect(page.locator('.curve-readout')).toContainText(/weight \+(29|30|31)\. The voice is overfull here/);
  await drag(zero, zero - 500);
  expect(Object.values((await savedLine(page)).edits)[0]).toEqual({ weight: [[0, 0.6]] });
  await button(page, 'Clear weight here').click();
  expect((await savedLine(page)).edits).toEqual({});
});

test('a tap selects without editing, and the row follows', async ({ page }) => {
  for (const mode of ['Draw', 'Syllable shift']) {
    await button(page, mode).click();
    const { box, top } = await layoutOf(page);
    await page.mouse.click(box.x + box.width * (mode === 'Draw' ? 0.08 : 0.3), top + 20);
    await expect(button(page, 'Undo')).toBeEnabled(); // from setting the text, not from this
    expect((await savedLine(page)).edits).toEqual({});
  }
  await expect(page.getByRole('button', { name: /^We, syllable/ })).toHaveAttribute('aria-pressed', 'false');
});

test('the keyboard can do it too', async ({ page }) => {
  await plotOf(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: /^were, syllable/ })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  expect(Object.values((await savedLine(page)).edits)).toEqual([{ pitch: [[0, 1]] }]);
});

test('zooming, scrolling and following playback', async ({ page }) => {
  const scroll = page.getByRole('slider', { name: 'Scroll along the line' });
  await expect(scroll).toBeDisabled();
  for (let i = 0; i < 3; i++) await button(page, 'Zoom in').click();
  await expect(scroll).toBeEnabled();
  await scroll.fill('0');
  await button(page, 'Play').click();
  await expect.poll(async () => Number(await scroll.inputValue()), { timeout: 5000 }).toBeGreaterThan(0.2);
  await button(page, 'Stop').click();

  await page.getByRole('checkbox', { name: 'Follow playback' }).uncheck();
  await scroll.fill('0');
  await button(page, 'Play').click();
  await page.waitForTimeout(1000);
  await expect(scroll).toHaveValue('0');
  await page.reload();
  await expectReady(page);
  await expect(page.getByRole('checkbox', { name: 'Follow playback' })).not.toBeChecked();
});

test('pinching the trackpad zooms, and plain scrolling still moves the page', async ({ page, isMobile }) => {
  test.skip(isMobile, 'phones have no wheel');
  const { box, zero } = await layoutOf(page);
  await page.mouse.move(box.x + box.width / 2, zero);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await expect(button(page, 'Whole line')).toBeEnabled();
  await button(page, 'Whole line').click();
  await page.evaluate(() => scrollTo(0, 0));
  const plot = (await plotOf(page).boundingBox())!;
  await page.mouse.move(plot.x + plot.width / 2, Math.min(plot.y + 40, page.viewportSize()!.height - 5));
  await page.mouse.wheel(0, 150);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
});

test.describe('fingers', () => {
  test.skip(({ isMobile }) => !isMobile, 'needs a touch screen');

  /** Real touches, which Playwright only offers through the browser's debugging protocol. */
  async function touchscreen(page: Page) {
    const session = await page.context().newCDPSession(page);
    return (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [x: number, y: number][]) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  }

  for (const mode of ['Draw', 'Syllable shift']) {
    test(`two fingers move the view and never edit: ${mode}`, async ({ page }) => {
      await button(page, mode).click();
      const touch = await touchscreen(page);
      const { box, zero } = await layoutOf(page);
      const middle = box.x + box.width / 2;
      await touch('touchStart', [middle - 30, zero]);
      await touch('touchMove', [middle - 42, zero - 30]); // the first finger strays before the second lands
      await touch('touchStart', [middle - 42, zero - 30], [middle + 30, zero]);
      for (let spread = 40; spread <= 120; spread += 20) await touch('touchMove', [middle - spread, zero - 40], [middle + spread, zero + 40]);
      await touch('touchEnd', [middle - 120, zero - 40]); // one finger lifts first, and the other strays
      await touch('touchMove', [middle - 60, zero + 60]);
      await touch('touchEnd');
      await expect(page.getByRole('slider', { name: 'Scroll along the line' })).toBeEnabled();
      expect((await savedLine(page)).edits).toEqual({});
      await button(page, 'Undo').click(); // the cancelled edit left no step of its own
      await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue('I never said she stole my money.');
    });
  }

  test('one finger draws', async ({ page }) => {
    await button(page, 'Draw').click();
    const touch = await touchscreen(page);
    const { box, zero } = await layoutOf(page);
    await touch('touchStart', [box.x + 60, zero - 30]);
    for (let x = 70; x <= 200; x += 10) await touch('touchMove', [box.x + x, zero - 30]);
    await touch('touchEnd');
    expect(Object.keys((await savedLine(page)).edits).length).toBeGreaterThan(0);
  });
});
