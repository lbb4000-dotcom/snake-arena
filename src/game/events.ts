/**
 * Живые события арены (этап 3А): детерминированный планировщик, метеорит,
 * сундук, охота за головой, безумная лихорадка и королевское сжатие.
 *
 * Планирование и механики используют только переданный Rng и предсозданные
 * буферы: step()/updateChest() не выполняют аллокаций (без new, без литералов
 * объектов и массивов, без замыканий). Рендер-состояние отдаётся геттерами
 * eventState/chestState без DOM.
 *
 * Порядок в World.step: события (этот step) → ввод → мозги → акторы →
 * тела → поедание → магнит → updateChest (сундуки) → коллизии → смерти.
 */
import type { Arena } from '../core/arena';
import type { Rng } from '../core/rng';
import type { SnakeConfig } from '../core/snake';
import type { Actor } from './actor';
import { crystalRadius } from './loot';
import type { LootPool } from './loot';
import type { SignalBuffer } from './signals';

export type EventKind = 'meteor' | 'chest' | 'bounty' | 'frenzy' | 'compression';
export type EventMode = 'classic' | 'treasure';

/** Снимок состояния событий для UI/радара. Объект переиспользуется. */
export interface EventState {
  activeKind: EventKind | null;
  bannerKind: EventKind | null;
  bannerTitle: string;
  bannerSubtitle: string;
  bannerTimer: number;
  markerX: number;
  markerY: number;
  markerKind: EventKind | '';
  timeLeft: number;
}

/** Снимок состояния сундука. Объект переиспользуется. */
export interface ChestState {
  x: number;
  y: number;
  progress: number;
  active: boolean;
  wrapped: boolean;
}

/** Длительность блиц-режима «Охота за сокровищами», секунды. */
export const TREASURE_DURATION = 180;

export const EVENT_FIRST_DELAY = 45;
export const EVENT_INTERVAL_MIN = 45;
export const EVENT_INTERVAL_MAX = 60;
/** Показ баннера события в нижней безопасной зоне, секунды (этап 7А). */
export const BANNER_DURATION = 3.5;

export const METEOR_COUNT = 60;
export const METEOR_DURATION = 6;
export const METEOR_ANGLE_HALF = (Math.PI * 35) / 180;
export const METEOR_R_MIN = 900;
export const METEOR_R_MAX = 2200;
export const METEOR_MASS_MIN = 2;
export const METEOR_MASS_MAX = 4;
export const METEOR_SCORE_PER_MASS = 12;

export const CHEST_RADIUS = 60;
export const CHEST_WRAP_RADIUS = 90;
export const CHEST_WRAP_ANGLE = Math.PI * 1.5;
export const CHEST_HOLD_TIME = 2.5;
export const CHEST_DECAY_RATE = 0.15;
export const CHEST_REWARD_SCORE = 300;
export const CHEST_COINS = 30;
export const CHEST_POTION_KINDS = 6;
export const CHEST_SPAWN_FRACTION = 0.6;
/** Авто-закрытие неоткрытого сундука: событие завершается без награды, секунды. */
export const CHEST_TIMEOUT = 20;

export const BOUNTY_DURATION = 20;
export const BOUNTY_MULTIPLIER = 3;
export const FRENZY_DURATION = 10;
export const COMPRESSION_DURATION = 20;
export const COMPRESSION_TARGET_FRACTION = 0.62;
export const COMPRESSION_MIN_RADIUS = 1700;
export const COMPRESSION_LAST_SECONDS = 30;

export const EVENT_WEIGHT_METEOR = 25;
export const EVENT_WEIGHT_CHEST = 25;
export const EVENT_WEIGHT_BOUNTY = 15;
export const EVENT_WEIGHT_FRENZY = 20;
export const EVENT_WEIGHT_COMPRESSION = 15;
export const EVENT_WEIGHT_CHEST_TREASURE = 50;

const TAU = Math.PI * 2;
const WRAP_ANGLE_BUFFER_SIZE = 2048;
const CHEST_REWARD_TITLE = 'Сундук открыт!';

/** Живая фраза баннера события: заголовок и подпись. */
export interface EventPhrase {
  readonly title: string;
  readonly subtitle: string;
}

/** 3–4 живые фразы на каждое событие (ротация детерминирована). */
export const EVENT_PHRASES: Readonly<Record<EventKind, readonly EventPhrase[]>> = {
  meteor: [
    { title: 'Метеоритный дождь!', subtitle: 'Кристаллы падают в отмеченный сектор' },
    { title: 'Небо горит!', subtitle: 'Кристаллы сыплются в отмеченный сектор — успейте' },
    { title: 'Звёздный ливень!', subtitle: 'Держитесь ближе к метке: сектор ×35°' },
    { title: 'Кристаллопад!', subtitle: 'Метеоры несут кристаллы в отмеченный сектор' },
  ],
  chest: [
    { title: 'Сундук!', subtitle: 'Удерживайтесь в круге 2.5 с или обвейте сундук телом' },
    { title: 'Сюрприз на арене!', subtitle: '2.5 с в круге — и сундук ваш' },
    { title: 'Заветный ящик!', subtitle: 'Обвейте сундук телом, чтобы открыть его вдвое быстрее' },
    { title: 'Лут-сундук!', subtitle: 'Не отпускайте круг 2.5 с — внутри 300 очков и зелье' },
  ],
  bounty: [
    { title: 'Охота за головой!', subtitle: 'Самый жирный бот: награда ×3 за убийство, 20 с' },
    { title: 'Награда за голову!', subtitle: 'Цель отмечена короной: ×3 очков за 20 с' },
    { title: 'Охота объявлена!', subtitle: 'Догоните цель с короной — убийство даст ×3' },
    { title: 'Жирная цель!', subtitle: 'Самый крупный бот в прицеле: 20 с на охоту' },
  ],
  frenzy: [
    { title: 'Безумная лихорадка!', subtitle: 'Бесплатный буст и ×2 пополнение лута, 10 с' },
    { title: 'Дикий буст!', subtitle: '10 с бесплатного ускорения без траты энергии' },
    { title: 'Лихорадка!', subtitle: 'Жмите BOOST без энергии — лут сыплется вдвое чаще' },
    { title: 'Разгон на максимум!', subtitle: '10 с свободы: буст бесплатный, лута ×2' },
  ],
  compression: [
    { title: 'Королевское сжатие!', subtitle: 'Арена сжимается 20 с, оставайтесь внутри' },
    { title: 'Арена сжимается!', subtitle: '20 с — и безопасное кольцо станет меньше' },
    { title: 'Сжатие!', subtitle: 'Держитесь в центре: граница арены наступает' },
    { title: 'Пора домой!', subtitle: 'Кольцо сужается 20 с — не останьтесь за границей' },
  ],
};

/** Подписи награды за сундук (заголовок остаётся «Сундук открыт!»). */
export const CHEST_REWARD_SUBTITLES: readonly string[] = [
  '+300 очков, 30 монет и случайное зелье',
  '+300 очков, 30 монет и сюрприз-зелье в подарок',
  '+300 очков, 30 монет и бонусный эликсир',
];

/** Детерминированный выбор фразы события по номеру показа. */
export function eventPhraseAt(kind: EventKind, index: number): EventPhrase {
  const phrases = EVENT_PHRASES[kind];
  const safe = Number.isFinite(index) && index > 0 ? Math.trunc(index) : 0;
  return phrases[safe % phrases.length] as EventPhrase;
}

/** Детерминированный выбор подписи награды сундука. */
export function chestRewardSubtitleAt(index: number): string {
  const safe = Number.isFinite(index) && index > 0 ? Math.trunc(index) : 0;
  return CHEST_REWARD_SUBTITLES[safe % CHEST_REWARD_SUBTITLES.length] as string;
}

export class EventDirector {
  private readonly rng: Rng;
  private readonly arena: Arena;
  private readonly actors: readonly Actor[];
  private readonly player: Actor;
  private readonly loot: LootPool;
  private readonly mode: EventMode;
  private readonly signals: SignalBuffer | null;

  private nextEventAtValue = EVENT_FIRST_DELAY;
  private currentEvent: EventKind | null = null;
  private lastEventKind: EventKind | null = null;
  private eventTimer = 0;

  private bannerTimerValue = 0;
  private bannerTitleValue = '';
  private bannerSubtitleValue = '';
  private bannerKindValue: EventKind | null = null;
  /** Счётчик показов для детерминированной ротации живых фраз. */
  private phraseSerialValue = 0;

  private markerXValue = 0;
  private markerYValue = 0;
  private markerKindValue: EventKind | '' = '';

  private chestXValue = 0;
  private chestYValue = 0;
  private chestProgressValue = 0;
  private chestTimerValue = 0;
  private chestActiveValue = false;
  private chestWrappedValue = false;

  private bountyTargetIdValue = -1;
  private bountyActiveValue = false;

  private frenzyActiveValue = false;
  private frenzyTimerValue = 0;

  private compressionActiveValue = false;
  private compressionTimerValue = 0;
  private compressionStartRadius = 0;
  private compressionTargetRadius = 0;

  private meteorBaseAngle = 0;
  private meteorSpawned = 0;

  private readonly tempPoint: { x: number; y: number };
  private readonly resetConfig: SnakeConfig;
  private readonly wrapAngles: Float64Array;
  private readonly eventStateValue: EventState;
  private readonly chestStateValue: ChestState;

  constructor(
    rng: Rng,
    arena: Arena,
    actors: readonly Actor[],
    player: Actor,
    loot: LootPool,
    mode: EventMode,
    signals: SignalBuffer | null = null,
  ) {
    this.rng = rng;
    this.arena = arena;
    this.actors = actors;
    this.player = player;
    this.loot = loot;
    this.mode = mode;
    this.signals = signals;
    this.tempPoint = { x: 0, y: 0 };
    this.resetConfig = {
      x: 0,
      y: 0,
      angle: 0,
      speed: 0,
      turnRate: 0,
      thickness: 0,
      startLength: 0,
    };
    this.wrapAngles = new Float64Array(WRAP_ANGLE_BUFFER_SIZE);
    this.eventStateValue = {
      activeKind: null,
      bannerKind: null,
      bannerTitle: '',
      bannerSubtitle: '',
      bannerTimer: 0,
      markerX: 0,
      markerY: 0,
      markerKind: '',
      timeLeft: 0,
    };
    this.chestStateValue = { x: 0, y: 0, progress: 0, active: false, wrapped: false };
  }

  /**
   * Полный сброс событий (новый уровень кампании): активное событие, сундук,
   * охота, лихорадка, сжатие, баннер и маркер снимаются, расписание начинается
   * заново — первое событие через EVENT_FIRST_DELAY секунд от time.
   */
  reset(time: number): void {
    const now = Number.isFinite(time) && time > 0 ? time : 0;
    this.currentEvent = null;
    this.lastEventKind = null;
    this.eventTimer = 0;
    this.nextEventAtValue = now + EVENT_FIRST_DELAY;
    this.bannerTimerValue = 0;
    this.bannerTitleValue = '';
    this.bannerSubtitleValue = '';
    this.bannerKindValue = null;
    this.phraseSerialValue = 0;
    this.markerXValue = 0;
    this.markerYValue = 0;
    this.markerKindValue = '';
    this.chestXValue = 0;
    this.chestYValue = 0;
    this.chestProgressValue = 0;
    this.chestTimerValue = 0;
    this.chestActiveValue = false;
    this.chestWrappedValue = false;
    this.bountyTargetIdValue = -1;
    this.bountyActiveValue = false;
    this.frenzyActiveValue = false;
    this.frenzyTimerValue = 0;
    this.compressionActiveValue = false;
    this.compressionTimerValue = 0;
    this.compressionStartRadius = 0;
    this.compressionTargetRadius = 0;
    this.meteorBaseAngle = 0;
    this.meteorSpawned = 0;
  }

  /**
   * Немедленный запуск конкретного события (тесты, отладка, будущие триггеры
   * кампании). Штатный планировщик использует взвешенный выбор в step().
   */
  startEvent(kind: EventKind, time: number): void {
    if (!Number.isFinite(time) || time < 0) return;
    if (this.currentEvent !== null) this.finishEvent();
    this.beginEvent(kind);
  }

  /**
   * Шаг планировщика и «длительных» событий: метеорит, охота, лихорадка,
   * сжатие, баннеры и метки. Сундук обрабатывается отдельно — updateChest(),
   * чтобы World вызывал его после магнита.
   */
  step(dt: number, time: number): void {
    if (!Number.isFinite(dt) || dt <= 0 || !Number.isFinite(time)) return;

    if (this.bannerTimerValue > 0) {
      this.bannerTimerValue -= dt;
      if (this.bannerTimerValue <= 0) {
        this.bannerTimerValue = 0;
        this.bannerKindValue = null;
        this.bannerTitleValue = '';
        this.bannerSubtitleValue = '';
      }
    }

    if (this.currentEvent === null && time >= this.nextEventAtValue) {
      this.startScheduledEvent(time);
    }
    if (this.currentEvent === null) return;

    this.eventTimer += dt;
    switch (this.currentEvent) {
      case 'meteor':
        this.updateMeteor(time);
        break;
      case 'chest':
        // Прогресс удержания обновляется в updateChest после магнита.
        break;
      case 'bounty':
        this.updateBounty();
        break;
      case 'frenzy':
        this.updateFrenzy(dt);
        break;
      case 'compression':
        this.updateCompression(dt);
        break;
    }
  }

  /**
   * Удержание сундука игроком: 2.5 с в радиусе 60 px, вне радиуса прогресс
   * убывает 0.15/с, обвивание телом (покрытие ≥ 270° в радиусе 90 px) даёт ×2.
   * Награда выдаётся ровно один раз и завершает событие. Неоткрытый сундук
   * исчезает через CHEST_TIMEOUT = 20 с, освобождая расписание событий.
   */
  updateChest(dt: number, time: number): void {
    if (!Number.isFinite(dt) || dt <= 0 || !this.chestActiveValue) return;

    this.chestTimerValue += dt;
    if (this.chestTimerValue >= CHEST_TIMEOUT) {
      // Авто-закрытие: сундук пропадает без награды, событие завершается.
      this.finishEvent();
      return;
    }

    const player = this.player;
    let held = false;
    if (player.alive) {
      const dx = player.snake.x - this.chestXValue;
      const dy = player.snake.y - this.chestYValue;
      held = dx * dx + dy * dy <= CHEST_RADIUS * CHEST_RADIUS;
    }

    if (held) {
      this.chestWrappedValue = this.computeWrapCoverage(player) >= CHEST_WRAP_ANGLE;
      const rate = this.chestWrappedValue ? 2 / CHEST_HOLD_TIME : 1 / CHEST_HOLD_TIME;
      this.chestProgressValue += rate * dt;
    } else {
      this.chestWrappedValue = false;
      this.chestProgressValue -= CHEST_DECAY_RATE * dt;
    }

    if (this.chestProgressValue < 0) this.chestProgressValue = 0;
    if (this.chestProgressValue >= 1) {
      this.chestProgressValue = 1;
      this.rewardChest(time);
    }
  }

  /** Снимок состояния событий (объект переиспользуется). */
  get eventState(): EventState {
    const value = this.eventStateValue;
    value.activeKind = this.currentEvent;
    value.bannerKind = this.bannerKindValue;
    value.bannerTitle = this.bannerTitleValue;
    value.bannerSubtitle = this.bannerSubtitleValue;
    value.bannerTimer = this.bannerTimerValue;
    value.markerX = this.markerXValue;
    value.markerY = this.markerYValue;
    value.markerKind = this.markerKindValue;
    value.timeLeft = this.computeTimeLeft();
    return value;
  }

  /** Снимок состояния сундука (объект переиспользуется). */
  get chestState(): ChestState {
    const value = this.chestStateValue;
    value.x = this.chestXValue;
    value.y = this.chestYValue;
    value.progress = this.chestProgressValue;
    value.active = this.chestActiveValue;
    value.wrapped = this.chestWrappedValue;
    return value;
  }

  get activeKind(): EventKind | null {
    return this.currentEvent;
  }

  get lastKind(): EventKind | null {
    return this.lastEventKind;
  }

  get eventTimerValue(): number {
    return this.eventTimer;
  }

  get nextEventAt(): number {
    return this.nextEventAtValue;
  }

  get bannerKind(): EventKind | null {
    return this.bannerKindValue;
  }

  get bannerTitle(): string {
    return this.bannerTitleValue;
  }

  get bannerSubtitle(): string {
    return this.bannerSubtitleValue;
  }

  get bannerTimer(): number {
    return this.bannerTimerValue;
  }

  get markerX(): number {
    return this.markerXValue;
  }

  get markerY(): number {
    return this.markerYValue;
  }

  get markerKind(): EventKind | '' {
    return this.markerKindValue;
  }

  /** Остаток активного события в секундах; 0 для сундука и без события. */
  get timeLeft(): number {
    return this.computeTimeLeft();
  }

  get chestX(): number {
    return this.chestXValue;
  }

  get chestY(): number {
    return this.chestYValue;
  }

  get chestProgress(): number {
    return this.chestProgressValue;
  }

  /** Время с момента появления сундука, секунды (для таймаута 20 с и хэша). */
  get chestTimer(): number {
    return this.chestTimerValue;
  }

  isChestActive(): boolean {
    return this.chestActiveValue;
  }

  isChestWrapped(): boolean {
    return this.chestWrappedValue;
  }

  isFrenzyActive(): boolean {
    return this.frenzyActiveValue;
  }

  get frenzyTimer(): number {
    return this.frenzyTimerValue;
  }

  isCompressionActive(): boolean {
    return this.compressionActiveValue;
  }

  get compressionTimer(): number {
    return this.compressionTimerValue;
  }

  get compressionStartRadiusValue(): number {
    return this.compressionStartRadius;
  }

  get compressionTargetRadiusValue(): number {
    return this.compressionTargetRadius;
  }

  getBountyTargetId(): number {
    return this.bountyTargetIdValue;
  }

  isBountyActive(): boolean {
    return this.bountyActiveValue;
  }

  /** Досрочное завершение охоты (цель убита); маркер и флаг снимаются. */
  cancelBounty(): void {
    this.bountyActiveValue = false;
    if (this.currentEvent === 'bounty') this.finishEvent();
  }

  /**
   * Разрешено ли «Королевское сжатие»: только в блиц-режиме treasure
   * и только в последние 30 с из 180.
   */
  canStartCompression(time: number): boolean {
    return (
      this.mode === 'treasure' && time >= TREASURE_DURATION - COMPRESSION_LAST_SECONDS
    );
  }

  private computeTimeLeft(): number {
    switch (this.currentEvent) {
      case 'meteor':
        return Math.max(0, METEOR_DURATION - this.eventTimer);
      case 'bounty':
        return Math.max(0, BOUNTY_DURATION - this.eventTimer);
      case 'frenzy':
        return Math.max(0, FRENZY_DURATION - this.eventTimer);
      case 'compression':
        return Math.max(0, COMPRESSION_DURATION - this.eventTimer);
      default:
        return 0;
    }
  }

  private startScheduledEvent(time: number): void {
    const kind = this.rollKind(time);
    this.beginEvent(kind);
    this.nextEventAtValue = time + this.rng.range(EVENT_INTERVAL_MIN, EVENT_INTERVAL_MAX);
  }

  private beginEvent(kind: EventKind): void {
    this.currentEvent = kind;
    this.lastEventKind = kind;
    this.eventTimer = 0;
    const phrase = eventPhraseAt(kind, this.phraseSerialValue);
    this.phraseSerialValue++;
    this.bannerKindValue = kind;
    this.bannerTitleValue = phrase.title;
    this.bannerSubtitleValue = phrase.subtitle;
    this.bannerTimerValue = BANNER_DURATION;
    this.markerKindValue = kind;

    switch (kind) {
      case 'meteor':
        this.startMeteor();
        break;
      case 'chest':
        this.startChest();
        break;
      case 'bounty':
        this.startBounty();
        break;
      case 'frenzy':
        this.startFrenzy();
        break;
      case 'compression':
        this.startCompression();
        break;
    }
  }

  /**
   * Взвешенный выбор без повтора предыдущего типа. Веса этапа 3А:
   * meteor 25, chest 25 (в treasure 50), bounty 15, frenzy 20, compression 15
   * (compression только в treasure в последние 30 с). Один вызов rng.
   */
  private rollKind(time: number): EventKind {
    const treasure = this.mode === 'treasure';
    const last = this.lastEventKind;
    const allowMeteor = last !== 'meteor';
    const allowChest = last !== 'chest';
    const allowBounty = last !== 'bounty';
    const allowFrenzy = last !== 'frenzy';
    const allowCompression = last !== 'compression' && this.canStartCompression(time);
    const weightChest = treasure ? EVENT_WEIGHT_CHEST_TREASURE : EVENT_WEIGHT_CHEST;

    let total = 0;
    if (allowMeteor) total += EVENT_WEIGHT_METEOR;
    if (allowChest) total += weightChest;
    if (allowBounty) total += EVENT_WEIGHT_BOUNTY;
    if (allowFrenzy) total += EVENT_WEIGHT_FRENZY;
    if (allowCompression) total += EVENT_WEIGHT_COMPRESSION;
    if (total <= 0) return 'meteor';

    let roll = this.rng.range(0, total);
    if (allowMeteor) {
      if (roll < EVENT_WEIGHT_METEOR) return 'meteor';
      roll -= EVENT_WEIGHT_METEOR;
    }
    if (allowChest) {
      if (roll < weightChest) return 'chest';
      roll -= weightChest;
    }
    if (allowBounty) {
      if (roll < EVENT_WEIGHT_BOUNTY) return 'bounty';
      roll -= EVENT_WEIGHT_BOUNTY;
    }
    if (allowFrenzy) {
      if (roll < EVENT_WEIGHT_FRENZY) return 'frenzy';
      roll -= EVENT_WEIGHT_FRENZY;
    }
    if (allowCompression) return 'compression';
    if (allowMeteor) return 'meteor';
    if (allowChest) return 'chest';
    if (allowBounty) return 'bounty';
    return 'frenzy';
  }

  private startMeteor(): void {
    this.meteorBaseAngle = this.rng.range(0, TAU);
    this.meteorSpawned = 0;
    const limit = Math.max(0, this.arena.radius - 20);
    const centerDist = Math.min((METEOR_R_MIN + METEOR_R_MAX) * 0.5, limit);
    this.markerXValue = Math.cos(this.meteorBaseAngle) * centerDist;
    this.markerYValue = Math.sin(this.meteorBaseAngle) * centerDist;
  }

  private updateMeteor(time: number): void {
    const desired = Math.min(
      METEOR_COUNT,
      Math.floor((this.eventTimer / METEOR_DURATION) * METEOR_COUNT),
    );
    while (this.meteorSpawned < desired) {
      if (!this.spawnMeteorCrystal(time)) {
        this.meteorSpawned = desired;
        break;
      }
      this.meteorSpawned++;
    }
    if (this.eventTimer >= METEOR_DURATION) {
      while (this.meteorSpawned < METEOR_COUNT) {
        if (!this.spawnMeteorCrystal(time)) break;
        this.meteorSpawned++;
      }
      this.finishEvent();
    }
  }

  /** Один кристалл метеорита: сектор ±35°, радиус 900–2200, масса 2–4. */
  private spawnMeteorCrystal(time: number): boolean {
    if (this.loot.activeCount >= this.loot.capacity) return false;
    const spread = this.rng.range(-METEOR_ANGLE_HALF, METEOR_ANGLE_HALF);
    const angle = this.meteorBaseAngle + spread;
    const mass = this.rng.int(METEOR_MASS_MIN, METEOR_MASS_MAX);
    const radius = crystalRadius(mass);
    const limit = this.arena.radius - radius - 4;
    if (limit <= 0) return false;
    const maxDist = Math.min(METEOR_R_MAX, limit);
    const minDist = Math.min(METEOR_R_MIN, maxDist);
    const dist = maxDist > minDist ? this.rng.range(minDist, maxDist) : maxDist;
    return (
      this.loot.spawnCrystal(
        Math.cos(angle) * dist,
        Math.sin(angle) * dist,
        mass,
        mass * METEOR_SCORE_PER_MASS,
        time,
      ) !== null
    );
  }

  private startChest(): void {
    const angle = this.rng.range(0, TAU);
    const dist = Math.sqrt(this.rng.next()) * this.arena.radius * CHEST_SPAWN_FRACTION;
    this.chestXValue = Math.cos(angle) * dist;
    this.chestYValue = Math.sin(angle) * dist;
    this.chestProgressValue = 0;
    this.chestTimerValue = 0;
    this.chestActiveValue = true;
    this.chestWrappedValue = false;
    this.markerXValue = this.chestXValue;
    this.markerYValue = this.chestYValue;
  }

  /** Награда ровно один раз: +300 очков, 30 монет и случайное зелье. */
  private rewardChest(time: number): void {
    this.chestActiveValue = false;
    this.chestWrappedValue = false;
    if (this.signals !== null) {
      this.signals.push('chest', this.chestXValue, this.chestYValue, CHEST_REWARD_SCORE);
    }

    if (this.player.alive) {
      this.player.score += CHEST_REWARD_SCORE;
      this.player.chests++;
      this.player.chestScore += CHEST_REWARD_SCORE;
    }

    for (let i = 0; i < CHEST_COINS; i++) {
      if (this.loot.activeCount >= this.loot.capacity) break;
      const angle = this.rng.range(0, TAU);
      const dist = this.rng.range(0, 40);
      this.loot.spawnCoin(
        this.chestXValue + Math.cos(angle) * dist,
        this.chestYValue + Math.sin(angle) * dist,
        time,
      );
    }

    if (this.loot.activeCount < this.loot.capacity) {
      const variant = this.rng.int(0, CHEST_POTION_KINDS - 1);
      this.loot.spawnPotion(this.chestXValue, this.chestYValue, variant, time);
    }

    this.bannerKindValue = 'chest';
    this.bannerTitleValue = CHEST_REWARD_TITLE;
    this.bannerSubtitleValue = chestRewardSubtitleAt(this.phraseSerialValue);
    this.phraseSerialValue++;
    this.bannerTimerValue = BANNER_DURATION;
    this.finishEvent();
  }

  /**
   * Покрытие сундука телом игрока: суммарный угловой охват точек тела
   * в радиусе 90 px. Точная сортировка углов на месте (без subarray/sort
   * с замыканием), поэтому метод zero-GC и детерминирован.
   */
  private computeWrapCoverage(actor: Actor): number {
    const snake = actor.snake;
    const step = snake.thickness * 0.5;
    const length = snake.length;
    const angles = this.wrapAngles;
    let count = 0;

    for (let d = 0; d <= length && count < angles.length; d += step) {
      if (!snake.getBodyPointAtDistance(d, this.tempPoint)) break;
      const dx = this.tempPoint.x - this.chestXValue;
      const dy = this.tempPoint.y - this.chestYValue;
      if (dx * dx + dy * dy <= CHEST_WRAP_RADIUS * CHEST_WRAP_RADIUS) {
        angles[count] = Math.atan2(dy, dx);
        count++;
      }
    }
    if (count < 3) return 0;

    for (let i = 1; i < count; i++) {
      const value = angles[i] as number;
      let j = i - 1;
      while (j >= 0 && (angles[j] as number) > value) {
        angles[j + 1] = angles[j] as number;
        j--;
      }
      angles[j + 1] = value;
    }

    let maxGap = (angles[0] as number) + TAU - (angles[count - 1] as number);
    for (let i = 1; i < count; i++) {
      const gap = (angles[i] as number) - (angles[i - 1] as number);
      if (gap > maxGap) maxGap = gap;
    }
    return TAU - maxGap;
  }

  private startBounty(): void {
    let maxMass = -1;
    let candidateCount = 0;
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (!actor.alive || actor.isPlayer) continue;
      candidateCount++;
      if (actor.mass > maxMass) maxMass = actor.mass;
    }
    if (candidateCount === 0) {
      this.finishEvent();
      return;
    }

    let bestCount = 0;
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (!actor.alive || actor.isPlayer || actor.mass !== maxMass) continue;
      bestCount++;
    }
    const pick = this.rng.int(0, bestCount - 1);
    let index = 0;
    let target: Actor | null = null;
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (!actor.alive || actor.isPlayer || actor.mass !== maxMass) continue;
      if (index === pick) {
        target = actor;
        break;
      }
      index++;
    }
    if (target === null) {
      this.finishEvent();
      return;
    }
    this.bountyTargetIdValue = target.snake.id;
    this.bountyActiveValue = true;
    this.markerXValue = target.snake.x;
    this.markerYValue = target.snake.y;
  }

  private updateBounty(): void {
    if (this.eventTimer >= BOUNTY_DURATION || !this.bountyActiveValue) {
      this.bountyActiveValue = false;
      this.finishEvent();
      return;
    }
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (!actor.alive || actor.snake.id !== this.bountyTargetIdValue) continue;
      this.markerXValue = actor.snake.x;
      this.markerYValue = actor.snake.y;
      return;
    }
    this.bountyActiveValue = false;
    this.finishEvent();
  }

  private startFrenzy(): void {
    this.frenzyActiveValue = true;
    this.frenzyTimerValue = 0;
    const player = this.player;
    this.markerXValue = player.alive ? player.snake.x : 0;
    this.markerYValue = player.alive ? player.snake.y : 0;
  }

  private updateFrenzy(dt: number): void {
    this.frenzyTimerValue += dt;
    const player = this.player;
    if (player.alive) {
      this.markerXValue = player.snake.x;
      this.markerYValue = player.snake.y;
    }
    if (this.frenzyTimerValue >= FRENZY_DURATION) {
      this.frenzyActiveValue = false;
      this.finishEvent();
    }
  }

  private startCompression(): void {
    this.compressionActiveValue = true;
    this.compressionTimerValue = 0;
    this.compressionStartRadius = this.arena.radius;
    const target = Math.max(
      COMPRESSION_MIN_RADIUS,
      this.compressionStartRadius * COMPRESSION_TARGET_FRACTION,
    );
    this.compressionTargetRadius = Math.min(this.compressionStartRadius, target);
    this.markerXValue = 0;
    this.markerYValue = 0;
  }

  private updateCompression(dt: number): void {
    this.compressionTimerValue += dt;
    const t = Math.min(1, this.compressionTimerValue / COMPRESSION_DURATION);
    const radius =
      this.compressionStartRadius +
      (this.compressionTargetRadius - this.compressionStartRadius) * t;
    if (radius < this.arena.radius) this.arena.radius = radius;
    this.enforceBounds();
    if (t >= 1) {
      if (this.compressionTargetRadius < this.arena.radius) {
        this.arena.radius = this.compressionTargetRadius;
      }
      this.compressionActiveValue = false;
      this.finishEvent();
    }
  }

  /**
   * Держит акторов и лут внутри текущего радиуса арены. Змея, чья голова
   * вышла за границу, пересоздаётся на границе через reset с предсозданным
   * конфигом (без аллокаций в шаге).
   */
  private enforceBounds(): void {
    const radius = this.arena.radius;
    const config = this.resetConfig;

    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i] as Actor;
      if (!actor.alive) continue;
      const snake = actor.snake;
      const margin = snake.headRadius + 2;
      const limit = radius - margin;
      if (limit > 0 && snake.x * snake.x + snake.y * snake.y <= limit * limit) continue;
      this.arena.clampInto(snake.x, snake.y, margin, this.tempPoint);
      config.x = this.tempPoint.x;
      config.y = this.tempPoint.y;
      config.angle = snake.angle;
      config.speed = snake.speed;
      config.turnRate = snake.turnRate;
      config.thickness = snake.thickness;
      config.startLength = snake.length;
      snake.reset(config);
    }

    const loot = this.loot;
    for (let i = 0; i < loot.capacity; i++) {
      const item = loot.pool.getAt(i);
      if (!item.active) continue;
      const margin = item.radius + 2;
      this.arena.clampInto(item.x, item.y, margin, this.tempPoint);
      if (item.x === this.tempPoint.x && item.y === this.tempPoint.y) continue;
      item.x = this.tempPoint.x;
      item.y = this.tempPoint.y;
      loot.updateGrid(item);
    }
  }

  /** Завершение события: механики и маркер снимаются, баннер живёт свои 2 с. */
  private finishEvent(): void {
    this.currentEvent = null;
    this.eventTimer = 0;
    this.chestActiveValue = false;
    this.chestWrappedValue = false;
    this.chestProgressValue = 0;
    this.chestTimerValue = 0;
    this.bountyActiveValue = false;
    this.bountyTargetIdValue = -1;
    this.frenzyActiveValue = false;
    this.compressionActiveValue = false;
    this.markerXValue = 0;
    this.markerYValue = 0;
    this.markerKindValue = '';
  }
}
