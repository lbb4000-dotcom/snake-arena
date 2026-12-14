import { describe, expect, it } from 'vitest';
import { BOSS_DEFINITIONS } from '../../src/game/bosses';
import {
  BOSS_VISUALS,
  EVENT_VISUALS,
  FOOD_SET_VISUALS,
  bossVisual,
  bossVisualIndex,
  eventVisual,
  foodSetVisual,
} from '../../src/render/visual-descriptors';

describe('Визуальные дескрипторы боссов', () => {
  it('шесть боссов совпадают с игровыми определениями по kind и title', () => {
    expect(BOSS_VISUALS).toHaveLength(6);
    for (let i = 0; i < BOSS_DEFINITIONS.length; i++) {
      const definition = BOSS_DEFINITIONS[i];
      const visual = BOSS_VISUALS[i];
      expect(visual?.kind).toBe(definition?.kind);
      expect(visual?.title).toBe(definition?.title);
      expect(visual?.body).toHaveLength(3);
    }
  });

  it('палитры и паттерны всех шести боссов уникальны', () => {
    const primary = new Set<string>();
    const glow = new Set<string>();
    const accent = new Set<string>();
    const patterns = new Set<string>();
    for (const descriptor of BOSS_VISUALS) {
      primary.add(descriptor.body[0]);
      glow.add(descriptor.glow);
      accent.add(descriptor.accent);
      patterns.add(descriptor.pattern);
    }
    expect(primary.size).toBe(6);
    expect(glow.size).toBe(6);
    expect(accent.size).toBe(6);
    expect(patterns.size).toBe(6);
  });

  it('Титан крупнее, Фантом полупрозрачный, остальные непрозрачные', () => {
    expect(bossVisual('neon-titan').scale).toBeGreaterThan(1);
    expect(bossVisual('mirage-phantom').alpha).toBeLessThan(1);
    expect(bossVisual('iron-ram').alpha).toBe(1);
    expect(bossVisualIndex('iron-ram')).toBe(0);
    expect(bossVisualIndex('neon-titan')).toBe(5);
  });
});

describe('Наборы еды', () => {
  it('три набора с уникальными id, группами спрайтов и вариантами', () => {
    expect(FOOD_SET_VISUALS).toHaveLength(3);
    const ids = new Set(FOOD_SET_VISUALS.map((set) => set.id));
    const groups = new Set(FOOD_SET_VISUALS.map((set) => set.spriteGroup));
    expect(ids.size).toBe(3);
    expect(groups.size).toBe(3);
    for (const set of FOOD_SET_VISUALS) {
      expect(set.variants).toBeGreaterThan(0);
      expect(set.label.length).toBeGreaterThan(0);
      expect(foodSetVisual(set.id)).toBe(set);
    }
    expect(foodSetVisual('fruits').spriteGroup).toBe('fruits');
    expect(foodSetVisual('neon').spriteGroup).toBe('neonOrbs');
  });
});

describe('Иконки событий', () => {
  it('пять событий имеют различимые иконки', () => {
    expect(EVENT_VISUALS).toHaveLength(5);
    const kinds = new Set(EVENT_VISUALS.map((event) => event.kind));
    const icons = new Set(EVENT_VISUALS.map((event) => event.icon));
    expect(kinds.size).toBe(5);
    expect(icons.size).toBe(5);
    expect(eventVisual('chest').icon).toBe('chest');
    expect(eventVisual('bounty').icon).toBe('crown');
  });
});
