import { describe, expect, it } from 'vitest';
import { Pool } from '../../src/core/pool';
import type { Poolable } from '../../src/core/pool';

class Item implements Poolable {
  active = false;
  id: number;
  value = 0;

  constructor(id: number) {
    this.id = id;
  }
}

describe('Pool: предсоздание и переиспользование', () => {
  it('создаёт ровно capacity объектов в конструкторе', () => {
    let calls = 0;
    const pool = new Pool<Item>(5, (index) => {
      calls++;
      return new Item(index);
    });
    expect(calls).toBe(5);
    expect(pool.capacity).toBe(5);
    expect(pool.activeCount).toBe(0);
    expect(pool.freeCount).toBe(5);
    for (let i = 0; i < 5; i++) expect(pool.getAt(i).id).toBe(i);
  });

  it('acquire выдаёт объекты, release возвращает их в пул', () => {
    const pool = new Pool<Item>(3, (i) => new Item(i));
    const a = pool.acquire();
    const b = pool.acquire();
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(a?.active).toBe(true);
    expect(pool.activeCount).toBe(2);
    expect(pool.freeCount).toBe(1);

    if (a !== null) pool.release(a);
    expect(a?.active).toBe(false);
    expect(pool.activeCount).toBe(1);
    expect(pool.freeCount).toBe(2);

    const again = pool.acquire();
    expect(again).toBe(a);
  });

  it('при исчерпании возвращает null', () => {
    const pool = new Pool<Item>(2, (i) => new Item(i));
    expect(pool.acquire()).not.toBeNull();
    expect(pool.acquire()).not.toBeNull();
    expect(pool.acquire()).toBeNull();
    expect(pool.activeCount).toBe(2);
    expect(pool.freeCount).toBe(0);
  });

  it('releaseAll освобождает всё и не ломает повторное использование', () => {
    const pool = new Pool<Item>(3, (i) => new Item(i));
    pool.acquire();
    pool.acquire();
    pool.releaseAll();
    expect(pool.activeCount).toBe(0);
    expect(pool.freeCount).toBe(3);
    let active = 0;
    pool.forEachActive(() => {
      active++;
    });
    expect(active).toBe(0);
    expect(pool.acquire()?.active).toBe(true);
    expect(pool.activeCount).toBe(1);
  });

  it('двойной release безопасен, чужой объект игнорируется', () => {
    const pool = new Pool<Item>(2, (i) => new Item(i));
    const item = pool.acquire();
    if (item === null) throw new Error('ожидался объект');
    pool.release(item);
    pool.release(item);
    expect(pool.activeCount).toBe(0);
    expect(pool.freeCount).toBe(2);

    const alien = new Item(999);
    alien.active = true;
    pool.release(alien);
    expect(pool.activeCount).toBe(0);
    expect(pool.freeCount).toBe(2);
  });

  it('forEachActive обходит только активные объекты', () => {
    const pool = new Pool<Item>(4, (i) => new Item(i));
    const a = pool.acquire();
    const b = pool.acquire();
    const seen: number[] = [];
    pool.forEachActive((item) => {
      seen.push(item.id);
    });
    expect(seen.sort()).toEqual([a?.id, b?.id].sort());
  });

  it('reset-колбэк вызывается при возврате и releaseAll', () => {
    const resets: number[] = [];
    const pool = new Pool<Item>(
      2,
      (i) => new Item(i),
      (item) => {
        item.value = 0;
        resets.push(item.id);
      },
    );
    const item = pool.acquire();
    if (item === null) throw new Error('ожидался объект');
    item.value = 42;
    pool.release(item);
    expect(item.value).toBe(0);
    expect(resets).toEqual([item.id]);

    const second = pool.acquire();
    if (second === null) throw new Error('ожидался объект');
    pool.releaseAll();
    expect(resets.length).toBe(2);
  });

  it('getAt проверяет диапазон', () => {
    const pool = new Pool<Item>(2, (i) => new Item(i));
    expect(pool.getAt(0).id).toBe(0);
    expect(() => pool.getAt(-1)).toThrow(RangeError);
    expect(() => pool.getAt(2)).toThrow(RangeError);
    expect(() => pool.getAt(1.5)).toThrow(RangeError);
  });

  it('некорректная capacity отклоняется', () => {
    expect(() => new Pool<Item>(-1, (i) => new Item(i))).toThrow(RangeError);
    expect(() => new Pool<Item>(2.5, (i) => new Item(i))).toThrow(RangeError);
  });
});
