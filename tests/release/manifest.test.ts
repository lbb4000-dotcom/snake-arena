import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUpdateManifest } from '../../src/updater/manifest';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCRIPT = join(ROOT, 'scripts', 'generate-manifest.mjs');
const PACKAGE_JSON = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
const EXPECTED_URL = 'https://lbb4000-dotcom.github.io/snake-arena/dist.zip';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'snake-manifest-'));
  tempDirs.push(dir);
  return dir;
}

function runGenerator(args: string[], env: Record<string, string | undefined> = {}) {
  const cleanEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (key.startsWith('MANIFEST_')) continue;
    cleanEnv[key] = value;
  }
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) cleanEnv[key] = value;
  }
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT,
    env: cleanEnv,
    encoding: 'utf8',
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});

describe('generate-manifest.mjs', () => {
  it('создаёт manifest.json, совместимый с parseUpdateManifest, с точным url', () => {
    const dir = makeTempDir();
    const out = join(dir, 'nested', 'manifest.json');
    const result = runGenerator([
      '--out',
      out,
      '--date',
      '2026-12-15T12:00:00Z',
      '--changelog',
      'Snake Arena 1.0.0: первый релиз',
      '--min-native',
      '1.0.0',
    ]);
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(out)).toBe(true);
    const raw = readFileSync(out, 'utf8');
    const parsed = parseUpdateManifest(raw);
    expect(parsed).not.toBeNull();
    expect(parsed).toEqual({
      version: PACKAGE_JSON.version,
      currentVersion: PACKAGE_JSON.version,
      minNativeVersion: '1.0.0',
      date: '2026-12-15T12:00:00Z',
      changelog: 'Snake Arena 1.0.0: первый релиз',
      url: EXPECTED_URL,
      ios: PACKAGE_JSON.version,
      android: PACKAGE_JSON.version,
      assets: ['dist.zip'],
    });
    expect(parsed?.url).toBe(EXPECTED_URL);
    const json = JSON.parse(raw) as Record<string, unknown>;
    for (const field of [
      'version',
      'currentVersion',
      'minNativeVersion',
      'date',
      'changelog',
      'url',
      'ios',
      'android',
      'assets',
    ]) {
      expect(Object.prototype.hasOwnProperty.call(json, field), field).toBe(true);
    }
  });

  it('поддерживает --base, --flag=value и переменные окружения', () => {
    const dir = makeTempDir();
    const out = join(dir, 'manifest.json');
    const result = runGenerator(
      ['--out', out, '--base=https://example.org/app/', '--changelog=Env test', '--date=2026-12-15'],
      { MANIFEST_MIN_NATIVE: '1.2.3' },
    );
    expect(result.status, result.stderr).toBe(0);
    const manifest = parseUpdateManifest(readFileSync(out, 'utf8'));
    expect(manifest).not.toBeNull();
    expect(manifest?.url).toBe('https://example.org/app/dist.zip');
    expect(manifest?.minNativeVersion).toBe('1.2.3');
    expect(manifest?.date).toBe('2026-12-15');
  });

  it('читает --out/--date/--changelog/--min-native/--base из окружения', () => {
    const dir = makeTempDir();
    const out = join(dir, 'env-manifest.json');
    const result = runGenerator([], {
      MANIFEST_OUT: out,
      MANIFEST_DATE: '2026-12-16T08:30:00+07:00',
      MANIFEST_CHANGELOG: 'Из окружения',
      MANIFEST_MIN_NATIVE: '1.0.0',
      MANIFEST_BASE: 'https://lbb4000-dotcom.github.io/snake-arena/',
    });
    expect(result.status, result.stderr).toBe(0);
    const manifest = parseUpdateManifest(readFileSync(out, 'utf8'));
    expect(manifest?.changelog).toBe('Из окружения');
    expect(manifest?.date).toBe('2026-12-16T08:30:00+07:00');
    expect(manifest?.url).toBe(EXPECTED_URL);
  });

  it('версия релиза 1.1.0 согласована: package.json, APP_VERSION, Android и манифест', () => {
    const versionTs = readFileSync(join(ROOT, 'src', 'version.ts'), 'utf8');
    const gradle = readFileSync(join(ROOT, 'android', 'app', 'build.gradle'), 'utf8');
    expect(PACKAGE_JSON.version).toBe('1.1.0');
    expect(versionTs).toContain("APP_VERSION = '1.1.0'");
    expect(gradle).toContain('versionName "1.1.0"');
    expect(gradle).toMatch(/versionCode\s+3\b/);
    const dir = makeTempDir();
    const out = join(dir, 'release-manifest.json');
    const result = runGenerator(['--out', out]);
    expect(result.status, result.stderr).toBe(0);
    const manifest = parseUpdateManifest(readFileSync(out, 'utf8'));
    expect(manifest?.version).toBe('1.1.0');
    expect(manifest?.currentVersion).toBe('1.1.0');
    expect(manifest?.minNativeVersion).toBe('1.0.1');
    expect(manifest?.url).toBe(EXPECTED_URL);
    expect(manifest?.ios).toBe('1.1.0');
    expect(manifest?.android).toBe('1.1.0');
    expect(manifest?.assets).toEqual(['dist.zip']);
  });

  it('по умолчанию пишет dist/manifest.json с датой ISO 8601', () => {
    const dir = makeTempDir();
    const out = join(dir, 'default.json');
    const result = runGenerator(['--out', out]);
    expect(result.status, result.stderr).toBe(0);
    const manifest = parseUpdateManifest(readFileSync(out, 'utf8'));
    expect(manifest?.url).toBe(EXPECTED_URL);
    expect(manifest?.minNativeVersion).toBe('1.0.1');
    expect(manifest?.changelog.length).toBeGreaterThan(0);
    expect(Number.isFinite(Date.parse(manifest?.date ?? ''))).toBe(true);
    expect(manifest?.date ?? '').toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('отклоняет невалидные аргументы понятной ошибкой и exit≠0', () => {
    const dir = makeTempDir();
    const out = join(dir, 'bad.json');
    const cases: { args: string[]; needle: RegExp }[] = [
      { args: ['--date', '15.12.2026', '--out', out], needle: /date.*ISO 8601/ },
      { args: ['--min-native', '1.0', '--out', out], needle: /minNativeVersion.*SemVer/ },
      { args: ['--base', 'http://example.com/', '--out', out], needle: /https-URL/ },
      { args: ['--base', 'not-a-url', '--out', out], needle: /https-URL/ },
      { args: ['--changelog', '   ', '--out', out], needle: /changelog/ },
      { args: ['--unknown', 'x', '--out', out], needle: /неизвестный аргумент/ },
      { args: ['--out'], needle: /не указано значение/ },
      { args: ['--out', out, 'positional'], needle: /неожиданный аргумент/ },
    ];
    for (const item of cases) {
      const result = runGenerator(item.args);
      expect(result.status, item.args.join(' ')).not.toBe(0);
      expect(result.stderr).toMatch(/generate-manifest: ошибка/);
      expect(result.stderr).toMatch(item.needle);
      expect(existsSync(out)).toBe(false);
    }
  });

  it('пустой changelog из окружения и битый URL базы тоже дают ошибку', () => {
    const dir = makeTempDir();
    const out = join(dir, 'bad-env.json');
    const emptyChangelog = runGenerator(['--out', out], { MANIFEST_CHANGELOG: '  ' });
    expect(emptyChangelog.status).not.toBe(0);
    expect(emptyChangelog.stderr).toMatch(/changelog/);
    const badBase = runGenerator(['--out', out], { MANIFEST_BASE: 'ftp://example.com/' });
    expect(badBase.status).not.toBe(0);
    expect(badBase.stderr).toMatch(/https-URL/);
    expect(existsSync(out)).toBe(false);
  });
});
