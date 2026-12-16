/**
 * Процедурный Web Audio синтезатор этапа 4C2: без ассетов и сетевых загрузок.
 *
 * `AudioEngine` создаёт `AudioContext` лениво — только после первого жеста
 * (`unlock()`), поэтому автозапуск в браузере не блокируется. В node/headless
 * без `AudioContext` движок безопасно работает как no-op. Одновременных
 * голосов не больше 12; master gain меняется плавно (`setTargetAtTime`).
 *
 * Таблица `SIGNAL_SOUND` — единственная точка соответствия игровых сигналов
 * звукам. Нарастающий комбо-тон (`combo`) — хук этапа 5.
 */
import type { SignalKind } from '../game/signals';

export type SoundKind =
  | 'crystal'
  | 'coin'
  | 'potion'
  | 'shield'
  | 'cryo'
  | 'explosion'
  | 'death'
  | 'boss-hit'
  | 'boss-defeated'
  | 'chest'
  | 'siren'
  | 'victory'
  | 'fanfare'
  | 'defeat'
  | 'ui-click'
  | 'combo';

export const SOUND_KINDS: readonly SoundKind[] = [
  'crystal',
  'coin',
  'potion',
  'shield',
  'cryo',
  'explosion',
  'death',
  'boss-hit',
  'boss-defeated',
  'chest',
  'siren',
  'victory',
  'fanfare',
  'defeat',
  'ui-click',
  'combo',
];

/**
 * Звук победы в кампании: уровни 1..5 — обычная тема `victory`,
 * финальная тема `fanfare` — только после 6-го босса.
 */
export function campaignVictorySound(level: number): SoundKind {
  return Number.isFinite(level) && level >= 6 ? 'fanfare' : 'victory';
}

/** Чистая таблица «сигнал мира → звук» (тестируется без Web Audio). */
export const SIGNAL_SOUND: Readonly<Record<SignalKind, SoundKind>> = {
  crystal: 'crystal',
  coin: 'coin',
  potion: 'potion',
  shield: 'shield',
  cryo: 'cryo',
  kill: 'explosion',
  death: 'death',
  'boss-hit': 'boss-hit',
  'boss-defeated': 'boss-defeated',
  chest: 'chest',
  siren: 'siren',
  victory: 'victory',
  defeat: 'defeat',
};

export const MAX_VOICES = 12;
/** Множитель громкости во время паузы (звук приглушён). */
export const PAUSED_GAIN_FACTOR = 0.35;
const DEFAULT_VOLUME = 0.8;
const NOISE_SECONDS = 1;

/*
 * Минимальный структурный срез Web Audio: настоящий AudioContext ему
 * соответствует, а тесты подставляют лёгкую фейковую фабрику.
 */
export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): AudioParamLike;
  linearRampToValueAtTime(value: number, endTime: number): AudioParamLike;
  exponentialRampToValueAtTime(value: number, endTime: number): AudioParamLike;
  setTargetAtTime(value: number, startTime: number, timeConstant: number): AudioParamLike;
  cancelScheduledValues(time: number): AudioParamLike;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike): unknown;
  disconnect(): void;
}

export interface GainNodeLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface OscillatorNodeLike extends AudioNodeLike {
  type: OscillatorType;
  frequency: AudioParamLike;
  detune: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: BiquadFilterType;
  frequency: AudioParamLike;
  Q: AudioParamLike;
}

export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

export interface AudioBufferSourceNodeLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  playbackRate: AudioParamLike;
  start(when?: number, offset?: number, duration?: number): void;
  stop(when?: number): void;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly state: AudioContextState;
  readonly destination: AudioNodeLike;
  readonly sampleRate: number;
  createGain(): GainNodeLike;
  createOscillator(): OscillatorNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): AudioBufferSourceNodeLike;
  resume(): Promise<void>;
  close(): Promise<void>;
}

export type AudioContextFactory = () => AudioContextLike | null;

export interface AudioEngineOptions {
  /** Начальная громкость 0..1; по умолчанию 0.8. */
  volume?: number;
  /** Начальное состояние mute; по умолчанию false. */
  muted?: boolean;
  /** Инъекция фабрики для тестов; по умолчанию — браузерный AudioContext. */
  factory?: AudioContextFactory;
}

export interface SoundOptions {
  /** Числовой параметр сигнала: масса кристалла, вариант зелья, комбо и т. п. */
  value?: number;
  /** Локальный множитель громкости 0..1 (по умолчанию 1). */
  volume?: number;
}

interface AudioContextConstructor {
  new (): AudioContextLike;
}

function defaultFactory(): AudioContextLike | null {
  const scope = globalThis as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  const Constructor = scope.AudioContext ?? scope.webkitAudioContext;
  if (Constructor === undefined) return null;
  try {
    return new Constructor();
  } catch {
    return null;
  }
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

const SOUND_VOICES: Readonly<Record<SoundKind, number>> = {
  crystal: 2,
  coin: 2,
  potion: 3,
  shield: 2,
  cryo: 2,
  explosion: 2,
  death: 2,
  'boss-hit': 2,
  'boss-defeated': 2,
  chest: 4,
  siren: 2,
  victory: 4,
  fanfare: 8,
  defeat: 2,
  'ui-click': 1,
  combo: 1,
};

const SOUND_DURATIONS: Readonly<Record<SoundKind, number>> = {
  crystal: 0.11,
  coin: 0.18,
  potion: 0.3,
  shield: 0.3,
  cryo: 0.2,
  explosion: 0.34,
  death: 0.58,
  'boss-hit': 0.14,
  'boss-defeated': 0.68,
  chest: 0.4,
  siren: 0.68,
  victory: 0.52,
  fanfare: 1.25,
  defeat: 0.58,
  'ui-click': 0.05,
  combo: 0.1,
};

const SOUND_PEAKS: Readonly<Record<SoundKind, number>> = {
  crystal: 0.08,
  coin: 0.07,
  potion: 0.055,
  shield: 0.075,
  cryo: 0.055,
  explosion: 0.11,
  death: 0.09,
  'boss-hit': 0.09,
  'boss-defeated': 0.12,
  chest: 0.065,
  siren: 0.07,
  victory: 0.075,
  fanfare: 0.09,
  defeat: 0.09,
  'ui-click': 0.045,
  combo: 0.05,
};

export class AudioEngine {
  private readonly factory: AudioContextFactory;
  private readonly voiceEnds = new Float64Array(MAX_VOICES);
  private contextValue: AudioContextLike | null = null;
  private masterValue: GainNodeLike | null = null;
  private noiseValue: AudioBufferLike | null = null;
  private volumeValue: number;
  private mutedValue: boolean;
  private pausedValue = false;
  private unlockedValue = false;
  private disposedValue = false;
  private voiceCursor = 0;

  constructor(options: AudioEngineOptions = {}) {
    this.volumeValue =
      options.volume === undefined ? DEFAULT_VOLUME : clampVolume(options.volume);
    this.mutedValue = options.muted ?? false;
    this.factory = options.factory ?? defaultFactory;
  }

  get volume(): number {
    return this.volumeValue;
  }

  get muted(): boolean {
    return this.mutedValue;
  }

  get paused(): boolean {
    return this.pausedValue;
  }

  get unlocked(): boolean {
    return this.unlockedValue;
  }

  get hasContext(): boolean {
    return this.contextValue !== null;
  }

  get disposed(): boolean {
    return this.disposedValue;
  }

  /** Громкость 0..1; нечисловое значение трактуется как 0. */
  setVolume(value: number): void {
    this.volumeValue = clampVolume(value);
    this.applyMasterGain();
  }

  setMuted(value: boolean): void {
    this.mutedValue = Boolean(value);
    this.applyMasterGain();
  }

  /** Пауза приглушает master gain (×0.35), не меняя пользовательскую громкость. */
  setPaused(value: boolean): void {
    const next = Boolean(value);
    if (next === this.pausedValue) return;
    this.pausedValue = next;
    this.applyMasterGain();
  }

  /**
   * Разблокировка после первого жеста: создаёт AudioContext (если возможно)
   * и возобновляет его. Повторные вызовы безопасны.
   */
  unlock(): void {
    if (this.disposedValue) return;
    this.unlockedValue = true;
    const context = this.ensureContext();
    if (context === null) return;
    if (context.state !== 'suspended') return;
    try {
      void context.resume().catch(() => {
        /* браузер может отклонить resume без жеста — безопасный no-op */
      });
    } catch {
      /* фейковый/закрытый контекст не должен ломать игру */
    }
  }

  /**
   * Проигрывает процедурный звук. До `unlock()` и без контекста возвращает
   * false, не создавая AudioContext. При переполнении голосов звук пропускается.
   */
  play(kind: SoundKind, options: SoundOptions = {}): boolean {
    if (this.disposedValue || !this.unlockedValue) return false;
    const context = this.contextValue;
    const master = this.masterValue;
    if (context === null || master === null) return false;

    if (this.targetGain() <= 0) return false;
    const localVolume = clampVolume(options.volume ?? 1);
    if (localVolume <= 0) return false;

    const now = context.currentTime;
    const duration = SOUND_DURATIONS[kind];
    if (!this.reserveVoices(SOUND_VOICES[kind], now, now + duration + 0.05)) {
      return false;
    }
    const value =
      options.value !== undefined && Number.isFinite(options.value) ? options.value : 0;
    const peak = SOUND_PEAKS[kind] * localVolume;

    try {
      this.playSound(context, master, kind, now, peak, value);
    } catch {
      return false;
    }
    return true;
  }

  private playSound(
    context: AudioContextLike,
    master: GainNodeLike,
    kind: SoundKind,
    now: number,
    peak: number,
    value: number,
  ): void {
    switch (kind) {
      case 'crystal':
        this.playCrystal(context, master, now, peak, value);
        break;
      case 'coin':
        this.playCoin(context, master, now, peak);
        break;
      case 'potion':
        this.playPotion(context, master, now, peak);
        break;
      case 'shield':
        this.playShield(context, master, now, peak);
        break;
      case 'cryo':
        this.playCryo(context, master, now, peak);
        break;
      case 'explosion':
        this.playExplosion(context, master, now, peak);
        break;
      case 'death':
        this.playDeath(context, master, now, peak);
        break;
      case 'boss-hit':
        this.playBossHit(context, master, now, peak);
        break;
      case 'boss-defeated':
        this.playBossDefeated(context, master, now, peak);
        break;
      case 'chest':
        this.playChest(context, master, now, peak);
        break;
      case 'siren':
        this.playSiren(context, master, now, peak);
        break;
      case 'victory':
        this.playVictory(context, master, now, peak);
        break;
      case 'fanfare':
        this.playFanfare(context, master, now, peak);
        break;
      case 'defeat':
        this.playDefeat(context, master, now, peak);
        break;
      case 'ui-click':
        this.playUiClick(context, master, now, peak);
        break;
      case 'combo':
        this.playCombo(context, master, now, peak, value);
        break;
    }
  }

  /** Закрывает контекст и запрещает дальнейшие звуки. */
  dispose(): void {
    if (this.disposedValue) return;
    this.disposedValue = true;
    this.unlockedValue = false;
    const context = this.contextValue;
    this.contextValue = null;
    this.masterValue = null;
    this.noiseValue = null;
    this.voiceEnds.fill(0);
    this.voiceCursor = 0;
    if (context === null) return;
    try {
      void context.close().catch(() => {
        /* контекст мог быть уже закрыт */
      });
    } catch {
      /* no-op */
    }
  }

  private targetGain(): number {
    if (this.mutedValue) return 0;
    return this.pausedValue ? this.volumeValue * PAUSED_GAIN_FACTOR : this.volumeValue;
  }

  private applyMasterGain(): void {
    const master = this.masterValue;
    const context = this.contextValue;
    if (master === null || context === null) return;
    const now = context.currentTime;
    try {
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(this.targetGain(), now, 0.02);
    } catch {
      /* контекст мог быть закрыт браузером — настройка не должна ломать игру */
    }
  }

  private ensureContext(): AudioContextLike | null {
    if (this.contextValue !== null) return this.contextValue;
    let context: AudioContextLike | null;
    try {
      context = this.factory();
    } catch {
      context = null;
    }
    if (context === null) return null;

    try {
      const master = context.createGain();
      master.gain.value = this.targetGain();
      master.connect(context.destination);
      this.contextValue = context;
      this.masterValue = master;
      return context;
    } catch {
      try {
        void context.close().catch(() => {
          /* no-op */
        });
      } catch {
        /* no-op */
      }
      return null;
    }
  }

  private activeVoices(now: number): number {
    let active = 0;
    for (let i = 0; i < MAX_VOICES; i++) {
      if ((this.voiceEnds[i] as number) > now) active++;
    }
    return active;
  }

  private reserveVoices(count: number, now: number, end: number): boolean {
    if (count <= 0 || this.activeVoices(now) + count > MAX_VOICES) return false;
    for (let i = 0; i < count; i++) {
      this.voiceEnds[this.voiceCursor] = end;
      this.voiceCursor = (this.voiceCursor + 1) % MAX_VOICES;
    }
    return true;
  }

  private playCrystal(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
    value: number,
  ): void {
    const mass = Math.min(4, Math.max(1, Math.round(value) || 1));
    const base = 1080 + mass * 120;
    this.tone(context, master, 'triangle', base, base * 1.18, now, 0.06, peak, null, 0);
    this.tone(
      context,
      master,
      'square',
      base * 1.5,
      base * 1.64,
      now + 0.032,
      0.045,
      peak * 0.45,
      null,
      0,
    );
  }

  private playCoin(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.tone(context, master, 'sine', 1318.5, 1318.5, now, 0.08, peak, null, 0);
    this.tone(context, master, 'sine', 1760, 1760, now + 0.07, 0.09, peak * 0.82, null, 0);
  }

  private playPotion(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.tone(context, master, 'triangle', 660, 720, now, 0.14, peak, null, 0);
    this.tone(context, master, 'triangle', 880, 960, now + 0.06, 0.14, peak * 0.8, null, 0);
    this.tone(context, master, 'triangle', 1320, 1500, now + 0.12, 0.16, peak * 0.65, null, 0);
  }

  private playShield(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.noise(context, master, now, 0.28, peak, 'bandpass', 1200, 260, 1);
    this.tone(context, master, 'sine', 150, 90, now, 0.24, peak * 0.55, null, 0);
  }

  private playCryo(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.tone(context, master, 'triangle', 2400, 2700, now, 0.12, peak, 'highpass', 1200);
    this.tone(
      context,
      master,
      'triangle',
      3000,
      3300,
      now + 0.055,
      0.13,
      peak * 0.7,
      'highpass',
      1500,
    );
  }

  private playExplosion(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.noise(context, master, now, 0.32, peak, 'lowpass', 1400, 80, 1);
    this.tone(context, master, 'sine', 90, 38, now, 0.3, peak * 0.7, null, 0);
  }

  private playDeath(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.tone(context, master, 'sawtooth', 240, 60, now, 0.55, peak, 'lowpass', 900);
    this.tone(context, master, 'sine', 120, 45, now + 0.05, 0.5, peak * 0.6, null, 0);
  }

  private playBossHit(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.tone(context, master, 'square', 210, 85, now, 0.12, peak, 'bandpass', 420);
    this.noise(context, master, now, 0.09, peak * 0.7, 'highpass', 1800, 500, 1);
  }

  private playBossDefeated(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.noise(context, master, now, 0.65, peak, 'lowpass', 900, 50, 1);
    this.tone(context, master, 'sawtooth', 75, 32, now, 0.55, peak * 0.75, 'lowpass', 400);
  }

  private playChest(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.tone(context, master, 'triangle', 523.25, 523.25, now, 0.12, peak, null, 0);
    this.tone(context, master, 'triangle', 659.25, 659.25, now + 0.07, 0.12, peak, null, 0);
    this.tone(context, master, 'triangle', 783.99, 783.99, now + 0.14, 0.12, peak, null, 0);
    this.tone(context, master, 'triangle', 1046.5, 1046.5, now + 0.21, 0.16, peak, null, 0);
  }

  private playSiren(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.tone(context, master, 'sawtooth', 380, 850, now, 0.36, peak, 'lowpass', 1600);
    this.tone(context, master, 'sawtooth', 850, 420, now + 0.3, 0.36, peak * 0.85, 'lowpass', 1600);
  }

  private playVictory(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.tone(context, master, 'triangle', 523.25, 523.25, now, 0.22, peak, null, 0);
    this.tone(context, master, 'triangle', 659.25, 659.25, now + 0.12, 0.22, peak, null, 0);
    this.tone(context, master, 'triangle', 783.99, 783.99, now + 0.24, 0.24, peak, null, 0);
    this.tone(context, master, 'triangle', 1046.5, 1046.5, now + 0.36, 0.3, peak * 1.1, null, 0);
  }

  /** Финальная тема кампании после шестого босса: длинное арпеджио с басом. */
  private playFanfare(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.tone(context, master, 'triangle', 392, 392, now, 0.16, peak, null, 0);
    this.tone(context, master, 'triangle', 523.25, 523.25, now + 0.12, 0.2, peak, null, 0);
    this.tone(context, master, 'triangle', 659.25, 659.25, now + 0.24, 0.22, peak, null, 0);
    this.tone(context, master, 'triangle', 783.99, 783.99, now + 0.38, 0.24, peak, null, 0);
    this.tone(context, master, 'triangle', 1046.5, 1046.5, now + 0.52, 0.36, peak * 1.1, null, 0);
    this.tone(context, master, 'sawtooth', 1046.5, 1046.5, now + 0.78, 0.3, peak * 0.7, 'lowpass', 2400);
    this.tone(context, master, 'triangle', 1318.5, 1318.5, now + 0.78, 0.42, peak * 1.05, null, 0);
    this.tone(context, master, 'sawtooth', 130.81, 130.81, now, 1.05, peak * 0.55, 'lowpass', 420);
  }

  private playDefeat(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.tone(context, master, 'sawtooth', 220, 110, now, 0.26, peak, 'lowpass', 700);
    this.tone(context, master, 'sawtooth', 165, 82, now + 0.2, 0.36, peak * 0.85, 'lowpass', 520);
  }

  private playUiClick(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
  ): void {
    this.tone(context, master, 'square', 880, 660, now, 0.03, peak, 'highpass', 400);
  }

  private playCombo(
    context: AudioContextLike,
    master: GainNodeLike,
    now: number,
    peak: number,
    value: number,
  ): void {
    const step = Math.min(40, Math.max(0, Math.round(value)));
    const base = 520 + step * 30;
    this.tone(context, master, 'sine', base, base * 1.6, now, 0.08, peak, null, 0);
  }

  private tone(
    context: AudioContextLike,
    master: GainNodeLike,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    startTime: number,
    duration: number,
    peak: number,
    filterType: BiquadFilterType | null,
    filterFreq: number,
  ): void {
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    const start = Math.max(1, startFreq);
    const end = Math.max(1, endFreq);

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(start, startTime);
    if (end !== start) {
      oscillator.frequency.exponentialRampToValueAtTime(end, startTime + duration);
    }
    envelope.gain.setValueAtTime(0.0001, startTime);
    envelope.gain.exponentialRampToValueAtTime(
      Math.max(0.0002, peak),
      startTime + Math.min(0.02, duration * 0.3),
    );
    envelope.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    oscillator.connect(envelope);

    if (filterType === null) {
      envelope.connect(master);
    } else {
      const filter = context.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(Math.max(20, filterFreq), startTime);
      filter.Q.value = 0.9;
      envelope.connect(filter);
      filter.connect(master);
    }
    oscillator.start(startTime);
    oscillator.stop(startTime + duration + 0.02);
  }

  private noise(
    context: AudioContextLike,
    master: GainNodeLike,
    startTime: number,
    duration: number,
    peak: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    playbackRate: number,
  ): void {
    const buffer = this.ensureNoiseBuffer(context);
    if (buffer === null) return;
    const source = context.createBufferSource();
    const envelope = context.createGain();
    const filter = context.createBiquadFilter();

    source.buffer = buffer;
    source.playbackRate.setValueAtTime(playbackRate, startTime);
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(20, freqStart), startTime);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(20, freqEnd),
      startTime + duration,
    );
    filter.Q.value = 1;
    envelope.gain.setValueAtTime(0.0001, startTime);
    envelope.gain.exponentialRampToValueAtTime(
      Math.max(0.0002, peak),
      startTime + Math.min(0.015, duration * 0.2),
    );
    envelope.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(master);
    source.start(startTime, 0, Math.min(duration, NOISE_SECONDS));
    source.stop(startTime + duration + 0.02);
  }

  private ensureNoiseBuffer(context: AudioContextLike): AudioBufferLike | null {
    if (this.noiseValue !== null) return this.noiseValue;
    try {
      const length = Math.max(1, Math.floor(context.sampleRate * NOISE_SECONDS));
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const data = buffer.getChannelData(0);
      let seed = 0x9e3779b9;
      for (let i = 0; i < data.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[i] = (seed / 0xffffffff) * 2 - 1;
      }
      this.noiseValue = buffer;
      return buffer;
    } catch {
      return null;
    }
  }
}
