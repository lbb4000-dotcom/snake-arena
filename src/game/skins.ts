/**
 * Скины змей: 11 палитр в пяти рангах. Модуль чистый, без DOM.
 * Палитра содержит 3 цвета тела, свечение, цвет глаз, акцент и паттерн.
 * Обязательный скин «Огненный Всадник (Artem Edition)» использует
 * оранжево-золотой градиент и голубые неоновые треугольники эмблемы.
 */
export type SkinRank = 'Common' | 'Rare' | 'Epic' | 'Legend' | 'VIP';

export type SkinPattern =
  | 'scales'
  | 'flames'
  | 'waves'
  | 'hex'
  | 'stripes'
  | 'ice'
  | 'petals'
  | 'dunes'
  | 'triangles'
  | 'stars'
  | 'circuits';

export interface SkinPalette {
  /** Градиент тела от головы к хвосту (2–3 цвета). */
  readonly body: readonly [string, string, string];
  readonly glow: string;
  readonly eye: string;
  readonly accent: string;
  readonly pattern: SkinPattern;
}

export interface Skin {
  readonly id: string;
  readonly name: string;
  readonly rank: SkinRank;
  readonly palette: SkinPalette;
}

export const DEFAULT_SKIN_ID = 'common-emerald';
export const ARTEM_SKIN_ID = 'legend-artem';

export const SKIN_RANKS: readonly SkinRank[] = ['Common', 'Rare', 'Epic', 'Legend', 'VIP'];

export const SKINS: readonly Skin[] = [
  {
    id: 'common-emerald',
    name: 'Изумрудный новичок',
    rank: 'Common',
    palette: {
      body: ['#2ee6a8', '#18b57a', '#0d7d55'],
      glow: '#3dffc0',
      eye: '#d8fff2',
      accent: '#8affd9',
      pattern: 'scales',
    },
  },
  {
    id: 'common-ember',
    name: 'Уголёк',
    rank: 'Common',
    palette: {
      body: ['#ff7a45', '#ff4d2e', '#b81f1f'],
      glow: '#ff6a3d',
      eye: '#ffe3c4',
      accent: '#ffb36b',
      pattern: 'flames',
    },
  },
  {
    id: 'common-ocean',
    name: 'Океанский бриз',
    rank: 'Common',
    palette: {
      body: ['#4cc9ff', '#2a7dff', '#1646b8'],
      glow: '#4cc9ff',
      eye: '#e8f8ff',
      accent: '#9ae8ff',
      pattern: 'waves',
    },
  },
  {
    id: 'rare-violet',
    name: 'Аметистовый вихрь',
    rank: 'Rare',
    palette: {
      body: ['#b46cff', '#7a3cff', '#4b1fbf'],
      glow: '#b46cff',
      eye: '#f0e6ff',
      accent: '#e2b8ff',
      pattern: 'hex',
    },
  },
  {
    id: 'rare-toxic',
    name: 'Токсичный лайм',
    rank: 'Rare',
    palette: {
      body: ['#b6ff3d', '#6fe02a', '#2f9e1f'],
      glow: '#a8ff3d',
      eye: '#f4ffe0',
      accent: '#e8ff7a',
      pattern: 'stripes',
    },
  },
  {
    id: 'epic-frost',
    name: 'Ледяной страж',
    rank: 'Epic',
    palette: {
      body: ['#a8e8ff', '#5ab8ff', '#2b6fd8'],
      glow: '#9fe7ff',
      eye: '#ffffff',
      accent: '#d8f6ff',
      pattern: 'ice',
    },
  },
  {
    id: 'epic-sakura',
    name: 'Сакура',
    rank: 'Epic',
    palette: {
      body: ['#ffb3d9', '#ff6fae', '#c4377c'],
      glow: '#ff8ec4',
      eye: '#fff0f7',
      accent: '#ffd1e8',
      pattern: 'petals',
    },
  },
  {
    id: 'legend-gold',
    name: 'Золотой фараон',
    rank: 'Legend',
    palette: {
      body: ['#ffd75e', '#e0a020', '#8a5a00'],
      glow: '#ffcf4a',
      eye: '#fff3c4',
      accent: '#4fe0c0',
      pattern: 'dunes',
    },
  },
  {
    id: ARTEM_SKIN_ID,
    name: 'Огненный Всадник (Artem Edition)',
    rank: 'Legend',
    palette: {
      body: ['#ff9a2e', '#ffd75e', '#ff6a00'],
      glow: '#5fe8ff',
      eye: '#7ff6ff',
      accent: '#35d8ff',
      pattern: 'triangles',
    },
  },
  {
    id: 'vip-nebula',
    name: 'Космическая туманность',
    rank: 'VIP',
    palette: {
      body: ['#b56cff', '#ff4fd8', '#2ac7ff'],
      glow: '#d06bff',
      eye: '#f4e8ff',
      accent: '#2ac7ff',
      pattern: 'stars',
    },
  },
  {
    id: 'vip-midnight',
    name: 'Полночный монарх',
    rank: 'VIP',
    palette: {
      body: ['#4a6cff', '#1b2a66', '#0a1030'],
      glow: '#6f8cff',
      eye: '#cfe0ff',
      accent: '#d4af37',
      pattern: 'circuits',
    },
  },
];

export const SKIN_COUNT = SKINS.length;

const SKIN_INDEX: Readonly<Record<string, number>> = (() => {
  const table: Record<string, number> = {};
  for (let index = 0; index < SKINS.length; index++) {
    const skin = SKINS[index] as Skin;
    table[skin.id] = index;
  }
  return table;
})();

export function skinIndex(id: string): number {
  const index = SKIN_INDEX[id];
  if (index === undefined) {
    throw new RangeError(`skinIndex: неизвестный скин "${id}"`);
  }
  return index;
}

export function getSkin(id: string): Skin {
  return SKINS[skinIndex(id)] as Skin;
}

export function skinAt(index: number): Skin {
  const skin = SKINS[index];
  if (skin === undefined) {
    throw new RangeError(`skinAt: индекс ${index} вне диапазона [0, ${SKIN_COUNT})`);
  }
  return skin;
}

/** Детерминированный скин бота по его id (игрок использует выбранный). */
export function skinForActorId(id: number): Skin {
  if (!Number.isInteger(id) || id < 0) return SKINS[0] as Skin;
  return SKINS[(id * 3 + 1) % SKIN_COUNT] as Skin;
}

function parseHex(color: string): [number, number, number] {
  const raw = color.startsWith('#') ? color.slice(1) : color;
  if (raw.length !== 6) {
    throw new RangeError(`parseHex: ожидался #RRGGBB, получено "${color}"`);
  }
  const value = Number.parseInt(raw, 16);
  if (!Number.isFinite(value)) {
    throw new RangeError(`parseHex: некорректный цвет "${color}"`);
  }
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function toHex(r: number, g: number, b: number): string {
  const value = (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
  return `#${value.toString(16).padStart(6, '0')}`;
}

/** Плавный градиент тела из 2–3 цветов палитры (для атласа/тестов). */
export function buildBodyRamp(skin: Skin, steps = 16): readonly string[] {
  if (!Number.isInteger(steps) || steps < 2) {
    throw new RangeError(`buildBodyRamp: steps должен быть целым >= 2, получено ${steps}`);
  }
  const body = skin.palette.body;
  const colors = body.map(parseHex);
  const result: string[] = new Array<string>(steps);
  const segments = colors.length - 1;
  for (let i = 0; i < steps; i++) {
    const t = (i / (steps - 1)) * segments;
    const index = Math.min(segments - 1, Math.floor(t));
    const local = t - index;
    const from = colors[index] as [number, number, number];
    const to = colors[index + 1] as [number, number, number];
    result[i] = toHex(
      from[0] + (to[0] - from[0]) * local,
      from[1] + (to[1] - from[1]) * local,
      from[2] + (to[2] - from[2]) * local,
    );
  }
  return result;
}
