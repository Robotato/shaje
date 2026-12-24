import { readFile } from 'node:fs/promises';
import { expect, type Download, type Page } from '@playwright/test';

declare global {
  interface Window {
    /** Everything the page has played, in order. */
    recorded: number[];
  }
}

/** Opens Shaje, recording what it plays and making saves download instead of opening a system dialog. */
export async function openShaje(page: Page): Promise<void> {
  await page.addInitScript(() => {
    delete window.showOpenFilePicker;
    delete window.showSaveFilePicker;
    window.recorded = [];
    const connect = AudioWorkletNode.prototype.connect as (target: AudioNode) => AudioNode;
    AudioWorkletNode.prototype.connect = function (this: AudioWorkletNode, target: AudioNode) {
      const recorder = this.context.createScriptProcessor(4096, 1, 1);
      recorder.onaudioprocess = event => window.recorded.push(...event.inputBuffer.getChannelData(0));
      connect.call(this, recorder);
      recorder.connect(this.context.destination);
      return connect.call(this, target);
    } as typeof AudioWorkletNode.prototype.connect;
  });
  await page.goto('/');
  await expectReady(page);
}

export async function expectReady(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: /^(Play|Stop)$/ })).toBeEnabled();
  await expect(page.getByText('Preparing…')).toBeHidden();
}

export const textBox = (page: Page) => page.getByRole('textbox', { name: 'Text' });

export async function setText(page: Page, text: string): Promise<void> {
  await textBox(page).fill(text);
  await textBox(page).press('Enter');
  await expectReady(page);
}

export async function downloaded(page: Page, buttonName: string): Promise<{ bytes: Buffer; name: string }> {
  const [download]: [Download, void] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: buttonName }).click()]);
  return { bytes: await readFile(await download.path()), name: download.suggestedFilename() };
}

/** The samples in a WAV file, as whole numbers. */
export const wavSamples = (wav: Buffer): number[] => Array.from({ length: (wav.length - 44) / 2 }, (_, i) => wav.readInt16LE(44 + i * 2));

export async function openFile(page: Page, name: string, contents: string | Buffer): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open' }).click()]);
  await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(contents) });
}
