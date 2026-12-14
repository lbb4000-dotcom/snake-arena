import { describe, expect, it } from 'vitest';
import {
  AudioEngine,
  MAX_VOICES,
  SIGNAL_SOUND,
  SOUND_KINDS,
} from '../../src/audio/synth';
import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
} from '../../src/audio/synth';
import { SIGNAL_KINDS } from '../../src/game/signals';

class FakeParam implements AudioParamLike {
  value = 0;
  calls: string[] = [];

  setValueAtTime(value: number, time: number): AudioParamLike {
    this.value = value;
    this.calls.push(`set:${value}@${time}`);
    return this;
  }

  linearRampToValueAtTime(value: number, endTime: number): AudioParamLike {
    this.value = value;
    this.calls.push(`linear:${value}@${endTime}`);
    return this;
  }

  exponentialRampToValueAtTime(value: number, endTime: number): AudioParamLike {
    this.value = value;
    this.calls.push(`exp:${value}@${endTime}`);
    return this;
  }

  setTargetAtTime(value: number, startTime: number, timeConstant: number): AudioParamLike {
    this.value = value;
    this.calls.push(`target:${value}@${startTime}/${timeConstant}`);
    return this;
  }

  cancelScheduledValues(time: number): AudioParamLike {
    this.calls.push(`cancel@${time}`);
    return this;
  }
}

class FakeNode implements AudioNodeLike {
  connections: AudioNodeLike[] = [];

  connect(destination: AudioNodeLike): unknown {
    this.connections.push(destination);
    return destination;
  }

  disconnect(): void {
    this.connections.length = 0;
  }
}

class FakeGain extends FakeNode implements GainNodeLike {
  gain = new FakeParam();
}

class FakeOscillator extends FakeNode implements OscillatorNodeLike {
  type: OscillatorType = 'sine';
  frequency = new FakeParam();
  detune = new FakeParam();
  startedAt: number[] = [];
  stoppedAt: number[] = [];

  start(when = 0): void {
    this.startedAt.push(when);
  }

  stop(when = 0): void {
    this.stoppedAt.push(when);
  }
}

class FakeFilter extends FakeNode implements BiquadFilterNodeLike {
  type: BiquadFilterType = 'lowpass';
  frequency = new FakeParam();
  Q = new FakeParam();
}

class FakeBuffer implements AudioBufferLike {
  private readonly data: Float32Array;

  constructor(length: number) {
    this.data = new Float32Array(length);
  }

  getChannelData(): Float32Array {
    return this.data;
  }
}

class FakeSource extends FakeNode implements AudioBufferSourceNodeLike {
  buffer: AudioBufferLike | null = null;
  playbackRate = new FakeParam();
  startedAt: number[] = [];
  stoppedAt: number[] = [];

  start(when = 0): void {
    this.startedAt.push(when);
  }

  stop(when = 0): void {
    this.stoppedAt.push(when);
  }
}

class FakeContext implements AudioContextLike {
  currentTime = 0;
  state: AudioContextState = 'suspended';
  destination = new FakeNode();
  sampleRate = 48000;
  gains: FakeGain[] = [];
  oscillators: FakeOscillator[] = [];
  filters: FakeFilter[] = [];
  sources: FakeSource[] = [];
  bufferLengths: number[] = [];
  resumed = 0;
  closed = false;

  createGain(): GainNodeLike {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }

  createOscillator(): OscillatorNodeLike {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  }

  createBiquadFilter(): BiquadFilterNodeLike {
    const filter = new FakeFilter();
    this.filters.push(filter);
    return filter;
  }

  createBuffer(_channels: number, length: number, _sampleRate: number): AudioBufferLike {
    this.bufferLengths.push(length);
    return new FakeBuffer(length);
  }

  createBufferSource(): AudioBufferSourceNodeLike {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }

  resume(): Promise<void> {
    this.resumed++;
    this.state = 'running';
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closed = true;
    this.state = 'closed';
    return Promise.resolve();
  }
}

function makeEngine(): { engine: AudioEngine; context: FakeContext } {
  const context = new FakeContext();
  const engine = new AudioEngine({ factory: () => context });
  engine.unlock();
  return { engine, context };
}

function envelopePeak(gain: FakeGain): number {
  for (const call of gain.gain.calls) {
    if (call.startsWith('exp:') && !call.startsWith('exp:0.0001')) {
      return Number.parseFloat(call.slice(4));
    }
  }
  return 0;
}

describe('AudioEngine: таблица сигналов и ленивый контекст', () => {
  it('SIGNAL_SOUND покрывает все 13 сигналов и ссылается на известные звуки', () => {
    expect(Object.keys(SIGNAL_SOUND).sort()).toEqual([...SIGNAL_KINDS].sort());
    for (const kind of SIGNAL_KINDS) {
      expect(SOUND_KINDS).toContain(SIGNAL_SOUND[kind]);
    }
    expect(SIGNAL_SOUND.kill).toBe('explosion');
    expect(SIGNAL_SOUND['boss-hit']).toBe('boss-hit');
    expect(SIGNAL_SOUND['boss-defeated']).toBe('boss-defeated');
    expect(SIGNAL_SOUND.death).toBe('death');
    expect(SIGNAL_SOUND.chest).toBe('chest');
  });

  it('до unlock контекст не создаётся, play — no-op', () => {
    let created = 0;
    const context = new FakeContext();
    const engine = new AudioEngine({
      factory: () => {
        created++;
        return context;
      },
    });
    expect(engine.hasContext).toBe(false);
    expect(engine.play('crystal')).toBe(false);
    expect(engine.play('ui-click', { volume: 1 })).toBe(false);
    expect(created).toBe(0);
    expect(context.oscillators).toHaveLength(0);

    engine.unlock();
    expect(created).toBe(1);
    expect(engine.hasContext).toBe(true);
    expect(context.resumed).toBe(1);
    expect(engine.play('ui-click')).toBe(true);
    expect(context.oscillators).toHaveLength(1);

    engine.unlock();
    expect(created).toBe(1);
    expect(context.resumed).toBe(1);
  });

  it('без AudioContext (node/headless) unlock и play безопасны', () => {
    const engine = new AudioEngine({ factory: () => null });
    expect(engine.unlocked).toBe(false);
    engine.unlock();
    expect(engine.unlocked).toBe(true);
    expect(engine.hasContext).toBe(false);
    expect(engine.play('victory')).toBe(false);
    engine.dispose();
    expect(engine.play('victory')).toBe(false);
  });

  it('фабрика, бросающая исключение, даёт безопасный no-op', () => {
    const engine = new AudioEngine({
      factory: () => {
        throw new Error('AudioContext запрещён');
      },
    });
    expect(() => engine.unlock()).not.toThrow();
    expect(engine.hasContext).toBe(false);
    expect(engine.play('coin')).toBe(false);
  });
});

describe('AudioEngine: громкость и mute', () => {
  it('setVolume клампит 0..1, нечисловое значение — 0', () => {
    const engine = new AudioEngine();
    engine.setVolume(-0.5);
    expect(engine.volume).toBe(0);
    engine.setVolume(2);
    expect(engine.volume).toBe(1);
    engine.setVolume(Number.NaN);
    expect(engine.volume).toBe(0);
    engine.setVolume(0.35);
    expect(engine.volume).toBeCloseTo(0.35, 9);
  });

  it('конструктор клампит начальную громкость', () => {
    expect(new AudioEngine({ volume: 5 }).volume).toBe(1);
    expect(new AudioEngine({ volume: -1 }).volume).toBe(0);
    expect(new AudioEngine({ volume: Number.NaN }).volume).toBe(0);
    expect(new AudioEngine().volume).toBeCloseTo(0.8, 9);
  });

  it('master gain плавно следует за громкостью и mute', () => {
    const { engine, context } = makeEngine();
    const master = context.gains[0] as FakeGain;
    expect(master.gain.value).toBeCloseTo(0.8, 9);

    engine.setVolume(0.4);
    expect(master.gain.value).toBeCloseTo(0.4, 9);
    expect(master.gain.calls.some((call) => call.startsWith('target:0.4'))).toBe(true);

    engine.setMuted(true);
    expect(engine.muted).toBe(true);
    expect(master.gain.value).toBe(0);
    expect(engine.play('crystal')).toBe(false);

    engine.setMuted(false);
    expect(master.gain.value).toBeCloseTo(0.4, 9);
    expect(engine.play('crystal')).toBe(true);
  });

  it('громкость 0 и локальная громкость 0 не создают голосов', () => {
    const { engine, context } = makeEngine();
    engine.setVolume(0);
    expect(engine.play('coin')).toBe(false);
    engine.setVolume(0.5);
    expect(engine.play('coin', { volume: 0 })).toBe(false);
    expect(context.oscillators).toHaveLength(0);
  });

  it('локальная громкость линейна и не умножается master-громкостью дважды', () => {
    const { engine, context } = makeEngine();
    expect(context.gains[0]?.gain.value).toBeCloseTo(0.8, 9);

    expect(engine.play('ui-click', { volume: 1 })).toBe(true);
    const first = context.gains[1] as FakeGain;
    const peakOne = envelopePeak(first);
    context.currentTime = 1;
    expect(engine.play('ui-click', { volume: 0.5 })).toBe(true);
    const half = context.gains[2] as FakeGain;
    const peakHalf = envelopePeak(half);
    expect(peakOne).toBeGreaterThan(0);
    expect(peakOne / peakHalf).toBeCloseTo(2, 6);

    engine.setVolume(0.4);
    context.currentTime = 2;
    expect(engine.play('ui-click', { volume: 1 })).toBe(true);
    const quietMaster = context.gains[3] as FakeGain;
    expect(envelopePeak(quietMaster)).toBeCloseTo(peakOne, 9);
    expect(context.gains[0]?.gain.value).toBeCloseTo(0.4, 9);

    engine.setMuted(true);
    const before = context.oscillators.length;
    expect(engine.play('ui-click', { volume: 1 })).toBe(false);
    expect(context.oscillators).toHaveLength(before);
  });
});

describe('AudioEngine: голоса и звуки', () => {
  it('одновременных голосов не больше MAX_VOICES', () => {
    const { engine, context } = makeEngine();
    expect(MAX_VOICES).toBe(12);
    let played = 0;
    for (let i = 0; i < MAX_VOICES + 3; i++) {
      if (engine.play('ui-click')) played++;
    }
    expect(played).toBe(MAX_VOICES);
    expect(context.oscillators).toHaveLength(MAX_VOICES);

    context.currentTime = 1;
    expect(engine.play('ui-click')).toBe(true);
    expect(context.oscillators).toHaveLength(MAX_VOICES + 1);
  });

  it('coin — двойной звон, chest — арпеджио из четырёх нот', () => {
    const { engine, context } = makeEngine();
    expect(engine.play('coin')).toBe(true);
    expect(context.oscillators).toHaveLength(2);
    for (const oscillator of context.oscillators) {
      expect(oscillator.startedAt).toHaveLength(1);
      expect(oscillator.stoppedAt).toHaveLength(1);
    }

    context.currentTime = 1;
    expect(engine.play('chest')).toBe(true);
    expect(context.oscillators).toHaveLength(6);
  });

  it('взрыв использует noise-burst, буфер шума создаётся один раз', () => {
    const { engine, context } = makeEngine();
    expect(engine.play('explosion')).toBe(true);
    expect(context.sources).toHaveLength(1);
    expect(context.bufferLengths).toEqual([48000]);
    context.currentTime = 1;
    expect(engine.play('boss-defeated')).toBe(true);
    expect(context.sources).toHaveLength(2);
    expect(context.bufferLengths).toEqual([48000]);
  });

  it('value кристалла меняет высоту, combo использует value', () => {
    const { engine, context } = makeEngine();
    engine.play('crystal', { value: 1 });
    const low = context.oscillators[0]?.frequency.calls[0] ?? '';
    context.currentTime = 1;
    engine.play('crystal', { value: 4 });
    const high = context.oscillators[2]?.frequency.calls[0] ?? '';
    expect(low).not.toBe(high);
    engine.play('combo', { value: 9 });
    expect(context.oscillators.length).toBeGreaterThan(4);
  });

  it('исключение при создании узла не ломает игру', () => {
    const context = new FakeContext();
    context.createOscillator = () => {
      throw new Error('контекст закрыт');
    };
    const engine = new AudioEngine({ factory: () => context });
    engine.unlock();
    expect(engine.play('crystal')).toBe(false);
    expect(engine.play('coin')).toBe(false);
    engine.setVolume(0.2);
    expect(engine.volume).toBeCloseTo(0.2, 9);
  });

  it('dispose закрывает контекст и запрещает звук', () => {
    const { engine, context } = makeEngine();
    expect(engine.play('ui-click')).toBe(true);
    engine.dispose();
    expect(engine.disposed).toBe(true);
    expect(engine.hasContext).toBe(false);
    expect(context.closed).toBe(true);
    expect(engine.play('crystal')).toBe(false);
    engine.dispose();
  });

  it('все звуки играбельны на чистом движке', () => {
    const { engine, context } = makeEngine();
    for (const kind of SOUND_KINDS) {
      context.currentTime += 1;
      expect(engine.play(kind), kind).toBe(true);
    }
  });
});
