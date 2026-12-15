import { describe, expect, it } from 'vitest';
import { DebugInvulnerability } from '../../src/render/debug-invuln';

describe('DebugInvulnerability: сброс invulnUntil (NIT этапа 5)', () => {
  it('включает неуязвимость, а при выключении восстанавливает прежний invulnUntil', () => {
    const flag = new DebugInvulnerability();
    const player = { invulnUntil: 12.5 };
    flag.setEnabled(true, player);
    expect(flag.enabled).toBe(true);
    expect(player.invulnUntil).toBe(12.5);
    flag.apply(3, player, true);
    expect(player.invulnUntil).toBe(4);
    flag.apply(3.5, player, true);
    expect(player.invulnUntil).toBe(4.5);
    flag.setEnabled(false, player);
    expect(flag.enabled).toBe(false);
    expect(player.invulnUntil).toBe(12.5);
    flag.apply(5, player, true);
    expect(player.invulnUntil).toBe(12.5);
  });

  it('повторное включение не перезаписывает сохранённое значение', () => {
    const flag = new DebugInvulnerability();
    const player = { invulnUntil: 7 };
    flag.setEnabled(true, player);
    flag.apply(1, player, true);
    flag.setEnabled(true, player);
    flag.apply(2, player, true);
    expect(player.invulnUntil).toBe(3);
    flag.setEnabled(false, player);
    expect(player.invulnUntil).toBe(7);
  });

  it('выключение без включения не меняет invulnUntil', () => {
    const flag = new DebugInvulnerability();
    const player = { invulnUntil: 0.25 };
    flag.setEnabled(false, player);
    expect(flag.enabled).toBe(false);
    expect(player.invulnUntil).toBe(0.25);
  });

  it('не применяет неуязвимость к мёртвому игроку и вне флага', () => {
    const flag = new DebugInvulnerability();
    const player = { invulnUntil: 2 };
    flag.apply(10, player, true);
    expect(player.invulnUntil).toBe(2);
    flag.setEnabled(true, player);
    flag.apply(10, player, false);
    expect(player.invulnUntil).toBe(2);
    flag.apply(10, player, true);
    expect(player.invulnUntil).toBe(11);
  });

  it('не переносит сохранённое значение на другом объекте (перезапуск мира)', () => {
    const flag = new DebugInvulnerability();
    const oldPlayer = { invulnUntil: 99 };
    const newPlayer = { invulnUntil: 0 };
    flag.setEnabled(true, oldPlayer);
    flag.apply(1, oldPlayer, true);
    flag.setEnabled(false, newPlayer);
    expect(newPlayer.invulnUntil).toBe(0);
    expect(oldPlayer.invulnUntil).toBe(2);
  });
});
