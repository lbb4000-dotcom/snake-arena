/**
 * Строгий разбор и сравнение SemVer 2.0.0 (этап 6Б):
 * `major.minor.patch` + опциональный prerelease (`-alpha.1`) и build (`+sha`).
 * Некорректные строки не бросают исключение: parse возвращает null,
 * compareSemver — null, isNewer — false (безопасный результат).
 */

export interface Semver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease: readonly string[];
  readonly build: readonly string[];
  readonly raw: string;
}

const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

function validPrerelease(parts: readonly string[]): boolean {
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part === undefined || part.length === 0) return false;
    if (/^\d+$/.test(part) && part.length > 1 && part.startsWith('0')) return false;
  }
  return true;
}

function parseNumber(value: string): number | null {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return null;
  return parsed;
}

/** Разбирает строку SemVer; при ошибке возвращает null. */
export function parseSemver(input: string): Semver | null {
  if (typeof input !== 'string') return null;
  if (input.length === 0 || input.length > 256 || input !== input.trim()) return null;
  const trimmed = input;
  const match = SEMVER_RE.exec(trimmed);
  if (match === null) return null;
  const major = parseNumber(match[1] ?? '');
  const minor = parseNumber(match[2] ?? '');
  const patch = parseNumber(match[3] ?? '');
  if (major === null || minor === null || patch === null) return null;
  const prerelease = match[4] === undefined ? [] : match[4].split('.');
  if (!validPrerelease(prerelease)) return null;
  const build = match[5] === undefined ? [] : match[5].split('.');
  for (let i = 0; i < build.length; i++) {
    const part = build[i];
    if (part === undefined || part.length === 0) return null;
  }
  return { major, minor, patch, prerelease, build, raw: trimmed };
}

/** true, если строка — корректный SemVer 2.0.0. */
export function isValidSemver(input: string): boolean {
  return parseSemver(input) !== null;
}

function compareIdentifiers(a: string, b: string): number {
  const aNumeric = /^\d+$/.test(a);
  const bNumeric = /^\d+$/.test(b);
  if (aNumeric && bNumeric) {
    const aNum = Number(a);
    const bNum = Number(b);
    if (aNum === bNum) return 0;
    return aNum < bNum ? -1 : 1;
  }
  if (aNumeric) return -1;
  if (bNumeric) return 1;
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function compareParsed(a: Semver, b: Semver): number {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  const aPre = a.prerelease;
  const bPre = b.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;
  const length = Math.min(aPre.length, bPre.length);
  for (let i = 0; i < length; i++) {
    const result = compareIdentifiers(aPre[i] as string, bPre[i] as string);
    if (result !== 0) return result;
  }
  if (aPre.length === bPre.length) return 0;
  return aPre.length < bPre.length ? -1 : 1;
}

function toParsed(value: string | Semver): Semver | null {
  return typeof value === 'string' ? parseSemver(value) : value;
}

/** Сравнивает два SemVer: -1 (a < b), 0 (равны), 1 (a > b); null при ошибке. */
export function compareSemver(a: string | Semver, b: string | Semver): number | null {
  const parsedA = toParsed(a);
  const parsedB = toParsed(b);
  if (parsedA === null || parsedB === null) return null;
  return compareParsed(parsedA, parsedB);
}

/** true, если candidate строго новее current; некорректные версии → false. */
export function isNewer(candidate: string | Semver, current: string | Semver): boolean {
  const result = compareSemver(candidate, current);
  return result !== null && result > 0;
}
