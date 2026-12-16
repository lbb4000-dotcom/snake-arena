#!/usr/bin/env node
// Генератор manifest.json для OTA (этап 6В). Node ESM, без зависимостей.
// Версия берётся из package.json; поля строго совместимы с parseUpdateManifest
// из src/updater/manifest.ts. Аргументы (или env-переменные):
//   --out <path>        MANIFEST_OUT          (по умолчанию dist/manifest.json)
//   --date <iso>        MANIFEST_DATE         (ISO 8601; по умолчанию сейчас)
//   --changelog <text>  MANIFEST_CHANGELOG    (непустой текст)
//   --min-native <ver>  MANIFEST_MIN_NATIVE   (SemVer, по умолчанию 1.0.1)
//   --base <https-url>  MANIFEST_BASE         (база Pages; url = base + dist.zip)
// При ошибке печатает понятное сообщение и завершается с кодом 1.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PACKAGE_JSON = resolve(ROOT, 'package.json');
const DEFAULT_BASE = 'https://lbb4000-dotcom.github.io/snake-arena/';
// Первый рабочий APK — 1.0.1 (v1.0.0 не собрался в облаке), поэтому OTA
// по умолчанию требует нативную версию не ниже 1.0.1. В 1.1.0 новых
// нативных плагинов нет (APK 1.0.1 совместим с веб-бандлом 1.1.0), поэтому
// минимум оставлен 1.0.1. Переопределяется флагом --min-native или
// переменной MANIFEST_MIN_NATIVE.
const DEFAULT_MIN_NATIVE = '1.0.1';
const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

class ManifestError extends Error {}

function isValidSemver(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256) return false;
  if (value !== value.trim()) return false;
  const match = SEMVER_RE.exec(value);
  if (match === null) return false;
  const prerelease = match[4];
  if (prerelease !== undefined) {
    for (const part of prerelease.split('.')) {
      if (part.length === 0) return false;
      if (/^\d+$/.test(part) && part.length > 1 && part.startsWith('0')) return false;
    }
  }
  return true;
}

function isValidIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}

function normalizeBase(raw) {
  const trimmed = raw.trim();
  if (trimmed !== raw || trimmed.length === 0) {
    throw new ManifestError('--base должен быть абсолютным https-URL без пробелов');
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ManifestError(`--base: нужен абсолютный https-URL, получено «${raw}»`);
  }
  if (parsed.protocol !== 'https:' || parsed.hostname.length === 0) {
    throw new ManifestError(`--base: нужен абсолютный https-URL, получено «${raw}»`);
  }
  parsed.search = '';
  parsed.hash = '';
  let href = parsed.href;
  if (!href.endsWith('/')) href += '/';
  return href;
}

const VALUE_FLAGS = {
  '--out': 'out',
  '--date': 'date',
  '--changelog': 'changelog',
  '--min-native': 'minNative',
  '--base': 'base',
};

function parseArgs(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      result.help = true;
      continue;
    }
    if (!arg.startsWith('--')) {
      throw new ManifestError(`неожиданный аргумент «${arg}»`);
    }
    let flag = arg;
    let value;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      flag = arg.slice(0, eq);
      value = arg.slice(eq + 1);
    }
    const key = VALUE_FLAGS[flag];
    if (key === undefined) {
      throw new ManifestError(`неизвестный аргумент «${flag}»`);
    }
    if (value === undefined) {
      value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new ManifestError(`для ${flag} не указано значение`);
      }
      i++;
    }
    result[key] = value;
  }
  return result;
}

function usage() {
  return [
    'Использование: node scripts/generate-manifest.mjs [опции]',
    '  --out <path>        путь к manifest.json (env MANIFEST_OUT, по умолчанию dist/manifest.json)',
    '  --date <iso>        дата релиза ISO 8601 (env MANIFEST_DATE, по умолчанию текущее время)',
    '  --changelog <text>  текст изменений (env MANIFEST_CHANGELOG)',
    '  --min-native <ver>  минимальная нативная версия (env MANIFEST_MIN_NATIVE, по умолчанию 1.0.1)',
    '  --base <https-url>  база GitHub Pages (env MANIFEST_BASE)',
  ].join('\n');
}

function readVersion() {
  let raw;
  try {
    raw = readFileSync(PACKAGE_JSON, 'utf8');
  } catch {
    throw new ManifestError(`не удалось прочитать ${PACKAGE_JSON}`);
  }
  let pkg;
  try {
    pkg = JSON.parse(raw);
  } catch {
    throw new ManifestError(`package.json содержит битый JSON`);
  }
  if (typeof pkg !== 'object' || pkg === null || Array.isArray(pkg)) {
    throw new ManifestError('package.json должен быть объектом');
  }
  const version = pkg.version;
  if (!isValidSemver(version)) {
    throw new ManifestError(`package.json: version «${String(version)}» не является SemVer`);
  }
  return version;
}

function buildManifest(options) {
  const version = readVersion();
  const minNativeVersion = options.minNative ?? process.env.MANIFEST_MIN_NATIVE ?? DEFAULT_MIN_NATIVE;
  if (!isValidSemver(minNativeVersion)) {
    throw new ManifestError(`minNativeVersion «${minNativeVersion}» не является SemVer`);
  }
  const date = options.date ?? process.env.MANIFEST_DATE ?? new Date().toISOString();
  if (!isValidIsoDate(date)) {
    throw new ManifestError(`date «${date}» не является датой ISO 8601`);
  }
  const changelog = options.changelog ?? process.env.MANIFEST_CHANGELOG ?? `Snake Arena ${version}`;
  if (typeof changelog !== 'string' || changelog.trim().length === 0) {
    throw new ManifestError('changelog не должен быть пустым');
  }
  const baseInput = options.base ?? process.env.MANIFEST_BASE ?? DEFAULT_BASE;
  const base = normalizeBase(baseInput);
  return {
    version,
    currentVersion: version,
    minNativeVersion,
    date,
    changelog,
    url: `${base}dist.zip`,
    ios: version,
    android: version,
    assets: ['dist.zip'],
  };
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`generate-manifest: ошибка — ${error instanceof Error ? error.message : String(error)}`);
    console.error(usage());
    process.exit(1);
  }
  if (options.help === true) {
    console.log(usage());
    return;
  }
  try {
    const manifest = buildManifest(options);
    const outArg = options.out ?? process.env.MANIFEST_OUT ?? 'dist/manifest.json';
    if (typeof outArg !== 'string' || outArg.trim().length === 0) {
      throw new ManifestError('--out не должен быть пустым');
    }
    const outPath = resolve(process.cwd(), outArg);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    console.log(`generate-manifest: записан ${outPath}`);
    console.log(`  version=${manifest.version} minNativeVersion=${manifest.minNativeVersion} url=${manifest.url}`);
  } catch (error) {
    console.error(`generate-manifest: ошибка — ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

main();
