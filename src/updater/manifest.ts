/**
 * Манифест OTA (`manifest.json` на GitHub Pages): схема, парсер и валидатор.
 * Обязательные поля: version/currentVersion/minNativeVersion (SemVer),
 * date (ISO 8601), changelog, url (абсолютный https-URL на dist.zip),
 * ios/android (строки платформ) и assets (список строк). Любой мусор
 * (не-объект, битый JSON, неверные типы, http/относительный url) даёт null
 * без исключений.
 */
import { isValidSemver } from './semver';

export interface UpdateManifest {
  readonly version: string;
  readonly currentVersion: string;
  readonly minNativeVersion: string;
  readonly date: string;
  readonly changelog: string;
  readonly url: string;
  readonly ios: string;
  readonly android: string;
  readonly assets: readonly string[];
}

const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Абсолютный https-URL с непустым хостом. */
export function isValidHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed !== value) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!ISO_DATE_RE.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}

function validateRecord(record: Record<string, unknown>): UpdateManifest | null {
  const version = record.version;
  const currentVersion = record.currentVersion;
  const minNativeVersion = record.minNativeVersion;
  const date = record.date;
  const changelog = record.changelog;
  const url = record.url;
  const ios = record.ios;
  const android = record.android;
  const assets = record.assets;

  if (typeof version !== 'string' || !isValidSemver(version)) return null;
  if (typeof currentVersion !== 'string' || !isValidSemver(currentVersion)) return null;
  if (typeof minNativeVersion !== 'string' || !isValidSemver(minNativeVersion)) return null;
  if (!isValidIsoDate(date)) return null;
  if (typeof changelog !== 'string' || changelog.trim().length === 0) return null;
  if (!isValidHttpsUrl(url)) return null;
  if (typeof ios !== 'string' || ios.trim().length === 0) return null;
  if (typeof android !== 'string' || android.trim().length === 0) return null;
  if (!Array.isArray(assets)) return null;
  const normalizedAssets: string[] = [];
  for (let i = 0; i < assets.length; i++) {
    const item = assets[i];
    if (typeof item !== 'string' || item.trim().length === 0) return null;
    normalizedAssets.push(item);
  }
  return {
    version,
    currentVersion,
    minNativeVersion,
    date,
    changelog,
    url,
    ios,
    android,
    assets: normalizedAssets,
  };
}

/** Разбирает и валидирует манифест; принимает объект или JSON-строку. */
export function parseUpdateManifest(raw: unknown): UpdateManifest | null {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  if (!isRecord(value)) return null;
  try {
    return validateRecord(value);
  } catch {
    return null;
  }
}
