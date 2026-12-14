import { describe, expect, it } from 'vitest';
import {
  ARTEM_SKIN_ID,
  DEFAULT_SKIN_ID,
  SKINS,
  SKIN_COUNT,
  SKIN_RANKS,
  buildBodyRamp,
  getSkin,
  skinAt,
  skinForActorId,
  skinIndex,
} from '../../src/game/skins';
import type { SkinRank } from '../../src/game/skins';

function rgb(hex: string): [number, number, number] {
  const raw = hex.slice(1);
  return [
    Number.parseInt(raw.slice(0, 2), 16),
    Number.parseInt(raw.slice(2, 4), 16),
    Number.parseInt(raw.slice(4, 6), 16),
  ];
}

function hue(hex: string): number {
  const [r, g, b] = rgb(hex).map((value) => value / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta === 0) return 0;
  let result: number;
  if (max === r) result = ((g - b) / delta) % 6;
  else if (max === g) result = (b - r) / delta + 2;
  else result = (r - g) / delta + 4;
  result *= 60;
  return result < 0 ? result + 360 : result;
}

describe('Скины: 11 палитр в пяти рангах', () => {
  it('10+ скинов и все пять рангов', () => {
    expect(SKIN_COUNT).toBeGreaterThanOrEqual(10);
    expect(SKIN_COUNT).toBe(SKINS.length);
    const ranks = new Set<SkinRank>(SKINS.map((skin) => skin.rank));
    for (const rank of SKIN_RANKS) expect(ranks.has(rank)).toBe(true);
    expect(ranks.size).toBe(SKIN_RANKS.length);
  });

  it('палитры уникальны и тела состоят из 2–3 цветов', () => {
    const keys = SKINS.map((skin) =>
      JSON.stringify([skin.palette.body, skin.palette.glow, skin.palette.eye, skin.palette.accent, skin.palette.pattern]),
    );
    expect(new Set(keys).size).toBe(SKINS.length);
    for (const skin of SKINS) {
      expect(skin.palette.body.length).toBeGreaterThanOrEqual(2);
      expect(skin.palette.body.length).toBeLessThanOrEqual(3);
      for (const color of skin.palette.body) expect(color).toMatch(/^#[0-9a-f]{6}$/);
      expect(skin.palette.glow).toMatch(/^#[0-9a-f]{6}$/);
      expect(skin.palette.accent).toMatch(/^#[0-9a-f]{6}$/);
      expect(skin.palette.eye).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('Огненный Всадник (Artem Edition): оранжево-золотое тело и голубой акцент', () => {
    const artem = getSkin(ARTEM_SKIN_ID);
    expect(artem.name).toContain('Artem Edition');
    expect(artem.name).toContain('Огненный Всадник');
    expect(artem.rank).toBe('Legend');
    for (const color of artem.palette.body) {
      const colorHue = hue(color);
      expect(colorHue, `${color} должен быть оранжево-золотым`).toBeGreaterThanOrEqual(20);
      expect(colorHue).toBeLessThanOrEqual(55);
      const [r, g, b] = rgb(color);
      expect(r).toBeGreaterThan(240);
      expect(g).toBeGreaterThan(80);
      expect(b).toBeLessThan(110);
    }
    const accentHue = hue(artem.palette.accent);
    expect(accentHue).toBeGreaterThanOrEqual(180);
    expect(accentHue).toBeLessThanOrEqual(205);
    const [ar, ag, ab] = rgb(artem.palette.accent);
    expect(ab).toBeGreaterThan(200);
    expect(ab).toBeGreaterThan(ar + 80);
    expect(ag).toBeGreaterThan(150);
    expect(artem.palette.pattern).toBe('triangles');
  });

  it('градиент тела интерполируется из палитры', () => {
    const artem = getSkin(ARTEM_SKIN_ID);
    const ramp = buildBodyRamp(artem, 16);
    expect(ramp.length).toBe(16);
    expect(ramp[0]).toBe('#ff9a2e');
    expect(ramp[15]).toBe('#ff6a00');
    expect(new Set(ramp).size).toBeGreaterThan(10);
    expect(() => buildBodyRamp(artem, 1)).toThrow(RangeError);
  });

  it('skinAt/skinIndex/skinForActorId детерминированы и валидируют id', () => {
    expect(skinAt(0).id).toBe(DEFAULT_SKIN_ID);
    expect(skinIndex(DEFAULT_SKIN_ID)).toBe(0);
    expect(skinForActorId(5).id).toBe(skinForActorId(5).id);
    expect(SKINS).toContain(skinForActorId(5));
    expect(() => skinAt(SKIN_COUNT)).toThrow(RangeError);
    expect(() => skinIndex('missing-skin')).toThrow(RangeError);
  });
});
