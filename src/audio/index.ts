/** Публичный API звукового слоя этапа 4C2. */
export {
  AudioEngine,
  MAX_VOICES,
  PAUSED_GAIN_FACTOR,
  SIGNAL_SOUND,
  SOUND_KINDS,
  campaignVictorySound,
} from './synth';
export type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextFactory,
  AudioContextLike,
  AudioEngineOptions,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
  SoundKind,
  SoundOptions,
} from './synth';
export {
  HAPTIC_KINDS,
  HAPTIC_PATTERNS,
  Haptics,
  SIGNAL_HAPTIC,
} from './haptics';
export type { HapticKind, HapticsOptions, VibrateFunction } from './haptics';
