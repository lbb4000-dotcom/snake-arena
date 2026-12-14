import { describe, expect, it } from 'vitest';
import {
  PERSIST_INTERVAL_MS,
  SaveSession,
  createDefaultSave,
  loadSave,
  parseSave,
  persistSave,
  recordRun,
  serializeSave,
} from '../../src/save';
import type { RunSummary, SaveChangeReason, SaveData, StorageLike } from '../../src/save';
import type { SignalKind } from '../../src/game/signals';

interface MemoryStore extends StorageLike {
  data: Map<string, string>;
}

function memoryStorage(): MemoryStore {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe('SaveSession: монеты из забегов, троттлинг и flush', () => {
  it('сигнал coin даёт ровно +1 к save.coins и пишет не чаще 2 раз/с', () => {
    const storage = memoryStorage();
    let clock = 1000;
    let writes = 0;
    const session = new SaveSession({
      data: createDefaultSave(),
      write: (data) => {
        writes++;
        return persistSave(data, storage);
      },
      now: () => clock,
    });
    session.beginRun();

    session.handleSignal('coin');
    expect(session.data.coins).toBe(1);
    expect(writes).toBe(1);
    expect(loadSave(storage).coins).toBe(1);

    clock += 100;
    session.handleSignal('coin');
    session.handleSignal('coin');
    expect(session.data.coins).toBe(3);
    expect(writes).toBe(1);
    expect(session.hasPendingWrite).toBe(true);
    expect(loadSave(storage).coins).toBe(1);

    clock += 300;
    expect(session.tick()).toBe(false);
    expect(writes).toBe(1);

    clock += 100;
    expect(session.tick()).toBe(true);
    expect(writes).toBe(2);
    expect(session.hasPendingWrite).toBe(false);
    expect(loadSave(storage).coins).toBe(3);

    clock += 10;
    session.handleSignal('coin');
    expect(session.data.coins).toBe(4);
    expect(writes).toBe(2);
    session.flush();
    expect(writes).toBe(3);
    expect(loadSave(storage).coins).toBe(4);
  });

  it('flush при visibilitychange/pagehide сохраняет отложенные монеты без повторов', () => {
    const storage = memoryStorage();
    let clock = 5000;
    const session = new SaveSession({
      data: createDefaultSave(),
      write: (data) => persistSave(data, storage),
      now: () => clock,
    });
    session.beginRun();
    session.handleSignal('coin');
    clock += PERSIST_INTERVAL_MS / 2;
    session.handleSignal('coin');
    session.handleSignal('coin');
    expect(loadSave(storage).coins).toBe(1);
    session.flush();
    expect(loadSave(storage).coins).toBe(3);

    session.flush();
    expect(loadSave(storage).coins).toBe(3);
  });

  it('10 монет за 1 секунду: записи разрежены интервалом 500 мс', () => {
    const storage = memoryStorage();
    let clock = 0;
    const writeTimes: number[] = [];
    const session = new SaveSession({
      data: createDefaultSave(),
      write: (data) => {
        writeTimes.push(clock);
        return persistSave(data, storage);
      },
      now: () => clock,
    });
    session.beginRun();
    for (let i = 0; i < 10; i++) {
      clock = i * 100;
      session.handleSignal('coin');
      session.tick();
    }
    clock = 1000;
    session.tick();
    expect(session.data.coins).toBe(10);
    expect(writeTimes).toEqual([0, 500, 1000]);
    for (let i = 1; i < writeTimes.length; i++) {
      expect((writeTimes[i] as number) - (writeTimes[i - 1] as number)).toBeGreaterThanOrEqual(
        PERSIST_INTERVAL_MS,
      );
    }
    session.flush();
    expect(loadSave(storage).coins).toBe(10);
  });

  it('commit покупки в гараже сразу пишет реальные монеты в хранилище', () => {
    const storage = memoryStorage();
    let clock = 100;
    const reasons: SaveChangeReason[] = [];
    const session = new SaveSession({
      data: createDefaultSave(),
      write: (data) => persistSave(data, storage),
      now: () => clock,
      onChange: (_data, reason) => reasons.push(reason),
    });
    const withCoins: SaveData = { ...session.data, coins: 300 };
    session.commit(withCoins);
    expect(loadSave(storage).coins).toBe(300);
    expect(reasons).toEqual(['commit']);
  });
});

describe('SaveSession: завершение забега и защита от двойного начисления', () => {
  function makeSession(storage: MemoryStore, clock: () => number, initial?: SaveData) {
    const session = new SaveSession({
      data: initial ?? createDefaultSave(),
      write: (data) => persistSave(data, storage),
      now: clock,
    });
    return session;
  }

  it('сигналы kill/boss/crystal/coin копятся в забеге и попадают в статистику один раз', () => {
    const storage = memoryStorage();
    let clock = 0;
    const session = makeSession(storage, () => clock);
    const runId = session.beginRun();
    const signals: SignalKind[] = ['kill', 'kill', 'boss-defeated', 'crystal', 'crystal', 'crystal', 'coin', 'coin'];
    for (const kind of signals) {
      session.handleSignal(kind);
      clock += 10;
    }
    expect(session.data.coins).toBe(2);
    expect(session.activeRunId).toBe(runId);

    const result = session.finishRun({
      mode: 'classic',
      score: 900,
      mass: 520,
      campaignLevel: 0,
      campaignComplete: false,
      coinsEarned: 5,
    });
    expect(result).not.toBeNull();
    expect(session.activeRunId).toBeNull();
    const saved = session.data;
    expect(saved.lastRunId).toBe(runId);
    expect(saved.stats).toEqual({ kills: 2, bosses: 1, maxLength: 520, crystals: 3, runs: 1 });
    expect(saved.best.classicMass).toBe(520);
    expect(saved.coins).toBe(7);

    const second = session.finishRun({
      mode: 'classic',
      score: 900,
      mass: 520,
      campaignLevel: 0,
      campaignComplete: false,
      coinsEarned: 5,
    });
    expect(second).toBeNull();
    expect(session.data.coins).toBe(7);
    expect(session.data.stats.runs).toBe(1);
    expect(loadSave(storage).coins).toBe(7);
    expect(loadSave(storage).stats.runs).toBe(1);
  });

  it('после reload повторный recordRun с тем же runId не начисляет монеты и статистику', () => {
    const storage = memoryStorage();
    let clock = 1000;
    const session = makeSession(storage, () => clock);
    const runId = session.beginRun();
    session.handleSignal('coin');
    session.handleSignal('crystal');
    session.handleSignal('kill');
    session.handleSignal('boss-defeated');
    const summary: RunSummary = {
      runId,
      mode: 'campaign',
      score: 800,
      mass: 600,
      kills: 1,
      bosses: 1,
      crystals: 1,
      campaignLevel: 2,
      campaignComplete: false,
      coinsEarned: 100,
    };
    const finished = recordRun(session.data, summary);
    session.finishRun({
      mode: 'campaign',
      score: 800,
      mass: 600,
      campaignLevel: 2,
      campaignComplete: false,
      coinsEarned: 100,
    });
    expect(session.data).toEqual(finished);
    expect(session.data.coins).toBe(101);
    expect(loadSave(storage).coins).toBe(101);

    // «Перезагрузка»: читаем сохранение из storage заново и повторяем тот же runId.
    const reloaded = parseSave(storage.getItem('snake-arena-save-v1'));
    const repeated = recordRun(reloaded, summary);
    expect(repeated).toEqual(reloaded);
    expect(repeated.coins).toBe(101);
    expect(repeated.stats).toEqual({ kills: 1, bosses: 1, maxLength: 600, crystals: 1, runs: 1 });
    expect(repeated.campaign).toEqual({ level: 2, complete: false });

    // Новая сессия после reload продолжает с сохранённых монет; новые сигналы — новые монеты.
    const nextSession = makeSession(storage, () => clock, reloaded);
    const nextRunId = nextSession.beginRun();
    expect(nextRunId).not.toBe(runId);
    nextSession.handleSignal('coin');
    expect(nextSession.data.coins).toBe(102);
    expect(loadSave(storage).coins).toBe(102);
  });

  it('serialize/parse сохраняют идемпотентность finishRun при одинаковом runId', () => {
    const storage = memoryStorage();
    const session = makeSession(storage, () => 0);
    const runId = session.beginRun();
    session.handleSignal('coin');
    const first = session.finishRun({
      mode: 'treasure',
      score: 1234,
      mass: 300,
      campaignLevel: 0,
      campaignComplete: false,
      coinsEarned: 0,
    });
    expect(first).not.toBeNull();
    if (first === null) return;
    const serialized = serializeSave(first);
    expect(parseSave(serialized)).toEqual(first);
    const repeat = recordRun(parseSave(serialized), {
      runId,
      mode: 'treasure',
      score: 1234,
      mass: 300,
      kills: 0,
      bosses: 0,
      crystals: 0,
      campaignLevel: 0,
      campaignComplete: false,
      coinsEarned: 0,
    });
    expect(repeat).toEqual(first);
  });
});
