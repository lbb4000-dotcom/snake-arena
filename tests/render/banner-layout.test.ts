import { describe, expect, it } from 'vitest';
import {
  BANNER_MAX_WIDTH,
  BOOST_BOTTOM_MARGIN,
  BOOST_BUTTON_SIZE,
  BOOST_RIGHT_MARGIN,
  computeBoostRect,
  estimateBannerTextWidth,
  joinBannerLines,
  layoutBanner,
  wrapBannerText,
} from '../../src/render/banner-layout';
import type { BannerLayout, BannerRect } from '../../src/render/banner-layout';
import { EVENT_PHRASES } from '../../src/game/events';
import {
  CAMPAIGN_COMPLETE_SUBTITLES,
  CAMPAIGN_DEFEAT_SUBTITLES,
  CAMPAIGN_SIREN_SUBTITLES,
  CAMPAIGN_VICTORY_SUBTITLES,
} from '../../src/game/campaign';
import { MINIMAP_MARGIN, MINIMAP_SIZE } from '../../src/render/minimap';

function minimapRect(height: number): BannerRect {
  return {
    x: MINIMAP_MARGIN,
    y: height - MINIMAP_MARGIN - MINIMAP_SIZE,
    width: MINIMAP_SIZE,
    height: MINIMAP_SIZE,
  };
}

function boostRect(width: number, height: number): BannerRect {
  return { x: width - 16 - 104, y: height - 18 - 104, width: 104, height: 104 };
}

function intersects(a: BannerRect, b: BannerRect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

const CHEST_HINT_TITLE = 'Сундук!';
const CHEST_HINT_SUBTITLE = 'Удерживайтесь в круге 2.5 с или обвейте сундук телом';

function checkFullText(layout: BannerLayout, title: string, subtitle: string): void {
  expect(layout.titleLines.length).toBeGreaterThanOrEqual(1);
  expect(joinBannerLines(layout.titleLines)).toBe(title);
  expect(joinBannerLines(layout.subtitleLines)).toBe(subtitle);
  const totalLines = layout.titleLines.length + layout.subtitleLines.length;
  expect(totalLines).toBeGreaterThanOrEqual(1);
  expect(totalLines).toBeLessThanOrEqual(3);
}

function checkInside(layout: BannerLayout, width: number, height: number): void {
  expect(layout.x).toBeGreaterThanOrEqual(0);
  expect(layout.y).toBeGreaterThanOrEqual(0);
  expect(layout.x + layout.width).toBeLessThanOrEqual(width);
  expect(layout.y + layout.height).toBeLessThanOrEqual(height);
  expect(layout.width).toBeLessThanOrEqual(BANNER_MAX_WIDTH);
  expect(layout.progressX).toBeGreaterThanOrEqual(layout.x);
  expect(layout.progressX + layout.progressWidth).toBeLessThanOrEqual(layout.x + layout.width);
  expect(layout.progressY).toBeGreaterThanOrEqual(layout.y);
  expect(layout.progressY + layout.progressHeight).toBeLessThanOrEqual(layout.y + layout.height);
  expect(layout.textX).toBeGreaterThanOrEqual(layout.x);
  expect(layout.textX + layout.textWidth).toBeLessThanOrEqual(layout.x + layout.width);
}

describe('Раскладка баннера этапа 7А: вне мини-карты и без обрезки', () => {
  it('портрет 390×844: длинная подсказка сундука целиком, выше мини-карты и BOOST', () => {
    const width = 390;
    const height = 844;
    const minimap = minimapRect(height);
    const boost = boostRect(width, height);
    const layout = layoutBanner({
      width,
      height,
      title: CHEST_HINT_TITLE,
      subtitle: CHEST_HINT_SUBTITLE,
      minimap,
      boost,
      hasIcon: true,
    });
    checkInside(layout, width, height);
    checkFullText(layout, CHEST_HINT_TITLE, CHEST_HINT_SUBTITLE);
    expect(layout.titleLines).toHaveLength(1);
    expect(layout.subtitleLines.length).toBe(2);
    expect(layout.titleFontSize).toBeGreaterThanOrEqual(16);
    expect(layout.subtitleFontSize).toBeGreaterThanOrEqual(11);
    expect(intersects(layout, minimap)).toBe(false);
    expect(intersects(layout, boost)).toBe(false);
    // Нижняя зона, не закрывает центр/игрока (половина высоты экрана).
    expect(layout.y).toBeGreaterThanOrEqual(height * 0.5);
    expect(layout.y).toBeGreaterThanOrEqual(width * 0.6);
    // Портрет: баннер над мини-картой с зазором.
    expect(layout.y + layout.height).toBeLessThanOrEqual(minimap.y);
    expect(layout.zone).toBe('above-minimap');
  });

  it('ландшафт 844×390: баннер справа от мини-карты, не пересекает её и BOOST', () => {
    const width = 844;
    const height = 390;
    const minimap = minimapRect(height);
    const boost = boostRect(width, height);
    const layout = layoutBanner({
      width,
      height,
      title: CHEST_HINT_TITLE,
      subtitle: CHEST_HINT_SUBTITLE,
      minimap,
      boost,
      hasIcon: true,
    });
    checkInside(layout, width, height);
    checkFullText(layout, CHEST_HINT_TITLE, CHEST_HINT_SUBTITLE);
    expect(intersects(layout, minimap)).toBe(false);
    expect(intersects(layout, boost)).toBe(false);
    expect(layout.x).toBeGreaterThanOrEqual(minimap.x + minimap.width);
    expect(layout.x + layout.width).toBeLessThanOrEqual(boost.x);
    expect(layout.y).toBeGreaterThanOrEqual(height * 0.5);
    expect(layout.y + layout.height).toBeLessThanOrEqual(height - 12);
    expect(layout.zone).toBe('right-of-minimap');
    expect(layout.subtitleLines).toHaveLength(1);
  });

  it('safe-area отступы соблюдаются по всем границам и не ломают обход мини-карты', () => {
    const width = 390;
    const height = 844;
    const safeArea = { top: 44, right: 20, bottom: 34, left: 16 };
    const minimap = minimapRect(height);
    const boost = boostRect(width, height);
    const layout = layoutBanner({
      width,
      height,
      title: CHEST_HINT_TITLE,
      subtitle: CHEST_HINT_SUBTITLE,
      minimap,
      boost,
      safeArea,
      hasIcon: true,
    });
    const margin = 12;
    checkInside(layout, width, height);
    checkFullText(layout, CHEST_HINT_TITLE, CHEST_HINT_SUBTITLE);
    expect(intersects(layout, minimap)).toBe(false);
    expect(intersects(layout, boost)).toBe(false);
    expect(layout.x).toBeGreaterThanOrEqual(margin + safeArea.left);
    expect(layout.x + layout.width).toBeLessThanOrEqual(width - margin - safeArea.right);
    expect(layout.y).toBeGreaterThanOrEqual(margin + safeArea.top);
    expect(layout.y + layout.height).toBeLessThanOrEqual(height - margin - safeArea.bottom);
  });

  it('длинные строки переносятся по словам, ни одна строка не шире текстовой зоны', () => {
    const text =
      'Ничего страшного: прокачайтесь в Гараже и возвращайтесь — длинная подсказка для узкого экрана';
    const maxWidth = 180;
    for (const size of [22, 18, 14, 11]) {
      const lines = wrapBannerText(text, maxWidth, size, 600);
      expect(lines.length).toBeGreaterThan(1);
      expect(joinBannerLines(lines)).toBe(text);
      for (const line of lines) {
        expect(estimateBannerTextWidth(line, size, 600)).toBeLessThanOrEqual(maxWidth + 1e-6);
      }
    }
    const layout = layoutBanner({
      width: 390,
      height: 844,
      title: 'Очень длинный заголовок баннера',
      subtitle: text,
      minimap: minimapRect(844),
      boost: boostRect(390, 844),
      hasIcon: true,
    });
    checkInside(layout, 390, 844);
    expect(intersects(layout, minimapRect(844))).toBe(false);
    expect(joinBannerLines(layout.titleLines)).toBe('Очень длинный заголовок баннера');
    expect(joinBannerLines(layout.subtitleLines)).toBe(text);
    for (const line of [...layout.titleLines, ...layout.subtitleLines]) {
      expect(line.length).toBeGreaterThan(0);
    }
    for (const line of layout.titleLines) {
      expect(estimateBannerTextWidth(line, layout.titleFontSize, 800)).toBeLessThanOrEqual(
        layout.textWidth + 1e-6,
      );
    }
    for (const line of layout.subtitleLines) {
      expect(estimateBannerTextWidth(line, layout.subtitleFontSize, 600)).toBeLessThanOrEqual(
        layout.textWidth + 1e-6,
      );
    }
  });

  it('все фразы событий и Кампании помещаются без обрезки на 390×844 и 844×390', () => {
    const phrases: { title: string; subtitle: string }[] = [];
    for (const kind of Object.keys(EVENT_PHRASES) as (keyof typeof EVENT_PHRASES)[]) {
      for (const phrase of EVENT_PHRASES[kind]) phrases.push(phrase);
    }
    const campaignTitles = [
      'ВНИМАНИЕ: БОСС!',
      'УРОВЕНЬ ПРОЙДЕН!',
      'ПОРАЖЕНИЕ',
      'КАМПАНИЯ ПРОЙДЕНА!',
    ];
    const campaignSubtitles = [
      ...CAMPAIGN_SIREN_SUBTITLES,
      ...CAMPAIGN_VICTORY_SUBTITLES,
      ...CAMPAIGN_DEFEAT_SUBTITLES,
      ...CAMPAIGN_COMPLETE_SUBTITLES,
    ];
    for (const subtitle of campaignSubtitles) {
      phrases.push({ title: campaignTitles[0] as string, subtitle });
    }
    for (const size of [
      { width: 390, height: 844 },
      { width: 844, height: 390 },
    ]) {
      const minimap = minimapRect(size.height);
      const boost = boostRect(size.width, size.height);
      for (const phrase of phrases) {
        const layout = layoutBanner({
          width: size.width,
          height: size.height,
          title: phrase.title,
          subtitle: phrase.subtitle,
          minimap,
          boost,
          hasIcon: true,
        });
        checkInside(layout, size.width, size.height);
        checkFullText(layout, phrase.title, phrase.subtitle);
        expect(intersects(layout, minimap)).toBe(false);
        expect(intersects(layout, boost)).toBe(false);
        expect(layout.y).toBeGreaterThanOrEqual(size.height * 0.5);
      }
    }
  });

  it('без мини-карты баннер остаётся в нижней безопасной зоне и не пересекает BOOST', () => {
    const width = 390;
    const height = 844;
    const boost = boostRect(width, height);
    const layout = layoutBanner({
      width,
      height,
      title: 'Лихорадка!',
      subtitle: 'Жмите BOOST без энергии — лут сыплется вдвое чаще',
      boost,
      hasIcon: false,
    });
    checkInside(layout, width, height);
    checkFullText(layout, 'Лихорадка!', 'Жмите BOOST без энергии — лут сыплется вдвое чаще');
    expect(intersects(layout, boost)).toBe(false);
    expect(layout.y).toBeGreaterThanOrEqual(height * 0.5);
    expect(layout.iconSize).toBe(0);
  });
});

describe('MINOR 7А: BOOST учитывает safe-area и пересчитывается при resize', () => {
  it('computeBoostRect без safe-area совпадает с прежней формулой CSS', () => {
    const rect = computeBoostRect(844, 390);
    expect(rect).toEqual({
      x: 844 - 16 - 104,
      y: 390 - 18 - 104,
      width: 104,
      height: 104,
    });
    expect(BOOST_BUTTON_SIZE).toBe(104);
    expect(BOOST_RIGHT_MARGIN).toBe(16);
    expect(BOOST_BOTTOM_MARGIN).toBe(18);
  });

  it('computeBoostRect в ландшафте с вырезом сдвигает кнопку внутрь на safe-area', () => {
    const rect = computeBoostRect(844, 390, { right: 44, bottom: 21, left: 44, top: 0 });
    expect(rect.x).toBe(844 - 44 - 16 - 104);
    expect(rect.y).toBe(390 - 21 - 18 - 104);
    // Кнопка целиком внутри безопасной области.
    expect(rect.x + rect.width).toBeLessThanOrEqual(844 - 44);
    expect(rect.y + rect.height).toBeLessThanOrEqual(390 - 21);
    // Нечисловые/отрицательные отступы игнорируются.
    const invalid = computeBoostRect(390, 844, { right: Number.NaN, bottom: -50 });
    expect(invalid.x).toBe(390 - 16 - 104);
    expect(invalid.y).toBe(844 - 18 - 104);
  });

  it('баннер не пересекает BOOST с safe-area и укладывается в безопасную зону', () => {
    const width = 844;
    const height = 390;
    const safe = { right: 44, bottom: 21, left: 44, top: 0 };
    const boost = computeBoostRect(width, height, safe);
    const layout = layoutBanner({
      width,
      height,
      title: 'Лиxорадка!',
      subtitle: 'Жмите BOOST без энергии — лут сыплется вдвое чаще',
      minimap: { x: 12, y: height - 12 - 140, width: 140, height: 140 },
      boost,
      safeArea: safe,
      hasIcon: true,
    });
    expect(intersects(layout, boost)).toBe(false);
    expect(layout.x).toBeGreaterThanOrEqual(12 + safe.left);
    expect(layout.x + layout.width).toBeLessThanOrEqual(width - 12 - safe.right);
    expect(layout.y + layout.height).toBeLessThanOrEqual(height - 12 - safe.bottom);
  });
});
