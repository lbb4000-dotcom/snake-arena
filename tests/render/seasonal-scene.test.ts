import { describe, expect, it } from 'vitest';
import {
  SANTA_FLIGHT_SECONDS,
  SANTA_GIFT_CAPACITY,
  SANTA_GIFT_MAX,
  SANTA_GIFT_MIN,
  SANTA_INTERVAL_MAX,
  SANTA_INTERVAL_MIN,
  SEASONAL_SCENE_SEED,
  SPRING_BOX_CAPACITY,
  SPRING_BOX_MAX,
  SPRING_BOX_MIN,
  SeasonalScene,
} from '../../src/render/seasonal-scene';
import { SeasonalAmbient } from '../../src/render/seasonal';
import { SEASONAL_SPRITE_KEYS } from '../../src/render/atlas';
import type { QualityPreset } from '../../src/render/quality';
import type { ActiveSeason } from '../../src/seasons/config';

const STEP = 1 / 60;
const WIDTH = 1280;
const HEIGHT = 800;

function update(
  scene: SeasonalScene,
  seconds: number,
  season: ActiveSeason = 'newyear',
  preset: QualityPreset = 'auto',
  renderScale = 1,
  particleLimit = 200,
): void {
  const steps = Math.max(1, Math.round(seconds / STEP));
  for (let i = 0; i < steps; i++) {
    scene.update(STEP, WIDTH, HEIGHT, season, preset, renderScale, particleLimit);
  }
}

describe('SeasonalScene: Санта и подарки (S-1)', () => {
  it('none не включает Санту, подарки и коробки', () => {
    const scene = new SeasonalScene();
    scene.requestSantaNow();
    update(scene, 2, 'none');
    expect(scene.enabled).toBe(false);
    expect(scene.santa.active).toBe(false);
    expect(scene.giftsDropped).toBe(0);
    expect(scene.activeGiftCount).toBe(0);
    expect(scene.activeBoxCount).toBe(0);
  });

  it('первый пролёт Санты начинается в интервале 18–25 с', () => {
    const scene = new SeasonalScene();
    let firstActive = -1;
    let time = 0;
    for (let i = 0; i < 30 * 60; i++) {
      time += STEP;
      scene.update(STEP, WIDTH, HEIGHT, 'newyear', 'auto', 1, 200);
      if (firstActive < 0 && scene.santa.active) firstActive = time;
    }
    expect(firstActive).toBeGreaterThanOrEqual(SANTA_INTERVAL_MIN - 0.05);
    expect(firstActive).toBeLessThanOrEqual(SANTA_INTERVAL_MAX + 0.05);
    expect(scene.santaFlights).toBe(1);
  });

  it('?santa=now: 3–5 подарков падают и плавно исчезают', () => {
    const scene = new SeasonalScene();
    scene.requestSantaNow();
    scene.update(STEP, WIDTH, HEIGHT, 'newyear', 'auto', 1, 200);
    expect(scene.santa.active).toBe(true);
    expect(scene.santa.alpha).toBeGreaterThan(0);

    let maxActive = 0;
    let maxY = 0;
    for (let i = 0; i < 12 * 60; i++) {
      scene.update(STEP, WIDTH, HEIGHT, 'newyear', 'auto', 1, 200);
      maxActive = Math.max(maxActive, scene.activeGiftCount);
      for (let g = 0; g < scene.gifts.length; g++) {
        const gift = scene.gifts[g];
        if (gift !== undefined && gift.active) maxY = Math.max(maxY, gift.y);
      }
    }
    expect(scene.santaFlights).toBe(1);
    expect(scene.giftCount).toBeGreaterThanOrEqual(SANTA_GIFT_MIN);
    expect(scene.giftCount).toBeLessThanOrEqual(SANTA_GIFT_MAX);
    expect(scene.giftsDropped).toBe(scene.giftCount);
    expect(maxActive).toBeGreaterThanOrEqual(SANTA_GIFT_MIN);
    expect(maxActive).toBeLessThanOrEqual(SANTA_GIFT_MAX);
    expect(maxY).toBeGreaterThan(HEIGHT * 0.2);
    expect(scene.santa.active).toBe(false);
    expect(scene.activeGiftCount).toBe(0);
  });

  it('Санта исчезает после пролёта и не зацикливается раньше интервала', () => {
    const scene = new SeasonalScene();
    scene.requestSantaNow();
    update(scene, SANTA_FLIGHT_SECONDS + 1.5);
    expect(scene.santa.active).toBe(false);
    expect(scene.santa.alpha).toBe(0);
    expect(scene.santaFlights).toBe(1);
    update(scene, 10);
    expect(scene.santaFlights).toBe(1);
  });

  it('детерминированность: одинаковый сид даёт одинаковую сцену', () => {
    const a = new SeasonalScene(12345);
    const b = new SeasonalScene(12345);
    a.requestSantaNow();
    b.requestSantaNow();
    update(a, 1);
    update(b, 1);
    expect(a.santa.x).toBe(b.santa.x);
    expect(a.santa.y).toBe(b.santa.y);
    expect(a.giftCount).toBe(b.giftCount);
    expect(a.giftsDropped).toBe(b.giftsDropped);
  });
});

describe('SeasonalScene: весенние коробки (S-1)', () => {
  it('весной появляются 2–3 коробки, затем исчезают и приходят снова', () => {
    const scene = new SeasonalScene();
    let time = 0;
    while (time < 1.5 && scene.activeBoxCount === 0) {
      scene.update(STEP, WIDTH, HEIGHT, 'spring', 'auto', 1, 200);
      time += STEP;
    }
    expect(scene.activeBoxCount).toBeGreaterThanOrEqual(SPRING_BOX_MIN);
    expect(scene.activeBoxCount).toBeLessThanOrEqual(SPRING_BOX_MAX);
    expect(scene.boxWaves).toBe(1);

    let firstLife = 0;
    for (let i = 0; i < scene.boxes.length; i++) {
      const box = scene.boxes[i];
      if (box !== undefined && box.active) firstLife = Math.max(firstLife, box.life);
    }
    expect(firstLife).toBeGreaterThan(0);
    update(scene, firstLife + 0.1, 'spring');
    expect(scene.activeBoxCount).toBe(0);

    update(scene, 13, 'spring');
    expect(scene.boxWaves).toBeGreaterThanOrEqual(2);
  });

  it('?season=spring&boxes=now: первая волна коробок появляется в первом же кадре', () => {
    const scene = new SeasonalScene();
    scene.requestBoxesNow();
    scene.update(STEP, WIDTH, HEIGHT, 'spring', 'auto', 1, 200);
    expect(scene.boxWaves).toBe(1);
    expect(scene.activeBoxCount).toBeGreaterThanOrEqual(SPRING_BOX_MIN);
    expect(scene.activeBoxCount).toBeLessThanOrEqual(SPRING_BOX_MAX);
    for (let i = 0; i < scene.boxes.length; i++) {
      const box = scene.boxes[i];
      if (box !== undefined && box.active) {
        expect(box.life).toBeGreaterThan(0);
        expect(box.age).toBeCloseTo(STEP, 10);
      }
    }
  });

  it('boxes=now не спавнит коробки при выключенных сезонных эффектах', () => {
    const scene = new SeasonalScene();
    scene.requestBoxesNow();
    scene.update(STEP, WIDTH, HEIGHT, 'spring', 'econom', 1, 200);
    expect(scene.boxWaves).toBe(0);
    expect(scene.activeBoxCount).toBe(0);
    scene.update(STEP, WIDTH, HEIGHT, 'spring', 'auto', 0.72, 200);
    expect(scene.boxWaves).toBe(0);
    expect(scene.activeBoxCount).toBe(0);
  });

  it('SeasonalAmbient передаёт boxesNow в сцену (демо-параметр)', () => {
    const ambient = new SeasonalAmbient('auto', false, true);
    ambient.update(STEP, WIDTH, HEIGHT, 'spring', 1, 200);
    expect(ambient.scene.boxWaves).toBe(1);
    expect(ambient.scene.activeBoxCount).toBeGreaterThanOrEqual(SPRING_BOX_MIN);
    expect(ambient.scene.activeBoxCount).toBeLessThanOrEqual(SPRING_BOX_MAX);
  });

  it('зимой коробок нет, весной нет Санты', () => {
    const winter = new SeasonalScene();
    winter.requestSantaNow();
    update(winter, 2, 'newyear');
    expect(winter.activeBoxCount).toBe(0);

    const spring = new SeasonalScene();
    spring.requestSantaNow();
    update(spring, 2, 'spring');
    expect(spring.santa.active).toBe(false);
    expect(spring.giftsDropped).toBe(0);
  });
});

describe('SeasonalScene: деградация и zero-GC', () => {
  it('Econom и renderScale < 0.85 отключают Санту и коробки', () => {
    const winter = new SeasonalScene();
    winter.requestSantaNow();
    update(winter, 3, 'newyear', 'econom', 1);
    expect(winter.enabled).toBe(false);
    expect(winter.santa.active).toBe(false);
    expect(winter.giftsDropped).toBe(0);

    update(winter, 3, 'newyear', 'auto', 0.849);
    expect(winter.santa.active).toBe(false);
    expect(winter.activeGiftCount).toBe(0);

    const spring = new SeasonalScene();
    update(spring, 3, 'spring', 'auto', 0.72);
    expect(spring.activeBoxCount).toBe(0);
    expect(spring.boxWaves).toBe(0);

    update(winter, 1, 'newyear', 'auto', 1);
    expect(winter.enabled).toBe(true);
    expect(winter.santa.active).toBe(true);
  });

  it('update переиспользует предсозданные объекты и массивы', () => {
    const scene = new SeasonalScene(SEASONAL_SCENE_SEED);
    const giftsRef = scene.gifts;
    const boxesRef = scene.boxes;
    const santaRef = scene.santa;
    const giftRefs = [];
    for (let i = 0; i < giftsRef.length; i++) giftRefs.push(giftsRef[i]);
    expect(giftsRef.length).toBe(SANTA_GIFT_CAPACITY);
    expect(boxesRef.length).toBe(SPRING_BOX_CAPACITY);

    scene.requestSantaNow();
    update(scene, 20);
    update(scene, 20, 'spring');
    update(scene, 20, 'newyear');

    expect(scene.gifts).toBe(giftsRef);
    expect(scene.boxes).toBe(boxesRef);
    expect(scene.santa).toBe(santaRef);
    for (let i = 0; i < giftsRef.length; i++) {
      expect(scene.gifts[i]).toBe(giftRefs[i]);
    }
  });
});

describe('Атлас: сезонные спрайты S-1', () => {
  it('содержит gift, santaSleigh и springBox вместе с прежними спрайтами', () => {
    expect(SEASONAL_SPRITE_KEYS).toEqual([
      'snowflake',
      'santaHat',
      'gift',
      'santaSleigh',
      'petal',
      'springBox',
    ]);
  });
});
