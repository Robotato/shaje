import { expect, test } from '@playwright/test';
import { downloaded, expectReady, openFile, openShaje, setText, textBox, wavSamples } from './helpers.ts';

test.beforeEach(({ page }) => openShaje(page));

test('what plays is exactly what is exported', async ({ page }) => {
  await setText(page, 'She sells sharp swords.');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(300); // let the last of the recording arrive
  const played = (await page.evaluate(() => window.recorded)).map(sample => Math.round(Math.max(-1, Math.min(1, sample)) * 32767));
  const { bytes, name } = await downloaded(page, 'Download WAV');
  const exported = wavSamples(bytes);
  expect(name).toBe('she-sells-sharp-swords.wav');
  expect(exported.some(sample => Math.abs(sample) > 1000)).toBe(true);

  const firstSound = (samples: number[]) => samples.findIndex(sample => sample !== 0);
  const offset = firstSound(played) - firstSound(exported);
  const differences = exported.filter((sample, i) => i >= firstSound(exported) && played[i + offset] !== sample).length;
  expect(differences).toBe(0);
});

test('moving a voice slider is heard during playback', async ({ page }) => {
  await setText(page, 'We were all away.'); // voiced throughout, so its pitch is easy to measure
  await page.getByRole('checkbox', { name: 'Loop' }).check();
  await page.getByRole('slider', { name: 'Melody' }).fill('0');
  await page.getByRole('button', { name: 'Play' }).click();
  await page.waitForTimeout(1200);
  const pitchNow = () =>
    page.evaluate(async () => {
      window.recorded = [];
      await new Promise(done => setTimeout(done, 1700)); // long enough to be sure of some speech
      const samples = window.recorded;
      // Delay the loudest part until it matches itself. Whole numbers of cycles all match well, so take the shortest.
      let loudest = 0;
      let start = 0;
      for (let i = 0; i + 4096 < samples.length; i += 2048) {
        const energy = samples.slice(i, i + 4096).reduce((sum, x) => sum + x * x, 0);
        if (energy > loudest) [loudest, start] = [energy, i];
      }
      const matches: number[] = [];
      for (let delay = 0; delay < 600; delay++) {
        let match = 0;
        for (let i = 0; i < 3000; i++) match += samples[start + i] * (samples[start + i + delay] ?? 0);
        matches.push(match);
      }
      const SHORTEST_PERIOD = 110; // 400 Hz, above any pitch used here
      const best = Math.max(...matches.slice(SHORTEST_PERIOD));
      const period = matches.findIndex(
        (match, delay) => delay >= SHORTEST_PERIOD && match > 0.85 * best && match >= matches[delay - 1] && match >= matches[delay + 1],
      );
      return 44100 / period;
    });
  expect(Math.abs((await pitchNow()) - 175)).toBeLessThan(12);
  await page.getByRole('slider', { name: 'Pitch' }).fill('260');
  await page.waitForTimeout(300);
  expect(Math.abs((await pitchNow()) - 260)).toBeLessThan(15);
});

test('the page keeps responding while consonants render', async ({ page }) => {
  await page.evaluate(() => {
    const state = window as unknown as { longestPause: number };
    state.longestPause = 0;
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      state.longestPause = Math.max(state.longestPause, now - last);
      last = now;
    }, 5);
  });
  await setText(page, 'She sells sharp swords and shields, six chests of thick thread, and just a touch of fresh fish.');
  const longestPause = await page.evaluate(() => (window as unknown as { longestPause: number }).longestPause);
  expect(longestPause).toBeLessThan(200); // rendering takes over a second
});

test('stopping early stops the sound', async ({ page }) => {
  await page.getByRole('button', { name: 'Play' }).click();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Stop' }).click();
  await page.waitForTimeout(300);
  await page.evaluate(() => (window.recorded = []));
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.recorded.length > 0 && window.recorded.every(sample => sample === 0))).toBe(true);
});

test('reopening the page loses nothing', async ({ page }) => {
  await setText(page, 'Remember this.');
  await page.getByRole('textbox', { name: 'Character' }).fill('Guide');
  await page.getByRole('slider', { name: 'Size' }).fill('0.8');
  await page.waitForTimeout(800); // autosave runs at most twice a second
  await page.reload();
  await expectReady(page);
  await expect(textBox(page)).toHaveValue('Remember this.');
  await expect(page.getByRole('textbox', { name: 'Character' })).toHaveValue('Guide');
  await expect(page.getByRole('slider', { name: 'Size' })).toHaveValue('0.8');
});

test('a saved project reopens with identical audio', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await setText(page, 'Save this one.');
  await page.getByRole('slider', { name: 'Weight' }).fill('0.9');
  const before = await downloaded(page, 'Download WAV');
  const file = await downloaded(page, 'Save');
  expect(file.name).toBe('save-this-one.shaje.json');

  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(textBox(page)).toHaveValue('I never said she stole my money.');
  await openFile(page, file.name, file.bytes);
  await expect(textBox(page)).toHaveValue('Save this one.');
  await expectReady(page);
  expect((await downloaded(page, 'Download WAV')).bytes.equals(before.bytes)).toBe(true);
});

test('files made elsewhere give a warning or a reason', async ({ page }) => {
  const { bytes } = await downloaded(page, 'Save');
  const older = JSON.parse(bytes.toString());
  older.engines['klatt-syn'] = '0.0.1';
  await openFile(page, 'older.json', JSON.stringify(older));
  await expect(page.getByRole('alert')).toContainText('may sound different');
  await openFile(page, 'photo.json', 'not a project');
  await expect(page.getByRole('alert')).toContainText('isn’t a Shaje project');
  await expect(textBox(page)).toHaveValue('I never said she stole my money.');
});

test('undo takes back one drag at a time, and redo restores it', async ({ page }) => {
  const pitch = page.getByRole('slider', { name: 'Pitch' });
  const box = (await pitch.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.down();
  for (const place of [0.4, 0.5, 0.6, 0.7]) await page.mouse.move(box.x + box.width * place, box.y + box.height / 2);
  await page.mouse.up();
  await expect(pitch).not.toHaveValue('175');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(pitch).toHaveValue('175');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();

  const redo = page.getByRole('button', { name: 'Redo' });
  await redo.click();
  await expect(pitch).not.toHaveValue('175');
  await page.keyboard.press('Control+z');
  await expect(pitch).toHaveValue('175');
  await page.keyboard.press('Control+Shift+Z');
  await expect(pitch).not.toHaveValue('175');
  await expect(redo).toBeDisabled();
});

test('the pad sets size and weight', async ({ page }) => {
  await page.getByRole('button', { name: 'Pad' }).click();
  const pad = page.getByRole('group', { name: /^Size/ });
  const box = (await pad.boundingBox())!;
  await pad.click({ position: { x: box.width * 0.85, y: box.height * 0.85 } });
  await expect(page.getByText('Underfull.')).toBeVisible();
  await pad.press('ArrowUp');
  await expect(pad).toHaveAccessibleName(/^Size 9\d|^Size 100/);
});

test('unspeakable text is kept and pointed out', async ({ page }) => {
  await setText(page, 'Hello 世界.');
  await expect(page.getByText('Shown but not spoken: 世界.')).toBeVisible();
  await textBox(page).fill('你好');
  await textBox(page).press('Enter');
  await expect(page.getByText('Nothing to say yet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play' })).toBeDisabled();
});

test('nothing runs off the side of the page', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 667 }); // the smallest common phone
  const rowOf = async (name: string) => (await page.getByRole('button', { name }).boundingBox())!.y;
  expect(await rowOf('Redo')).toBe(await rowOf('New'));
  await page.getByRole('button', { name: 'Pad' }).click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
});
