/**
 * Кампания этапа 3Б-2: шесть детерминированных уровней и состояние фаз
 * collect → siren → boss → victory → (следующий уровень | complete).
 *
 * Модуль не использует DOM, таймеры и Math.random. Все данные уровней —
 * константы; tick() и геттеры не выполняют аллокаций, объект CampaignState
 * переиспользуется. Смерти, респавн и спавн боссов — в World.
 */
import type { BossKind } from './boss';
import { BOSS_DEFINITIONS } from './bosses';

export type CampaignPhase =
  | 'collect'
  | 'siren'
  | 'boss'
  | 'victory'
  | 'defeat'
  | 'complete';

/** Снимок состояния кампании для UI. Объект переиспользуется. */
export interface CampaignState {
  /** true только для World с mode = 'campaign'; иначе снимок пустой. */
  active: boolean;
  level: number;
  phase: CampaignPhase;
  lives: number;
  massProgress: number;
  sirenTimer: number;
  victoryTimer: number;
  levelCoins: number;
  campaignCoins: number;
  campaignComplete: boolean;
  levelComplete: boolean;
  fanfare: boolean;
  bossIndex: number;
  botCount: number;
  targetMass: number;
  bannerTitle: string;
  bannerSubtitle: string;
  bannerTimer: number;
}

export interface CampaignLevelData {
  readonly index: number;
  readonly bossIndex: number;
  readonly kind: BossKind;
  readonly bossTitle: string;
  readonly targetMass: number;
  readonly botCount: number;
  readonly arenaRadius: number;
  readonly lootTarget: number;
}

export const CAMPAIGN_LEVEL_COUNT = 6;
/** Жизни на уровень. */
export const CAMPAIGN_LIVES = 3;
/** Максимум ботов среди шести уровней (уровень 6). */
export const CAMPAIGN_MAX_BOTS = 12;
/** Длительность сирены перед появлением босса, секунды. */
export const CAMPAIGN_SIREN_DURATION = 2;
/** Длительность фанфары после победы над боссом, секунды. */
export const CAMPAIGN_VICTORY_DURATION = 2;
/** Дистанция спавна босса от игрока, px. */
export const CAMPAIGN_BOSS_SPAWN_DISTANCE = 1800;
/** Награда за пройденный уровень. */
export const CAMPAIGN_SCORE_REWARD = 500;
export const CAMPAIGN_COIN_REWARD = 100;
/** Неуязвимость после смерти в бою с боссом, секунды. */
export const CAMPAIGN_RESPAWN_INVULN = 2.5;
/** Неуязвимость при выходе босса на арену, секунды. */
export const CAMPAIGN_BOSS_ENTRY_INVULN = 2.5;
/** Неуязвимость при старте уровня (как при обычном респавне), секунды. */
export const CAMPAIGN_LEVEL_START_INVULN = 1.5;
/** Длительность баннеров сирены/победы/поражения, секунды (этап 7А). */
export const CAMPAIGN_BANNER_DURATION = 3.5;
/** Допуск сравнения таймеров, чтобы 2.0 с не превращались в 2.0167 с. */
export const CAMPAIGN_TIMER_EPSILON = 1e-9;

export const CAMPAIGN_TRANSITION_NONE = 0;
export const CAMPAIGN_TRANSITION_SIREN = 1;
export const CAMPAIGN_TRANSITION_BOSS = 2;
export const CAMPAIGN_TRANSITION_VICTORY_END = 3;

export const CAMPAIGN_SIREN_TITLE = 'ВНИМАНИЕ: БОСС!';
export const CAMPAIGN_VICTORY_TITLE = 'УРОВЕНЬ ПРОЙДЕН!';
export const CAMPAIGN_DEFEAT_TITLE = 'ПОРАЖЕНИЕ';
export const CAMPAIGN_COMPLETE_TITLE = 'КАМПАНИЯ ПРОЙДЕНА!';

/** Живые фразы рации/баннеров кампании (ротация детерминирована). */
export const CAMPAIGN_SIREN_SUBTITLES: readonly string[] = [
  'Босс уже близко — приготовьтесь',
  'Сирена воет: на арене появился босс',
  'Крупная цель на радаре — соберитесь!',
  'Босс вышел на охоту, держите дистанцию',
];
export const CAMPAIGN_VICTORY_SUBTITLES: readonly string[] = [
  '+500 очков и +100 монет кампании',
  'Босс повержен! +500 очков и +100 монет',
  'Чистая победа: +500 очков, +100 монет кампании',
  'Арена свободна! Награда: +500 очков и +100 монет',
];
export const CAMPAIGN_DEFEAT_SUBTITLES: readonly string[] = [
  'Жизни закончились — уровень можно повторить',
  'Босс оказался сильнее — попробуйте ещё раз',
  'Ничего страшного: прокачайтесь в Гараже и возвращайтесь',
  'Поражение — не конец: «Ещё раз» или «В Гараж»',
];
export const CAMPAIGN_COMPLETE_SUBTITLES: readonly string[] = [
  'Все шесть боссов повержены',
  'Кампания пройдена! Шесть боссов позади',
  'Легенда арены: все шесть боссов повержены',
  'Финальный босс пал — кампания пройдена!',
];
export const CAMPAIGN_SIREN_SUBTITLE = CAMPAIGN_SIREN_SUBTITLES[0] as string;
export const CAMPAIGN_VICTORY_SUBTITLE = CAMPAIGN_VICTORY_SUBTITLES[0] as string;
export const CAMPAIGN_DEFEAT_SUBTITLE = CAMPAIGN_DEFEAT_SUBTITLES[0] as string;
export const CAMPAIGN_COMPLETE_SUBTITLE = CAMPAIGN_COMPLETE_SUBTITLES[0] as string;

/** Детерминированный выбор фразы из списка по номеру показа. */
export function campaignPhraseAt(list: readonly string[], index: number): string {
  if (list.length === 0) return '';
  const safe = Number.isFinite(index) && index > 0 ? Math.trunc(index) : 0;
  return list[safe % list.length] as string;
}

function bossDefinitionAt(index: number): { kind: BossKind; title: string } {
  const definition = BOSS_DEFINITIONS[index];
  if (definition === undefined) {
    throw new RangeError(`Campaign: нет определения босса с индексом ${index}`);
  }
  return definition;
}

function makeLevel(
  index: number,
  bossIndex: number,
  targetMass: number,
  botCount: number,
  arenaRadius: number,
  lootTarget: number,
): CampaignLevelData {
  const definition = bossDefinitionAt(bossIndex);
  return {
    index,
    bossIndex,
    kind: definition.kind,
    bossTitle: definition.title,
    targetMass,
    botCount,
    arenaRadius,
    lootTarget,
  };
}

/** Детерминированные настройки шести уровней кампании. */
export const CAMPAIGN_LEVELS: readonly CampaignLevelData[] = [
  makeLevel(1, 0, 400, 6, 2800, 350),
  makeLevel(2, 1, 600, 7, 2700, 380),
  makeLevel(3, 2, 850, 8, 2600, 420),
  makeLevel(4, 3, 1100, 9, 2500, 460),
  makeLevel(5, 4, 1400, 10, 2400, 500),
  makeLevel(6, 5, 1800, 12, 2300, 550),
];

/** Проверяет номер уровня 1..6 и возвращает его данные. */
export function campaignLevelData(level: number): CampaignLevelData {
  if (!Number.isInteger(level) || level < 1 || level > CAMPAIGN_LEVEL_COUNT) {
    throw new RangeError(
      `Campaign: уровень должен быть целым в [1, ${CAMPAIGN_LEVEL_COUNT}], получено ${level}`,
    );
  }
  const data = CAMPAIGN_LEVELS[level - 1];
  if (data === undefined) {
    throw new RangeError(`Campaign: нет данных уровня ${level}`);
  }
  return data;
}

/** Числовой код фазы для stateHash. */
export function campaignPhaseCode(phase: CampaignPhase): number {
  switch (phase) {
    case 'collect':
      return 1;
    case 'siren':
      return 2;
    case 'boss':
      return 3;
    case 'victory':
      return 4;
    case 'defeat':
      return 5;
    case 'complete':
      return 6;
  }
}

/** Пустой снимок для classic/treasure (объект переиспользуется World). */
export function createCampaignState(): CampaignState {
  return {
    active: false,
    level: 0,
    phase: 'collect',
    lives: 0,
    massProgress: 0,
    sirenTimer: 0,
    victoryTimer: 0,
    levelCoins: 0,
    campaignCoins: 0,
    campaignComplete: false,
    levelComplete: false,
    fanfare: false,
    bossIndex: -1,
    botCount: 0,
    targetMass: 0,
    bannerTitle: '',
    bannerSubtitle: '',
    bannerTimer: 0,
  };
}

/**
 * Состояние кампании: уровень, фаза, жизни, таймеры, награды и баннеры.
 * tick() двигает только таймеры и фазы; спавн боссов и сброс акторов
 * выполняет World по коду перехода.
 */
export class Campaign {
  private levelValue = 1;
  private phaseValue: CampaignPhase = 'collect';
  private livesValue = CAMPAIGN_LIVES;
  private massProgressValue = 0;
  private sirenTimerValue = 0;
  private victoryTimerValue = 0;
  private levelCoinsValue = 0;
  private campaignCoinsValue = 0;
  private campaignCompleteValue = false;
  private levelCompleteValue = false;
  private fanfareValue = false;
  private bossIndexValue = 0;
  private botCountValue = 0;
  private targetMassValue = 0;
  private bannerTitleValue = '';
  private bannerSubtitleValue = '';
  private bannerTimerValue = 0;
  private phraseSerialValue = 0;
  private extraLivesValue = 0;
  private readonly stateValue: CampaignState;

  constructor(level = 1) {
    this.stateValue = createCampaignState();
    this.startCampaign(level);
  }

  get level(): number {
    return this.levelValue;
  }

  get phase(): CampaignPhase {
    return this.phaseValue;
  }

  get lives(): number {
    return this.livesValue;
  }

  get massProgress(): number {
    return this.massProgressValue;
  }

  get sirenTimer(): number {
    return this.sirenTimerValue;
  }

  get victoryTimer(): number {
    return this.victoryTimerValue;
  }

  get levelCoins(): number {
    return this.levelCoinsValue;
  }

  get campaignCoins(): number {
    return this.campaignCoinsValue;
  }

  get campaignComplete(): boolean {
    return this.campaignCompleteValue;
  }

  get levelComplete(): boolean {
    return this.levelCompleteValue;
  }

  get fanfare(): boolean {
    return this.fanfareValue;
  }

  get bossIndex(): number {
    return this.bossIndexValue;
  }

  get botCount(): number {
    return this.botCountValue;
  }

  get targetMass(): number {
    return this.targetMassValue;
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

  /** Данные текущего уровня (детерминированная константа). */
  get levelData(): CampaignLevelData {
    return campaignLevelData(this.levelValue);
  }

  /** Снимок для UI; объект переиспользуется. */
  get state(): CampaignState {
    const value = this.stateValue;
    value.active = true;
    value.level = this.levelValue;
    value.phase = this.phaseValue;
    value.lives = this.livesValue;
    value.massProgress = this.massProgressValue;
    value.sirenTimer = this.sirenTimerValue;
    value.victoryTimer = this.victoryTimerValue;
    value.levelCoins = this.levelCoinsValue;
    value.campaignCoins = this.campaignCoinsValue;
    value.campaignComplete = this.campaignCompleteValue;
    value.levelComplete = this.levelCompleteValue;
    value.fanfare = this.fanfareValue;
    value.bossIndex = this.bossIndexValue;
    value.botCount = this.botCountValue;
    value.targetMass = this.targetMassValue;
    value.bannerTitle = this.bannerTitleValue;
    value.bannerSubtitle = this.bannerSubtitleValue;
    value.bannerTimer = this.bannerTimerValue;
    return value;
  }

  /** Новый заход: сброс монет кампании и признака завершения. */
  startCampaign(level = 1): void {
    this.campaignCoinsValue = 0;
    this.campaignCompleteValue = false;
    this.phraseSerialValue = 0;
    this.startLevel(level);
  }

  /** Этап 7В: дополнительные жизни от Эгиды Титана (0..1). */
  get extraLives(): number {
    return this.extraLivesValue;
  }

  /**
   * Устанавливает бонус жизней (Эгида Титана): старт уровня даёт
   * `CAMPAIGN_LIVES + extraLives`; разница сразу применяется к текущим
   * жизням, пока они не исчерпаны. Снятие бонуса (delta < 0) не опускает
   * текущие жизни ниже 1: иначе в фазе boss игрок остался бы с lives=0 без
   * поражения; повторное надевание снова добавляет бонус (максимум
   * `CAMPAIGN_LIVES + extraLives` на старте уровня).
   */
  setExtraLives(extra: number): void {
    const next = Number.isFinite(extra) ? Math.max(0, Math.min(1, Math.trunc(extra))) : 0;
    if (next === this.extraLivesValue) return;
    const delta = next - this.extraLivesValue;
    this.extraLivesValue = next;
    if (this.livesValue > 0) {
      const adjusted = this.livesValue + delta;
      this.livesValue = delta < 0 ? Math.max(1, adjusted) : Math.max(0, adjusted);
    }
  }

  /** Начало/перезапуск уровня: collect, 3 жизни (+бонус), нулевые таймеры и награды. */
  startLevel(level: number): void {
    const data = campaignLevelData(level);
    this.levelValue = data.index;
    this.phaseValue = 'collect';
    this.livesValue = CAMPAIGN_LIVES + this.extraLivesValue;
    this.massProgressValue = 0;
    this.sirenTimerValue = 0;
    this.victoryTimerValue = 0;
    this.levelCoinsValue = 0;
    this.levelCompleteValue = false;
    this.fanfareValue = false;
    this.bossIndexValue = data.bossIndex;
    this.botCountValue = data.botCount;
    this.targetMassValue = data.targetMass;
    this.bannerTitleValue = '';
    this.bannerSubtitleValue = '';
    this.bannerTimerValue = 0;
  }

  /** Перезапуск текущего уровня по кнопке «Заново» (монеты кампании сохраняются). */
  restartLevel(): void {
    this.campaignCompleteValue = false;
    this.startLevel(this.levelValue);
  }

  /** Прогресс набора массы 0..1; вне collect фиксируется на 1. */
  updateMass(mass: number): void {
    if (this.phaseValue !== 'collect') return;
    const target = this.targetMassValue;
    let progress = target > 0 ? mass / target : 1;
    if (!Number.isFinite(progress) || progress < 0) progress = 0;
    if (progress > 1) progress = 1;
    this.massProgressValue = progress;
  }

  /**
   * Шаг таймеров и фаз. Возвращает код перехода, который World превращает
   * в спавн босса, снятие ботов, следующий уровень или complete.
   */
  tick(dt: number, mass: number, playerAlive: boolean): number {
    if (!Number.isFinite(dt) || dt <= 0) return CAMPAIGN_TRANSITION_NONE;
    if (this.bannerTimerValue > 0) {
      this.bannerTimerValue -= dt;
      if (this.bannerTimerValue < 0) this.bannerTimerValue = 0;
    }

    if (this.phaseValue === 'collect') {
      this.updateMass(mass);
      if (playerAlive && this.targetMassValue > 0 && mass >= this.targetMassValue) {
        this.beginSiren();
        return CAMPAIGN_TRANSITION_SIREN;
      }
      return CAMPAIGN_TRANSITION_NONE;
    }
    if (this.phaseValue === 'siren') {
      this.sirenTimerValue -= dt;
      if (this.sirenTimerValue <= CAMPAIGN_TIMER_EPSILON) {
        this.beginBoss();
        return CAMPAIGN_TRANSITION_BOSS;
      }
      return CAMPAIGN_TRANSITION_NONE;
    }
    if (this.phaseValue === 'victory') {
      this.victoryTimerValue -= dt;
      if (this.victoryTimerValue <= CAMPAIGN_TIMER_EPSILON) {
        this.victoryTimerValue = 0;
        return CAMPAIGN_TRANSITION_VICTORY_END;
      }
    }
    return CAMPAIGN_TRANSITION_NONE;
  }

  /** Сирена: 2 с, баннер «ВНИМАНИЕ: БОСС!», масса зафиксирована на 100%. */
  beginSiren(): void {
    this.phaseValue = 'siren';
    this.sirenTimerValue = CAMPAIGN_SIREN_DURATION;
    this.massProgressValue = 1;
    this.fanfareValue = false;
    this.setBanner(
      CAMPAIGN_SIREN_TITLE,
      campaignPhraseAt(CAMPAIGN_SIREN_SUBTITLES, this.phraseSerialValue++),
    );
  }

  /** Босс на арене; баннер сирены снимается. */
  beginBoss(): void {
    this.phaseValue = 'boss';
    this.sirenTimerValue = 0;
    this.setBanner('', '');
  }

  /** Победа: +500 очков начисляет World, +100 монет — кампания. */
  beginVictory(): void {
    this.phaseValue = 'victory';
    this.victoryTimerValue = CAMPAIGN_VICTORY_DURATION;
    this.levelCompleteValue = true;
    this.levelCoinsValue += CAMPAIGN_COIN_REWARD;
    this.campaignCoinsValue += CAMPAIGN_COIN_REWARD;
    // Шестой босс повержен — кампания пройдена уже во время фанфары.
    if (this.levelValue === CAMPAIGN_LEVEL_COUNT) this.campaignCompleteValue = true;
    this.fanfareValue = true;
    this.setBanner(
      CAMPAIGN_VICTORY_TITLE,
      campaignPhraseAt(CAMPAIGN_VICTORY_SUBTITLES, this.phraseSerialValue++),
    );
  }

  /** Потеря жизни в бою с боссом; на нуле — defeat и вечный баннер поражения. */
  loseLife(): number {
    if (this.phaseValue !== 'boss') return this.livesValue;
    if (this.livesValue > 0) this.livesValue--;
    if (this.livesValue === 0) {
      this.phaseValue = 'defeat';
      this.sirenTimerValue = 0;
      this.victoryTimerValue = 0;
      this.fanfareValue = false;
      this.setBanner(
        CAMPAIGN_DEFEAT_TITLE,
        campaignPhraseAt(CAMPAIGN_DEFEAT_SUBTITLES, this.phraseSerialValue++),
      );
    }
    return this.livesValue;
  }

  /** Финал кампании после победы на шестом уровне. */
  beginComplete(): void {
    this.phaseValue = 'complete';
    this.campaignCompleteValue = true;
    this.victoryTimerValue = 0;
    this.fanfareValue = true;
    this.setBanner(
      CAMPAIGN_COMPLETE_TITLE,
      campaignPhraseAt(CAMPAIGN_COMPLETE_SUBTITLES, this.phraseSerialValue++),
    );
  }

  private setBanner(title: string, subtitle: string): void {
    this.bannerTitleValue = title;
    this.bannerSubtitleValue = subtitle;
    this.bannerTimerValue = title.length > 0 ? CAMPAIGN_BANNER_DURATION : 0;
  }
}
