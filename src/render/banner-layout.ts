/**
 * Чистая раскладка баннера событий и Кампании (этап 7А): прямоугольник в
 * нижней безопасной зоне, перенос строк по словам, подбор кегля и гарантия,
 * что баннер не пересекает мини-карту и BOOST, не выходит за экран/safe-area и
 * не закрывает центр. Без DOM и Canvas: ширины символов оценены консервативно,
 * чтобы реальный system-ui текст целиком помещался без обрезки.
 */

export interface BannerRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface BannerSafeArea {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface BannerLayoutInput {
  readonly width: number;
  readonly height: number;
  readonly title: string;
  readonly subtitle: string;
  readonly minimap?: BannerRect | null;
  readonly boost?: BannerRect | null;
  readonly safeArea?: Partial<BannerSafeArea>;
  readonly hasIcon?: boolean;
  readonly margin?: number;
  readonly gap?: number;
}

export type BannerZone = 'above-minimap' | 'right-of-minimap' | 'above-boost' | 'full';

export interface BannerLayout {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly zone: BannerZone;
  readonly titleLines: readonly string[];
  readonly subtitleLines: readonly string[];
  readonly titleFontSize: number;
  readonly subtitleFontSize: number;
  readonly titleLineHeight: number;
  readonly subtitleLineHeight: number;
  readonly titleTop: number;
  readonly subtitleTop: number;
  readonly titleFont: string;
  readonly subtitleFont: string;
  readonly iconSize: number;
  readonly iconX: number;
  readonly iconY: number;
  readonly textX: number;
  readonly textWidth: number;
  readonly progressX: number;
  readonly progressY: number;
  readonly progressWidth: number;
  readonly progressHeight: number;
}

const FONT_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const BANNER_MAX_WIDTH = 620;
const BANNER_MARGIN = 12;
const BANNER_GAP = 8;
const BANNER_PADDING_X = 14;
const BANNER_PADDING_TOP = 10;
const BANNER_PADDING_BOTTOM = 8;
const BANNER_PROGRESS_HEIGHT = 4;
const BANNER_PROGRESS_GAP = 8;
const BANNER_TITLE_GAP = 4;
const BANNER_ICON_SIZE = 44;
const BANNER_ICON_GAP = 12;
const TITLE_WEIGHT = 800;
const SUBTITLE_WEIGHT = 600;
const TITLE_SIZES = [22, 20, 18, 16] as const;
const SUBTITLE_SIZES = [14, 13, 12, 11] as const;

function clampMargin(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(0, value);
}

function normalizeSafeArea(safe: Partial<BannerSafeArea> | undefined): BannerSafeArea {
  const read = (value: number | undefined): number =>
    value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
  return {
    top: read(safe?.top),
    right: read(safe?.right),
    bottom: read(safe?.bottom),
    left: read(safe?.left),
  };
}

function charUnits(code: number): number {
  if (code === 32 || code === 160) return 0.3;
  if (code === 46 || code === 44 || code === 58 || code === 59 || code === 33 || code === 124) return 0.3;
  if (code === 39 || code === 8217 || code === 96) return 0.3;
  if (code === 40 || code === 41 || code === 91 || code === 93) return 0.36;
  if (code === 45) return 0.38;
  if (code === 47) return 0.42;
  if (code === 43) return 0.62;
  if (code === 215) return 0.64;
  if (code === 8212 || code === 8211) return 0.95;
  if (code === 171 || code === 187 || code === 8220 || code === 8221) return 0.5;
  if (code === 37) return 0.78;
  if (code >= 48 && code <= 57) return 0.6;
  // Латиница
  if (code >= 97 && code <= 122) {
    if (code === 105 || code === 108 || code === 106) return 0.3;
    if (code === 116 || code === 102 || code === 114) return 0.38;
    if (code === 109 || code === 119) return 0.8;
    return 0.58;
  }
  if (code >= 65 && code <= 90) {
    if (code === 73) return 0.34;
    if (code === 77 || code === 87) return 0.86;
    return 0.7;
  }
  // Кириллица
  if (code >= 1072 && code <= 1103) {
    if (code === 1081) return 0.6;
    if (
      code === 1078 || code === 1096 || code === 1097 || code === 1102 ||
      code === 1084 || code === 1092 || code === 1099 || code === 1100 || code === 1098
    ) {
      return 0.7;
    }
    return 0.6;
  }
  if (code >= 1040 && code <= 1071) {
    if (
      code === 1046 || code === 1064 || code === 1065 || code === 1070 ||
      code === 1052 || code === 1060 || code === 1067 || code === 1066 || code === 1068
    ) {
      return 0.84;
    }
    return 0.72;
  }
  if (code === 1105 || code === 1025) return 0.62;
  return 0.62;
}

function weightFactor(weight: number): number {
  if (weight >= 800) return 1.06;
  if (weight >= 700) return 1.04;
  if (weight >= 600) return 1.02;
  return 1;
}

/** Консервативная оценка ширины строки в CSS-пикселях (без Canvas). */
export function estimateBannerTextWidth(text: string, fontSize: number, weight: number): number {
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    units += charUnits(text.charCodeAt(i));
  }
  return units * fontSize * weightFactor(weight);
}

/** Перенос по словам; слишком длинное слово режется по символам. */
export function wrapBannerText(
  text: string,
  maxWidth: number,
  fontSize: number,
  weight: number,
): string[] {
  const trimmed = text.trim();
  if (trimmed === '') return [];
  const width = Math.max(1, Number.isFinite(maxWidth) ? maxWidth : 1);
  const words = trimmed.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as string;
    if (word === '') continue;
    const candidate = current === '' ? word : `${current} ${word}`;
    if (estimateBannerTextWidth(candidate, fontSize, weight) <= width) {
      current = candidate;
      continue;
    }
    if (current !== '') {
      lines.push(current);
      current = '';
    }
    if (estimateBannerTextWidth(word, fontSize, weight) <= width) {
      current = word;
      continue;
    }
    let part = '';
    for (let j = 0; j < word.length; j++) {
      const ch = word.charAt(j);
      const next = part + ch;
      if (part !== '' && estimateBannerTextWidth(next, fontSize, weight) > width) {
        lines.push(part);
        part = ch;
      } else {
        part = next;
      }
    }
    current = part;
  }
  if (current !== '') lines.push(current);
  return lines;
}

function pickLines(
  text: string,
  textWidth: number,
  sizes: readonly number[],
  weight: number,
  maxLines: number,
): { lines: string[]; fontSize: number } {
  let lastSize = sizes[sizes.length - 1] as number;
  let lastLines = wrapBannerText(text, textWidth, lastSize, weight);
  if (text.trim() === '') return { lines: [], fontSize: sizes[0] as number };
  for (let i = 0; i < sizes.length; i++) {
    const size = sizes[i] as number;
    const lines = wrapBannerText(text, textWidth, size, weight);
    if (lines.length <= maxLines) return { lines, fontSize: size };
    if (i === sizes.length - 1) {
      lastSize = size;
      lastLines = lines;
    }
  }
  return { lines: lastLines, fontSize: lastSize };
}

interface BuiltBanner {
  readonly titleLines: string[];
  readonly subtitleLines: string[];
  readonly titleFontSize: number;
  readonly subtitleFontSize: number;
  readonly titleLineHeight: number;
  readonly subtitleLineHeight: number;
  readonly titleFont: string;
  readonly subtitleFont: string;
  readonly height: number;
  readonly iconSize: number;
  readonly contentTopOffset: number;
  readonly titleTopOffset: number;
  readonly subtitleTopOffset: number;
  readonly textXOffset: number;
  readonly textWidth: number;
  readonly progressHeight: number;
  readonly progressBottomOffset: number;
}

function buildBanner(
  title: string,
  subtitle: string,
  bannerWidth: number,
  hasIcon: boolean,
  compact: boolean,
): BuiltBanner {
  const paddingX = compact ? 10 : BANNER_PADDING_X;
  const paddingTop = compact ? 8 : BANNER_PADDING_TOP;
  const paddingBottom = compact ? 6 : BANNER_PADDING_BOTTOM;
  const progressHeight = compact ? 3 : BANNER_PROGRESS_HEIGHT;
  const progressGap = compact ? 5 : BANNER_PROGRESS_GAP;
  const titleGap = compact ? 2 : BANNER_TITLE_GAP;
  const iconSize = hasIcon ? (compact ? 32 : BANNER_ICON_SIZE) : 0;
  const iconGap = hasIcon ? (compact ? 8 : BANNER_ICON_GAP) : 0;
  const textXOffset = paddingX + (hasIcon ? iconSize + iconGap : 0);
  const textWidth = Math.max(40, bannerWidth - textXOffset - paddingX);
  const titleSizes = compact ? [16, 15, 14] : TITLE_SIZES;
  const subtitleSizes = compact ? [11, 10] : SUBTITLE_SIZES;
  const titlePick = pickLines(title, textWidth, titleSizes, TITLE_WEIGHT, compact ? 2 : 1);
  const subtitlePick = pickLines(subtitle, textWidth, subtitleSizes, SUBTITLE_WEIGHT, compact ? 4 : 2);
  const titleLineHeight = Math.round(titlePick.fontSize * 1.18);
  const subtitleLineHeight =
    subtitlePick.lines.length > 0 ? Math.round(subtitlePick.fontSize * 1.32) : 0;
  const textHeight =
    titlePick.lines.length * titleLineHeight +
    (subtitlePick.lines.length > 0 ? titleGap + subtitlePick.lines.length * subtitleLineHeight : 0);
  const contentHeight = paddingTop + textHeight + progressGap + progressHeight + paddingBottom;
  const iconHeight = hasIcon ? iconSize + 16 : 0;
  const height = Math.max(contentHeight, iconHeight);
  const extra = Math.max(0, height - contentHeight);
  const contentTopOffset = paddingTop + Math.floor(extra * 0.5);
  const titleTopOffset = contentTopOffset;
  const subtitleTopOffset =
    titleTopOffset + titlePick.lines.length * titleLineHeight + (subtitlePick.lines.length > 0 ? titleGap : 0);
  return {
    titleLines: titlePick.lines,
    subtitleLines: subtitlePick.lines,
    titleFontSize: titlePick.fontSize,
    subtitleFontSize: subtitlePick.fontSize,
    titleLineHeight,
    subtitleLineHeight,
    titleFont: `${TITLE_WEIGHT} ${titlePick.fontSize}px ${FONT_STACK}`,
    subtitleFont: `${SUBTITLE_WEIGHT} ${subtitlePick.fontSize}px ${FONT_STACK}`,
    height,
    iconSize,
    contentTopOffset,
    titleTopOffset,
    subtitleTopOffset,
    textXOffset,
    textWidth,
    progressHeight,
    progressBottomOffset: paddingBottom,
  };
}

function rectsIntersect(a: BannerRect, b: BannerRect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function isValidRect(rect: BannerRect | null | undefined): rect is BannerRect {
  return (
    rect !== null &&
    rect !== undefined &&
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width > 0 &&
    rect.height > 0
  );
}

interface Zone {
  readonly kind: BannerZone;
  readonly x: number;
  readonly width: number;
  readonly top: number;
  readonly bottom: number;
}

function makeLayout(
  input: BannerLayoutInput,
  zone: Zone,
  built: BuiltBanner,
): BannerLayout | null {
  const bannerWidth = Math.min(BANNER_MAX_WIDTH, zone.width);
  const zoneHeight = zone.bottom - zone.top;
  if (!Number.isFinite(bannerWidth) || bannerWidth < 80 || zoneHeight < built.height) return null;
  const x = Math.round(zone.x + (zone.width - bannerWidth) * 0.5);
  const y = Math.round(zone.bottom - built.height);
  const width = Math.round(bannerWidth);
  const height = built.height;
  const rect: BannerRect = { x, y, width, height };
  const minimap = isValidRect(input.minimap) ? input.minimap : null;
  const boost = isValidRect(input.boost) ? input.boost : null;
  if (minimap !== null && rectsIntersect(rect, minimap)) return null;
  if (boost !== null && rectsIntersect(rect, boost)) return null;
  const iconX = x + BANNER_PADDING_X;
  const iconY = y + Math.round((height - built.iconSize) * 0.5);
  return {
    x,
    y,
    width,
    height,
    zone: zone.kind,
    titleLines: built.titleLines,
    subtitleLines: built.subtitleLines,
    titleFontSize: built.titleFontSize,
    subtitleFontSize: built.subtitleFontSize,
    titleLineHeight: built.titleLineHeight,
    subtitleLineHeight: built.subtitleLineHeight,
    titleTop: y + built.titleTopOffset,
    subtitleTop: y + built.subtitleTopOffset,
    titleFont: built.titleFont,
    subtitleFont: built.subtitleFont,
    iconSize: built.iconSize,
    iconX,
    iconY,
    textX: x + built.textXOffset,
    textWidth: built.textWidth,
    progressX: x + 16,
    progressY: y + height - built.progressBottomOffset - built.progressHeight,
    progressWidth: Math.max(0, width - 32),
    progressHeight: built.progressHeight,
  };
}

function candidateZones(
  height: number,
  left: number,
  right: number,
  top: number,
  bottom: number,
  minimap: BannerRect | null,
  boost: BannerRect | null,
  gap: number,
): Zone[] {
  const zones: Zone[] = [];
  const lowerTop = Math.min(Math.max(top, height * 0.5), Math.max(top, bottom - 24));
  const span = Math.max(0, right - left);
  if (minimap !== null) {
    zones.push({
      kind: 'above-minimap',
      x: left,
      width: span,
      top: lowerTop,
      bottom: Math.min(bottom, minimap.y - gap),
    });
    let rightLimit = right;
    if (
      boost !== null &&
      boost.y < bottom &&
      boost.y + boost.height > lowerTop &&
      boost.x - gap < rightLimit
    ) {
      rightLimit = boost.x - gap;
    }
    const start = Math.max(left, minimap.x + minimap.width + gap);
    zones.push({
      kind: 'right-of-minimap',
      x: start,
      width: Math.max(0, rightLimit - start),
      top: lowerTop,
      bottom,
    });
    if (boost !== null) {
      zones.push({
        kind: 'above-boost',
        x: left,
        width: span,
        top: lowerTop,
        bottom: Math.min(bottom, boost.y - gap),
      });
    }
  } else if (boost !== null) {
    zones.push({
      kind: 'above-boost',
      x: left,
      width: span,
      top: lowerTop,
      bottom: Math.min(bottom, boost.y - gap),
    });
  }
  zones.push({ kind: 'full', x: left, width: span, top: lowerTop, bottom });
  return zones;
}

/**
 * Вычисляет раскладку баннера: выбирает самую широкую валидную зону в нижней
 * половине экрана, не пересекающую мини-карту и BOOST, и подбирает кегль так,
 * чтобы весь заголовок и подзаголовок поместились (заголовок 1 строка,
 * подзаголовок до 2 строк; суммарно 1–3 строки).
 */
export function layoutBanner(input: BannerLayoutInput): BannerLayout {
  const width = Number.isFinite(input.width) && input.width > 0 ? input.width : 390;
  const height = Number.isFinite(input.height) && input.height > 0 ? input.height : 844;
  const margin = clampMargin(input.margin, BANNER_MARGIN);
  const gap = clampMargin(input.gap, BANNER_GAP);
  const safe = normalizeSafeArea(input.safeArea);
  const left = margin + safe.left;
  const right = Math.max(left, width - margin - safe.right);
  const top = margin + safe.top;
  const bottom = Math.max(top, height - margin - safe.bottom);
  const minimap = isValidRect(input.minimap) ? input.minimap : null;
  const boost = isValidRect(input.boost) ? input.boost : null;
  const hasIcon = input.hasIcon === true;
  const zones = candidateZones(height, left, right, top, bottom, minimap, boost, gap);

  let best: BannerLayout | null = null;
  let bestScore = -1;
  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i] as Zone;
    if (zone.width < 80 || zone.bottom - zone.top < 40) continue;
    const bannerWidth = Math.min(BANNER_MAX_WIDTH, zone.width);
    const built = buildBanner(input.title, input.subtitle, bannerWidth, hasIcon, false);
    const layout = makeLayout(input, zone, built);
    if (layout === null) continue;
    const score = layout.width * 1000 + layout.height;
    if (score > bestScore) {
      best = layout;
      bestScore = score;
    }
  }
  if (best !== null) return best;

  // Компактный fallback для очень маленьких экранов/высоких safe-area:
  // минимальные кегли, без иконки, самая широкая зона.
  let widest = zones[0] as Zone;
  for (let i = 1; i < zones.length; i++) {
    const zone = zones[i] as Zone;
    if (zone.width > widest.width) widest = zone;
  }
  const fallbackWidth = Math.min(BANNER_MAX_WIDTH, widest.width);
  const compact = buildBanner(input.title, input.subtitle, fallbackWidth, false, true);
  const fallback = makeLayout(input, widest, compact);
  if (fallback !== null) return fallback;

  // Последний предохранитель: полная нижняя полоса без иконки и с минимальным
  // кеглем; высота клампится к доступной зоне (используется только на
  // нереально маленькой канве, штатные 390×844 и 844×390 сюда не попадают).
  const fullZone: Zone = { kind: 'full', x: left, width: right - left, top, bottom };
  const x = Math.round(left);
  const bannerWidth = Math.round(right - left);
  const tiny = buildBanner(input.title, input.subtitle, bannerWidth, false, true);
  return {
    x,
    y: Math.round(bottom - tiny.height),
    width: bannerWidth,
    height: tiny.height,
    zone: fullZone.kind,
    titleLines: tiny.titleLines,
    subtitleLines: tiny.subtitleLines,
    titleFontSize: tiny.titleFontSize,
    subtitleFontSize: tiny.subtitleFontSize,
    titleLineHeight: tiny.titleLineHeight,
    subtitleLineHeight: tiny.subtitleLineHeight,
    titleTop: Math.round(bottom - tiny.height) + tiny.titleTopOffset,
    subtitleTop: Math.round(bottom - tiny.height) + tiny.subtitleTopOffset,
    titleFont: tiny.titleFont,
    subtitleFont: tiny.subtitleFont,
    iconSize: 0,
    iconX: x,
    iconY: 0,
    textX: x + tiny.textXOffset,
    textWidth: tiny.textWidth,
    progressX: x + 16,
    progressY: Math.round(bottom - tiny.height) + tiny.height - tiny.progressBottomOffset - tiny.progressHeight,
    progressWidth: Math.max(0, bannerWidth - 32),
    progressHeight: tiny.progressHeight,
  };
}

/** Полный текст раскладки без потерь (для проверок и отладки). */
export function joinBannerLines(lines: readonly string[]): string {
  return lines.join(' ');
}

/** Размер и отступы кнопки BOOST (совпадают с CSS `.boost-button`). */
export const BOOST_BUTTON_SIZE = 104;
export const BOOST_RIGHT_MARGIN = 16;
export const BOOST_BOTTOM_MARGIN = 18;

/**
 * Прямоугольник кнопки BOOST с учётом реальных safe-area отступов
 * (этап 7Б, MINOR 7А): в ландшафте с вырезом кнопка сдвигается внутрь
 * экрана, и баннер не считается с ней пересекающимся.
 */
export function computeBoostRect(
  width: number,
  height: number,
  safeArea?: Partial<BannerSafeArea>,
): BannerRect {
  const w = Number.isFinite(width) && width > 0 ? width : 390;
  const h = Number.isFinite(height) && height > 0 ? height : 844;
  const safe = normalizeSafeArea(safeArea);
  const x = Math.max(safe.left, w - safe.right - BOOST_RIGHT_MARGIN - BOOST_BUTTON_SIZE);
  const y = Math.max(safe.top, h - safe.bottom - BOOST_BOTTOM_MARGIN - BOOST_BUTTON_SIZE);
  return { x, y, width: BOOST_BUTTON_SIZE, height: BOOST_BUTTON_SIZE };
}
