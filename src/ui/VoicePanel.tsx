import { useState } from 'react';
import { fullnessOf, type Fullness } from '../engine/fullness.ts';
import { VOICE_RANGES } from '../project/project-file.ts';
import type { NodeId, NodeVoice } from '../project/project.ts';
import { useNode } from './app-context.ts';
import { SizeWeightPad } from './SizeWeightPad.tsx';
import { Slider } from './Slider.tsx';

const FULLNESS_TEXT: Record<Fullness, [name: string, meaning: string]> = {
  overfull: ['Overfull', 'Too much weight for this size. Expect buzzy, twangy, pressed.'],
  underfull: ['Underfull', 'Too little weight for this size. Expect hollow, dull, empty.'],
  full: ['Full', 'Size and weight are in balance.'],
};

const percent = (value: number) => `${Math.round(value * 100)}%`;
const SLIDERS: Record<keyof NodeVoice, { label: string; step: number; display(value: number): string }> = {
  size: { label: 'Size', step: 0.005, display: value => String(Math.round(value * 100)) },
  weight: { label: 'Weight', step: 0.005, display: value => String(Math.round(value * 100)) },
  pitch: { label: 'Pitch', step: 1, display: value => `${Math.round(value)} Hz` },
  melody: { label: 'Melody', step: 0.05, display: value => (value === 0 ? 'flat' : percent(value)) },
  speed: { label: 'Speed', step: 0.05, display: percent },
};

type Mode = 'sliders' | 'pad';

/** The settings for the whole voice. All but speed can be changed while it speaks. */
export function VoicePanel({ id }: { id: NodeId }) {
  const { node, change, endGesture } = useNode(id);
  const [isOpen, setIsOpen] = useState(true);
  const [mode, setMode] = useState<Mode>('sliders');
  const { voice } = node;
  const setVoice = (settings: Partial<NodeVoice>, gesture: string) =>
    change(current => ({ ...current, voice: { ...current.voice, ...settings } }), gesture);

  const slider = (name: keyof NodeVoice, isVertical = false) => (
    <Slider
      key={name}
      label={SLIDERS[name].label}
      value={voice[name]}
      range={VOICE_RANGES[name]}
      step={SLIDERS[name].step}
      display={SLIDERS[name].display(voice[name])}
      isVertical={isVertical}
      onChange={value => setVoice({ [name]: value }, `voice ${name}`)}
      onRelease={endGesture}
    />
  );

  const [fullness, meaning] = FULLNESS_TEXT[fullnessOf(voice.size, voice.weight)];
  return (
    <section className="voice-settings" aria-labelledby="voice-heading">
      <header>
        <h2 id="voice-heading">Voice</h2>
        <div className="row">
          {isOpen &&
            (['sliders', 'pad'] as const).map(option => (
              <button key={option} type="button" aria-pressed={mode === option} onClick={() => setMode(option)}>
                {option === 'sliders' ? 'Sliders' : 'Pad'}
              </button>
            ))}
          <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
            {isOpen ? 'Hide' : 'Show'}
          </button>
        </div>
      </header>
      {isOpen && (
        <>
          {mode === 'sliders' ? (
            <div className="sliders">{(['size', 'weight', 'pitch', 'melody', 'speed'] as const).map(name => slider(name))}</div>
          ) : (
            <div className="pad-layout">
              {slider('pitch', true)}
              {slider('melody', true)}
              <SizeWeightPad
                size={voice.size}
                weight={voice.weight}
                onChange={(size, weight) => setVoice({ size, weight }, 'voice pad')}
                onRelease={endGesture}
              />
              <div className="below">{slider('speed')}</div>
            </div>
          )}
          <p>
            <strong>{fullness}.</strong> {meaning}
          </p>
        </>
      )}
    </section>
  );
}
