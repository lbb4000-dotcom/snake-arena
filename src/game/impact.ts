/**
 * Боевой импакт этапа 7А: пул всплывающих текстов снятия брони/потери уровня,
 * длительности вспышек и тряски. Модуль чистый: без DOM и аллокаций в шаге.
 *
 * Тексты причины: «МИНА! -1 БРОНЯ!» (энерго-мина), «ХВОСТ! -1 БРОНЯ!»
 * (контакт головы босса с хвостом/телом игрока), «-1 УРОВЕНЬ!» (смерть в
 * кампании). Рендерер читает пул через `ImpactVisualState` и рисует через
 * собственные пулы, без создания объектов в кадре.
 */

export type ImpactPopupKind = 'boss-armor-mine' | 'boss-armor-contact' | 'level-loss';

export const IMPACT_POPUP_CAPACITY = 8;
export const IMPACT_POPUP_LIFE = 1.3;
export const LEVEL_LOSS_FLASH_DURATION = 1.8;
export const CAMERA_SHAKE_DURATION = 0.25;
export const CAMERA_SHAKE_AMPLITUDE = 12;

export const IMPACT_TEXT_MINE = 'МИНА! -1 БРОНЯ!';
export const IMPACT_TEXT_CONTACT = 'ХВОСТ! -1 БРОНЯ!';
export const IMPACT_TEXT_LEVEL_LOSS = '-1 УРОВЕНЬ!';

/** Числовой код вида всплывающего текста (для пула без строк в шаге). */
export const IMPACT_CODE_NONE = 0;
export const IMPACT_CODE_MINE = 1;
export const IMPACT_CODE_CONTACT = 2;
export const IMPACT_CODE_LEVEL_LOSS = 3;

export function impactCode(kind: ImpactPopupKind): number {
  switch (kind) {
    case 'boss-armor-mine':
      return IMPACT_CODE_MINE;
    case 'boss-armor-contact':
      return IMPACT_CODE_CONTACT;
    case 'level-loss':
      return IMPACT_CODE_LEVEL_LOSS;
  }
}

/** Текст по коду вида; пустая строка для неизвестного кода. */
export function impactText(code: number): string {
  switch (code) {
    case IMPACT_CODE_MINE:
      return IMPACT_TEXT_MINE;
    case IMPACT_CODE_CONTACT:
      return IMPACT_TEXT_CONTACT;
    case IMPACT_CODE_LEVEL_LOSS:
      return IMPACT_TEXT_LEVEL_LOSS;
    default:
      return '';
  }
}

/**
 * Пул всплывающих текстов фиксированной ёмкости (zero-GC): кольцевая запись,
 * возраст обновляется в шаге мира. Позиции — мировые координаты.
 */
export class ImpactPopupPool {
  readonly capacity = IMPACT_POPUP_CAPACITY;
  private readonly codes = new Uint8Array(IMPACT_POPUP_CAPACITY);
  private readonly xs = new Float64Array(IMPACT_POPUP_CAPACITY);
  private readonly ys = new Float64Array(IMPACT_POPUP_CAPACITY);
  private readonly ages = new Float64Array(IMPACT_POPUP_CAPACITY);
  private readonly lives = new Float64Array(IMPACT_POPUP_CAPACITY);
  private readonly active = new Uint8Array(IMPACT_POPUP_CAPACITY);
  private cursor = 0;
  private countValue = 0;

  get count(): number {
    return this.countValue;
  }

  /** Добавляет текст; при переполнении вытесняет самый старый слот. */
  push(kind: ImpactPopupKind, x: number, y: number, life = IMPACT_POPUP_LIFE): void {
    const index = this.cursor;
    this.cursor = (this.cursor + 1) % IMPACT_POPUP_CAPACITY;
    if (this.active[index] === 0) this.countValue++;
    this.active[index] = 1;
    this.codes[index] = impactCode(kind);
    this.xs[index] = Number.isFinite(x) ? x : 0;
    this.ys[index] = Number.isFinite(y) ? y : 0;
    this.ages[index] = 0;
    this.lives[index] = Number.isFinite(life) && life > 0 ? life : IMPACT_POPUP_LIFE;
  }

  /** Старение текстов; истёкшие освобождаются. */
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (let i = 0; i < IMPACT_POPUP_CAPACITY; i++) {
      if (this.active[i] === 0) continue;
      const age = (this.ages[i] as number) + dt;
      if (age >= (this.lives[i] as number)) {
        this.active[i] = 0;
        this.countValue--;
        continue;
      }
      this.ages[i] = age;
    }
  }

  isActive(index: number): boolean {
    return index >= 0 && index < IMPACT_POPUP_CAPACITY && this.active[index] === 1;
  }

  getCode(index: number): number {
    return this.isActive(index) ? (this.codes[index] as number) : IMPACT_CODE_NONE;
  }

  getX(index: number): number {
    return this.isActive(index) ? (this.xs[index] as number) : 0;
  }

  getY(index: number): number {
    return this.isActive(index) ? (this.ys[index] as number) : 0;
  }

  getAge(index: number): number {
    return this.isActive(index) ? (this.ages[index] as number) : 0;
  }

  getLife(index: number): number {
    return this.isActive(index) ? (this.lives[index] as number) : 0;
  }

  clear(): void {
    this.active.fill(0);
    this.ages.fill(0);
    this.countValue = 0;
    this.cursor = 0;
  }
}
