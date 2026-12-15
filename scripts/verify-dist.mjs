#!/usr/bin/env node
// verify:dist — проверка артефактов production-сборки после `npm run build`.
// Без зависимостей: только node:fs / node:path. Exit 0 при успехе, 1 при провале.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DIST = join(ROOT, 'dist');
const MAX_FILE_BYTES = 1.5 * 1024 * 1024;
const MAX_EMBLEM_BYTES = 120 * 1024;

function collect(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) collect(path, out);
    else out.push({ path, size: statSync(path).size });
  }
  return out;
}

const human = (bytes) =>
  bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} КБ` : `${bytes} Б`;

const failures = [];
const passed = [];

function fail(message) {
  failures.push(message);
}

function pass(message) {
  passed.push(message);
}

function check(condition, okMessage, failMessage) {
  if (condition) pass(okMessage);
  else fail(failMessage);
}

function main() {
  if (!existsSync(DIST)) {
    console.error('ПРОВАЛ: dist/ не существует. Сначала выполните `npm run build`.');
    process.exit(1);
  }

  const files = collect(DIST);
  check(
    files.length > 0,
    `dist/ не пуст (${files.length} файлов)`,
    'dist/ пуст',
  );

  const indexPath = join(DIST, 'index.html');
  check(
    existsSync(indexPath),
    'присутствует dist/index.html',
    'отсутствует dist/index.html',
  );

  const jsCount = files.filter((f) => f.path.endsWith('.js')).length;
  check(jsCount >= 1, `присутствует JS-бандл (${jsCount} файлов)`, 'не найден ни один JS-файл');

  const cssCount = files.filter((f) => f.path.endsWith('.css')).length;
  check(cssCount >= 1, `присутствует CSS-бандл (${cssCount} файлов)`, 'не найден ни один CSS-файл');

  const webps = files.filter((f) => f.path.endsWith('.webp'));
  check(webps.length >= 1, `присутствует WebP-эмблема (${webps.length} файлов)`, 'не найдена ни одна WebP-эмблема');
  for (const webp of webps) {
    const okLimit = webp.size < MAX_EMBLEM_BYTES;
    check(
      okLimit,
      `эмблема ${relative(ROOT, webp.path)} — ${human(webp.size)} (< 120 КБ)`,
      `эмблема ${relative(ROOT, webp.path)} слишком тяжёлая: ${human(webp.size)} — лимит 120 КБ`,
    );
  }

  check(
    files.some((f) => f.path.toLowerCase().endsWith('favicon.png')),
    'присутствует favicon.png',
    'отсутствует favicon.png',
  );
  check(
    files.some((f) => f.path.toLowerCase().endsWith('icon-192.png')),
    'присутствует icon-192.png',
    'отсутствует icon-192.png',
  );

  // Полнота артефактов, которую `npm run test:run` без dist/ не проверяет.
  const leaked = files.filter((f) => f.path.toLowerCase().includes('emblem-source'));
  check(leaked.length === 0, 'исходник emblem-source не попал в dist', `в dist попал исходник emblem-source: ${leaked.map((f) => relative(ROOT, f.path)).join(', ')}`);

  // Этап 6А: art-source/ и release/ ни в каком виде не должны попадать в dist/.
  const leakedFolders = files.filter((f) => {
    const parts = relative(ROOT, f.path).split('/');
    return parts.includes('art-source') || parts.includes('release');
  });
  check(
    leakedFolders.length === 0,
    'в dist нет каталогов art-source и release',
    `в dist попали art-source/release: ${leakedFolders.map((f) => relative(ROOT, f.path)).join(', ')}`,
  );

  // Этап 6А/6В: после `npx cap sync android` веб-ассеты копируются в
  // android/app/src/main/assets/public. Если каталог существует, в нём не
  // должно быть emblem-source/art-source/release (утечка исходников в APK).
  const ANDROID_PUBLIC = join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'public');
  if (existsSync(ANDROID_PUBLIC)) {
    const androidFiles = collect(ANDROID_PUBLIC);
    const leakedAndroid = androidFiles.filter((f) => {
      const rel = relative(ANDROID_PUBLIC, f.path);
      if (rel.toLowerCase().includes('emblem-source')) return true;
      const parts = rel.split('/');
      return parts.includes('art-source') || parts.includes('release');
    });
    check(
      leakedAndroid.length === 0,
      `android assets/public проверен (${androidFiles.length} файлов): нет emblem-source/art-source/release`,
      `в android assets/public попали исходники: ${leakedAndroid.map((f) => relative(ROOT, f.path)).join(', ')}`,
    );
  } else {
    pass('android/app/src/main/assets/public отсутствует — проверка android-ассетов пропущена');
  }

  const oversized = files.filter((f) => f.size > MAX_FILE_BYTES);
  check(
    oversized.length === 0,
    'нет файлов больше 1.5 МБ',
    `файлы больше 1.5 МБ: ${oversized.map((f) => `${relative(ROOT, f.path)} (${human(f.size)})`).join(', ')}`,
  );

  for (const message of passed) console.log(`[OK]   ${message}`);
  if (failures.length === 0) {
    console.log('verify:dist: успех — все артефакты сборки корректны.');
    process.exit(0);
  }
  for (const message of failures) console.error(`[FAIL] ${message}`);
  console.error(`verify:dist: провал — ${failures.length} проверок не прошло.`);
  process.exit(1);
}

main();