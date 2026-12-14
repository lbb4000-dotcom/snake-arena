import { describe, expect, it } from 'vitest';
import { createDefaultSave } from '../../src/save/defaults';
import {
  SKIN_PRICE_BY_RANK,
  canUnlockSkin,
  garageSkinIds,
  isFreeSkin,
  isSkinUnlocked,
  selectSkin,
  skinPrice,
  unlockSkin,
} from '../../src/save/skins';
import { selectFood } from '../../src/save/food';
import { ARTEM_SKIN_ID, DEFAULT_SKIN_ID, SKINS } from '../../src/game/skins';

describe('Скины гаража: цены, разблокировка и выбор', () => {
  it('11 скинов, два бесплатных, цены по рангам', () => {
    expect(garageSkinIds()).toHaveLength(11);
    expect(SKINS).toHaveLength(11);
    expect(isFreeSkin(DEFAULT_SKIN_ID)).toBe(true);
    expect(isFreeSkin(ARTEM_SKIN_ID)).toBe(true);
    expect(skinPrice(DEFAULT_SKIN_ID)).toBe(0);
    expect(skinPrice(ARTEM_SKIN_ID)).toBe(0);
    expect(SKIN_PRICE_BY_RANK.Common).toBe(300);
    expect(SKIN_PRICE_BY_RANK.Rare).toBe(600);
    expect(SKIN_PRICE_BY_RANK.Epic).toBe(1200);
    expect(SKIN_PRICE_BY_RANK.Legend).toBe(2000);
    expect(SKIN_PRICE_BY_RANK.VIP).toBe(3500);
    expect(skinPrice('common-ember')).toBe(300);
    expect(skinPrice('rare-violet')).toBe(600);
    expect(skinPrice('epic-frost')).toBe(1200);
    expect(skinPrice('legend-gold')).toBe(2000);
    expect(skinPrice('vip-nebula')).toBe(3500);
    expect(skinPrice('missing-skin')).toBe(0);
  });

  it('по умолчанию открыты emerald и Artem', () => {
    const save = createDefaultSave();
    expect(isSkinUnlocked(save, DEFAULT_SKIN_ID)).toBe(true);
    expect(isSkinUnlocked(save, ARTEM_SKIN_ID)).toBe(true);
    expect(isSkinUnlocked(save, 'common-ember')).toBe(false);
    expect(canUnlockSkin(save, 'common-ember')).toBe(false);
  });

  it('покупка списывает монеты и добавляет скин, вход не мутируется', () => {
    const save = createDefaultSave();
    save.coins = 500;
    const before = JSON.parse(JSON.stringify(save)) as typeof save;
    const next = unlockSkin(save, 'common-ember');
    expect(next).not.toBeNull();
    if (next === null) return;
    expect(next.coins).toBe(200);
    expect(next.unlockedSkins).toContain('common-ember');
    expect(save).toEqual(before);
    expect(next).not.toBe(save);
    expect(next.unlockedSkins).not.toBe(save.unlockedSkins);
  });

  it('повторная покупка и нехватка монет отклоняются', () => {
    const save = createDefaultSave();
    save.coins = 300;
    const once = unlockSkin(save, 'common-ember');
    expect(once).not.toBeNull();
    if (once === null) return;
    expect(unlockSkin(once, 'common-ember')).toBeNull();
    expect(unlockSkin(once, 'epic-frost')).toBeNull();
    expect(canUnlockSkin(once, 'common-ocean')).toBe(false);
    expect(canUnlockSkin(once, 'vip-nebula')).toBe(false);
    expect(save.coins).toBe(300);
  });

  it('неизвестный скин нельзя купить', () => {
    const save = createDefaultSave();
    save.coins = 10_000;
    expect(unlockSkin(save, 'unknown-skin')).toBeNull();
    expect(canUnlockSkin(save, 'unknown-skin')).toBe(false);
  });

  it('выбрать можно только открытый скин', () => {
    const save = createDefaultSave();
    expect(selectSkin(save, DEFAULT_SKIN_ID)).toBe(save);
    expect(selectSkin(save, 'rare-violet')).toBeNull();
    const unlocked = unlockSkin({ ...save, coins: 600 }, 'rare-violet');
    expect(unlocked).not.toBeNull();
    if (unlocked === null) return;
    const selected = selectSkin(unlocked, 'rare-violet');
    expect(selected).not.toBeNull();
    if (selected === null) return;
    expect(selected.selectedSkin).toBe('rare-violet');
    expect(unlocked.selectedSkin).toBe(DEFAULT_SKIN_ID);
    expect(selectSkin(unlocked, 'unknown-skin')).toBeNull();
  });

  it('набор еды меняется только на известный', () => {
    const save = createDefaultSave();
    const next = selectFood(save, 'neon');
    expect(next).not.toBeNull();
    if (next === null) return;
    expect(next.selectedFood).toBe('neon');
    expect(save.selectedFood).toBe('crystals');
    expect(selectFood(save, 'pizza')).toBeNull();
    expect(selectFood(save, 'crystals')).toBe(save);
  });
});
