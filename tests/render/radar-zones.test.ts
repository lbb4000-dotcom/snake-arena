import { describe, expect, it } from 'vitest';
import {
  RADAR_EDGE_MARGIN,
  RADAR_ZONE_PADDING,
  applyRadarExclusions,
  computeRadarArrow,
  createHudExclusions,
  createRadarArrow,
  createRadarCircleZone,
  createRadarRectZone,
  fillHudExclusions,
  isInExclusionZone,
} from '../../src/render/radar';
import type { MutableRadarExclusions, RadarExclusions } from '../../src/render/radar';

function singleRect(x: number, y: number, w: number, h: number, padding = 20): MutableRadarExclusions {
  const zone = createRadarRectZone();
  zone.x = x;
  zone.y = y;
  zone.w = w;
  zone.h = h;
  return { rects: [zone], circles: [], padding };
}

function singleCircle(x: number, y: number, r: number, padding = 20): MutableRadarExclusions {
  const zone = createRadarCircleZone();
  zone.x = x;
  zone.y = y;
  zone.r = r;
  return { rects: [], circles: [zone], padding };
}

function withinSafe(x: number, y: number, width: number, height: number, margin: number): boolean {
  return x >= margin - 1e-9 && x <= width - margin + 1e-9 && y >= margin - 1e-9 && y <= height - margin + 1e-9;
}

describe('Стрелки радара: отсечение запретных зон (этап 7А)', () => {
  it('прямоугольная зона: стрелка выталкивается из паузы, угол сохраняется', () => {
    const exclusions = singleRect(1220, 10, 48, 48, RADAR_ZONE_PADDING);
    const arrow = createRadarArrow();
    arrow.x = 1240;
    arrow.y = 40;
    arrow.angle = 0.7;
    arrow.distance = 900;
    expect(isInExclusionZone(1240, 40, exclusions)).toBe(true);
    const moved = applyRadarExclusions(arrow, 1280, 800, RADAR_EDGE_MARGIN, exclusions);
    expect(moved).toBe(true);
    expect(isInExclusionZone(arrow.x, arrow.y, exclusions)).toBe(false);
    expect(withinSafe(arrow.x, arrow.y, 1280, 800, RADAR_EDGE_MARGIN)).toBe(true);
    expect(arrow.angle).toBe(0.7);
    expect(arrow.onScreen).toBe(false);
  });

  it('круглая зона BOOST: стрелка выталкивается за пределы круга с padding', () => {
    const exclusions = singleCircle(1212, 730, 52, RADAR_ZONE_PADDING);
    const arrow = createRadarArrow();
    arrow.x = 1220;
    arrow.y = 740;
    expect(isInExclusionZone(arrow.x, arrow.y, exclusions)).toBe(true);
    const moved = applyRadarExclusions(arrow, 1280, 800, RADAR_EDGE_MARGIN, exclusions);
    expect(moved).toBe(true);
    expect(isInExclusionZone(arrow.x, arrow.y, exclusions)).toBe(false);
    expect(withinSafe(arrow.x, arrow.y, 1280, 800, RADAR_EDGE_MARGIN)).toBe(true);
    const dx = arrow.x - 1212;
    const dy = arrow.y - 740 + 10;
    const r = 52 + RADAR_ZONE_PADDING;
    expect(dx * dx + dy * dy).toBeGreaterThanOrEqual(r * r - 1e-6);
  });

  it('computeRadarArrow с зонами: цель внизу справа не оставляет стрелку на BOOST', () => {
    const exclusions = createHudExclusions();
    fillHudExclusions(exclusions, 1280, 800, false);
    const arrow = createRadarArrow();
    computeRadarArrow(640, 400, 3000, 2000, 1280, 800, RADAR_EDGE_MARGIN, arrow, exclusions);
    expect(arrow.onScreen).toBe(false);
    expect(isInExclusionZone(arrow.x, arrow.y, exclusions)).toBe(false);
    expect(withinSafe(arrow.x, arrow.y, 1280, 800, RADAR_EDGE_MARGIN)).toBe(true);
    expect(arrow.angle).toBeCloseTo(Math.atan2(1600, 2360), 6);

    // Без зон прежнее поведение: угол в правый нижний угол safe-area (внутри BOOST-зоны).
    const plain = createRadarArrow();
    computeRadarArrow(640, 400, 3000, 2000, 1280, 800, RADAR_EDGE_MARGIN, plain);
    expect(plain.x).toBeCloseTo(1162.15, 5);
    expect(plain.y).toBeCloseTo(754, 5);
    expect(isInExclusionZone(plain.x, plain.y, exclusions)).toBe(true);
  });

  it('fillHudExclusions: все зоны HUD заполнены и каждая отсекается', () => {
    const exclusions = createHudExclusions();
    fillHudExclusions(exclusions, 1280, 800, true);
    expect(exclusions.padding).toBe(RADAR_ZONE_PADDING);
    expect(exclusions.rects).toHaveLength(6);
    expect(exclusions.circles).toHaveLength(1);
    // Панель слева сверху (кампания — 122 px), верхняя полоса, пауза, гараж, настройки, мини-карта.
    const panel = exclusions.rects[0];
    expect(panel).toMatchObject({ x: 14, y: 14, w: 236, h: 122 });
    const strip = exclusions.rects[1];
    expect(strip?.x).toBeCloseTo(480, 6);
    expect(strip?.w).toBe(320);
    const pause = exclusions.rects[2];
    expect(pause).toMatchObject({ x: 1220, y: 10, w: 48, h: 48 });
    const garage = exclusions.rects[3];
    expect(garage?.w).toBe(130);
    expect(garage?.h).toBe(34);
    const settings = exclusions.rects[4];
    expect(settings?.w).toBe(130);
    expect(settings?.h).toBe(34);
    const minimap = exclusions.rects[5];
    expect(minimap).toMatchObject({ x: 14, y: 636, w: 150, h: 150 });
    const boost = exclusions.circles[0];
    expect(boost).toMatchObject({ x: 1212, y: 730, r: 52 });

    const zones = exclusions.rects;
    for (let i = 0; i < zones.length; i++) {
      const zone = zones[i];
      if (zone === undefined) continue;
      const arrow = createRadarArrow();
      arrow.x = zone.x + zone.w * 0.5;
      arrow.y = zone.y + zone.h * 0.5;
      arrow.angle = -1.1;
      expect(isInExclusionZone(arrow.x, arrow.y, exclusions)).toBe(true);
      applyRadarExclusions(arrow, 1280, 800, RADAR_EDGE_MARGIN, exclusions);
      expect(isInExclusionZone(arrow.x, arrow.y, exclusions), `зона ${i}`).toBe(false);
      expect(withinSafe(arrow.x, arrow.y, 1280, 800, RADAR_EDGE_MARGIN), `зона ${i}`).toBe(true);
      expect(arrow.angle).toBe(-1.1);
    }
    const boostArrow = createRadarArrow();
    const b = exclusions.circles[0];
    boostArrow.x = b?.x ?? 0;
    boostArrow.y = b?.y ?? 0;
    applyRadarExclusions(boostArrow, 1280, 800, RADAR_EDGE_MARGIN, exclusions);
    expect(isInExclusionZone(boostArrow.x, boostArrow.y, exclusions)).toBe(false);
    expect(withinSafe(boostArrow.x, boostArrow.y, 1280, 800, RADAR_EDGE_MARGIN)).toBe(true);
  });

  it('узкий смартфон: кнопки гаража/настроек скрыты, BOOST и пауза остаются в зонах', () => {
    const exclusions = createHudExclusions();
    fillHudExclusions(exclusions, 390, 844, false);
    expect(exclusions.rects[0]).toMatchObject({ x: 14, y: 14, w: 236, h: 96 });
    expect(exclusions.rects[2]).toMatchObject({ x: 330, y: 10, w: 48, h: 48 });
    expect(exclusions.rects[3]?.w).toBe(0);
    expect(exclusions.rects[3]?.h).toBe(0);
    expect(exclusions.rects[4]?.w).toBe(0);
    expect(exclusions.rects[5]).toMatchObject({ x: 14, y: 680, w: 150, h: 150 });
    expect(exclusions.circles[0]).toMatchObject({ x: 322, y: 774, r: 52 });
    const arrow = createRadarArrow();
    arrow.x = 322;
    arrow.y = 774;
    applyRadarExclusions(arrow, 390, 844, RADAR_EDGE_MARGIN, exclusions);
    expect(isInExclusionZone(arrow.x, arrow.y, exclusions)).toBe(false);
    expect(withinSafe(arrow.x, arrow.y, 390, 844, RADAR_EDGE_MARGIN)).toBe(true);
  });

  it('несколько перекрывающихся зон и пустой набор обрабатываются безопасно', () => {
    const a = createRadarRectZone();
    a.x = 100;
    a.y = 100;
    a.w = 120;
    a.h = 120;
    const b = createRadarRectZone();
    b.x = 160;
    b.y = 100;
    b.w = 120;
    b.h = 120;
    const c = createRadarCircleZone();
    c.x = 240;
    c.y = 200;
    c.r = 40;
    const exclusions: RadarExclusions = { rects: [a, b], circles: [c], padding: 10 };
    const arrow = createRadarArrow();
    arrow.x = 200;
    arrow.y = 160;
    applyRadarExclusions(arrow, 800, 600, 46, exclusions);
    expect(isInExclusionZone(arrow.x, arrow.y, exclusions)).toBe(false);

    const empty: RadarExclusions = { rects: [], circles: [], padding: 0 };
    const untouched = createRadarArrow();
    untouched.x = 333;
    untouched.y = 222;
    expect(applyRadarExclusions(untouched, 800, 600, 46, empty)).toBe(false);
    expect(untouched.x).toBe(333);
    expect(untouched.y).toBe(222);
  });

  it('стрелка у самого края экрана остаётся в safe-area после сдвига', () => {
    const exclusions = singleCircle(1212, 730, 52, 20);
    const arrow = createRadarArrow();
    arrow.x = 1234;
    arrow.y = 754;
    applyRadarExclusions(arrow, 1280, 800, 46, exclusions);
    expect(arrow.x).toBeLessThanOrEqual(1234 + 1e-9);
    expect(arrow.y).toBeLessThanOrEqual(754 + 1e-9);
    expect(arrow.x).toBeGreaterThanOrEqual(46 - 1e-9);
    expect(arrow.y).toBeGreaterThanOrEqual(46 - 1e-9);
    expect(isInExclusionZone(arrow.x, arrow.y, exclusions)).toBe(false);
  });
});
