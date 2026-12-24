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
    // Records on the audio thread. A recorder on the page's own thread drops sound whenever the page is busy.
    const recorderCode = `registerProcessor('test-recorder', class extends AudioWorkletProcessor {
      process([input]) {
        if (input[0]) this.port.postMessage(input[0].slice());
        return true;
      }
    })`;
    const recorderUrl = URL.createObjectURL(new Blob([recorderCode], { type: 'text/javascript' }));
    const { addModule } = AudioWorklet.prototype;
    AudioWorklet.prototype.addModule = async function (url) {
      await addModule.call(this, recorderUrl);
      await addModule.call(this, url);
    };
    const connect = AudioNode.prototype.connect as (target: AudioNode) => AudioNode;
    AudioWorkletNode.prototype.connect = function (this: AudioWorkletNode, target: AudioNode) {
      const recorder = new AudioWorkletNode(this.context, 'test-recorder', { numberOfOutputs: 0 });
      recorder.port.onmessage = ({ data }) => window.recorded.push(...data);
      connect.call(this, recorder);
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
  const [download]: [Download, void] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: buttonName, exact: true }).click()]);
  return { bytes: await readFile(await download.path()), name: download.suggestedFilename() };
}

/** The samples in a WAV file, as whole numbers. */
export const wavSamples = (wav: Buffer): number[] => Array.from({ length: (wav.length - 44) / 2 }, (_, i) => wav.readInt16LE(44 + i * 2));

export async function openFile(page: Page, name: string, contents: string | Buffer): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open', exact: true }).click()]);
  await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(contents) });
}
