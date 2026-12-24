import { expect, test, type Page } from '@playwright/test';
import { downloaded, expectReady, openShaje, setText, textBox } from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await openShaje(page);
  await setText(page, 'She stole my money.');
});

const tile = (page: Page, word: string, syllable = 1) => page.getByRole('button', { name: new RegExp(`^${word}\\.?, syllable ${syllable} of`) });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const pronunciation = (page: Page) => page.getByRole('textbox', { name: 'Pronunciation' });
const undo = (page: Page) => button(page, 'Undo').click();

test('text that is not applied is flagged, and Play keeps the old line', async ({ page }) => {
  const mark = page.getByText('Not applied yet');
  await expect(mark).toBeHidden();
  const before = await downloaded(page, 'Download WAV');
  await textBox(page).fill('Something else entirely.');
  await expect(mark).toBeVisible();
  await expect(tile(page, 'money')).toBeVisible();
  expect((await downloaded(page, 'Download WAV')).bytes.equals(before.bytes)).toBe(true);
  await textBox(page).fill('She stole my money.');
  await expect(mark).toBeHidden();
  await textBox(page).fill('Something else entirely.');
  await button(page, 'Update line').click();
  await expect(mark).toBeHidden();
  await expect(tile(page, 'Something')).toBeVisible();
});

test('every change is heard, and undo takes each one back exactly', async ({ page }) => {
  const original = (await downloaded(page, 'Download WAV')).bytes;
  await tile(page, 'money').click();
  const changes: Record<string, () => Promise<void>> = {
    stress: () => button(page, 'Weak').click(),
    'stress only this': () => button(page, 'Stress only this').click(),
    length: () => page.getByRole('slider', { name: 'Length' }).fill('2'),
    ending: () => button(page, 'Rises').click(),
    add: () => button(page, 'Add after').click(),
    remove: () => button(page, 'Remove').click(),
    sounds: async () => {
      await page.getByRole('textbox', { name: 'Sounds' }).fill('B AH');
      await page.getByRole('textbox', { name: 'Sounds' }).press('Enter');
    },
    pronunciation: async () => {
      await pronunciation(page).fill('K AE1 SH');
      await pronunciation(page).press('Enter');
    },
  };
  await tile(page, 'She').click();
  await button(page, 'Strong').click(); // so that "stress only this" on "money" has something to change
  await undo(page);
  await tile(page, 'money').click();
  for (const [name, change] of Object.entries(changes)) {
    await change();
    await expect(button(page, 'Undo'), name).toBeEnabled();
    await expectReady(page);
    expect((await downloaded(page, 'Download WAV')).bytes.equals(original), `${name} changes the sound`).toBe(false);
    await undo(page);
    await expectReady(page);
    expect((await downloaded(page, 'Download WAV')).bytes.equals(original), `undo restores ${name}`).toBe(true);
    await tile(page, 'money').click();
  }
});

test('a pronunciation that cannot be spoken is refused by name', async ({ page }) => {
  await tile(page, 'money').click();
  await pronunciation(page).fill('M QQ1 N');
  await pronunciation(page).press('Enter');
  await expect(page.getByRole('alert')).toContainText('“QQ1” isn’t one of the sounds');
  await expect(tile(page, 'money', 2)).toBeVisible();
  await pronunciation(page).fill('m ah1 n t');
  await expect(page.getByRole('alert')).toBeHidden();
  await pronunciation(page).press('Enter');
  await expect(tile(page, 'money')).toHaveText('M AH N T');
  await expect(tile(page, 'money', 2)).toBeHidden();
  await expect(textBox(page)).toHaveValue('She stole my money.');
});

test('a word that is not spoken can be given sounds', async ({ page }) => {
  await setText(page, 'Hello 世界.');
  await button(page, '世界., not spoken').click();
  await pronunciation(page).fill('SH IH0 JH Y EH1');
  await pronunciation(page).press('Enter');
  await expect(page.getByText('Shown but not spoken')).toBeHidden();
  await expect(tile(page, '世界', 2)).toBeVisible();
});

test('added syllables can be removed again, down to none', async ({ page }) => {
  await tile(page, 'my').click();
  await button(page, 'Add after').click();
  await expect(tile(page, 'my', 2)).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Remove').click();
  await button(page, 'Remove').click();
  await expect(page.getByText('Shown but not spoken: my')).toBeVisible();
  await button(page, 'Add syllable').click();
  await expect(tile(page, 'my')).toBeVisible();
});

test('the syllable row fits the page', async ({ page }) => {
  await setText(page, 'Incomprehensibilities notwithstanding, internationalization was, regrettably, underappreciated.');
  await page.getByText('Sounds you can use').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});
