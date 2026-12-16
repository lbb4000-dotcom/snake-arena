#!/usr/bin/env node
// verify:workflow — статическая проверка .github/workflows/release.yml (этап 6В).
// YAML парсится библиотекой `yaml`; проверяются триггеры, permissions, jobs,
// шаги сборки/zip/Pages/APK/Release, отсутствие захардкоженных секретов и то,
// что workflow не игнорируется .gitignore. Exit 0 при успехе, 1 при провале.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DEFAULT_WORKFLOW = resolve(ROOT, '.github/workflows/release.yml');
const GITIGNORE = resolve(ROOT, '.gitignore');
const EXPECTED_URL = 'https://lbb4000-dotcom.github.io/snake-arena/dist.zip';
const APK_PATH = 'android/app/build/outputs/apk/debug/app-debug.apk';

const passed = [];
const failures = [];

function pass(message) {
  passed.push(message);
}

function fail(message) {
  failures.push(message);
}

function check(condition, okMessage, failMessage) {
  if (condition) pass(okMessage);
  else fail(failMessage);
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function field(value, key) {
  return isRecord(value) ? value[key] : undefined;
}

function stepsOf(job) {
  const steps = field(job, 'steps');
  return Array.isArray(steps) ? steps.filter(isRecord) : [];
}

function usesOf(step) {
  const uses = field(step, 'uses');
  return typeof uses === 'string' ? uses : '';
}

function runOf(step) {
  const run = field(step, 'run');
  return typeof run === 'string' ? run : '';
}

function jobRuns(job) {
  return stepsOf(job)
    .map(runOf)
    .filter((text) => text.length > 0)
    .join('\n');
}

function hasUse(job, pattern) {
  return stepsOf(job).some((step) => {
    const uses = usesOf(step);
    return typeof pattern === 'string' ? uses === pattern || uses.startsWith(`${pattern}@`) : pattern.test(uses);
  });
}

function findUse(job, pattern) {
  return stepsOf(job).find((step) => {
    const uses = usesOf(step);
    return typeof pattern === 'string' ? uses === pattern || uses.startsWith(`${pattern}@`) : pattern.test(uses);
  });
}

function findRunStep(job, regex) {
  return stepsOf(job).find((step) => regex.test(runOf(step)));
}

function runIndex(job, regex) {
  return stepsOf(job).findIndex((step) => regex.test(runOf(step)));
}

function normalizeVersion(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

function workflowArgPath(argv) {
  const index = argv.indexOf('--file');
  if (index !== -1) {
    const value = argv[index + 1];
    if (value === undefined) {
      console.error('verify:workflow: ошибка — для --file не указан путь');
      process.exit(1);
    }
    return resolve(process.cwd(), value);
  }
  return DEFAULT_WORKFLOW;
}

function checkGitignore() {
  if (!existsSync(GITIGNORE)) {
    pass('.gitignore отсутствует — workflow не игнорируется');
    return;
  }
  const lines = readFileSync(GITIGNORE, 'utf8').split(/\r?\n/);
  const normalized = lines
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
  const dangerous = new Set([
    '.github',
    '.github/*',
    '.github/**',
    '.github/workflows',
    '.github/workflows/*',
    '.github/workflows/**',
    '.github/workflows/release.yml',
    '*.yml',
    '*.yaml',
    '**/*.yml',
    '**/*.yaml',
    '*',
    '**',
    '**/*',
  ]);
  const hit = normalized.find((line) => {
    const cleaned = line.replace(/^!/, '').replace(/^\//, '').replace(/\/$/, '');
    return dangerous.has(cleaned) || dangerous.has(line);
  });
  check(
    hit === undefined,
    `.gitignore не игнорирует .github/workflows/release.yml (${normalized.length} правил проверено)`,
    `.gitignore игнорирует workflow: правило «${hit ?? ''}»`,
  );
}

function checkSecrets(text) {
  const secretRefs = [...text.matchAll(/secrets\.([A-Za-z0-9_]+)/g)].map((match) => match[1]);
  const foreign = secretRefs.filter((name) => name !== 'GITHUB_TOKEN');
  check(
    foreign.length === 0,
    'используются только ${{ secrets.GITHUB_TOKEN }} / github.token',
    `найдены посторонние ссылки на secrets: ${[...new Set(foreign)].join(', ')}`,
  );
  check(
    /\$\{\{\s*secrets\.GITHUB_TOKEN\s*\}\}|\$\{\{\s*github\.token\s*\}\}/.test(text),
    'GITHUB_TOKEN передан из штатного контекста (secrets.GITHUB_TOKEN)',
    'не найден ${{ secrets.GITHUB_TOKEN }} / github.token',
  );
  const hardcoded = [
    [/ghp_[A-Za-z0-9]{8,}/, 'ghp_-токен'],
    [/github_pat_[A-Za-z0-9_]{8,}/, 'github_pat_'],
    [/gho_[A-Za-z0-9]{8,}/, 'gho_-токен'],
    [/ghs_[A-Za-z0-9]{8,}/, 'ghs_-токен'],
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'приватный ключ'],
    [/(password|passwd|api[_-]?key)\s*[:=]\s*['"]?[^\s$'"}]+/i, 'захардкоженный пароль/ключ'],
  ];
  for (const [regex, label] of hardcoded) {
    const match = text.match(regex);
    check(match === null, `секреты (${label}) не захардкожены`, `найден похожий на секрет фрагмент (${label}): ${match?.[0] ?? ''}`);
  }
}

function main() {
  const workflowPath = workflowArgPath(process.argv.slice(2));
  if (!existsSync(workflowPath)) {
    console.error(`verify:workflow: ПРОВАЛ — файл не найден: ${workflowPath}`);
    process.exit(1);
  }
  const text = readFileSync(workflowPath, 'utf8');
  let doc;
  try {
    doc = parse(text);
  } catch (error) {
    console.error(`verify:workflow: ПРОВАЛ — YAML не парсится: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  check(isRecord(doc), 'YAML парсится и является объектом', 'корень YAML — не объект');

  // Триггеры
  const on = field(doc, 'on') ?? field(doc, 'true');
  const push = field(on, 'push');
  const tags = field(push, 'tags');
  check(
    Array.isArray(tags) && tags.includes('v*'),
    "триггер push по тегам ['v*']",
    "нет триггера push.tags с 'v*'",
  );
  check(
    isRecord(on) && Object.prototype.hasOwnProperty.call(on, 'workflow_dispatch'),
    'триггер workflow_dispatch присутствует',
    'нет триггера workflow_dispatch',
  );

  // Права и concurrency
  const permissions = field(doc, 'permissions');
  for (const name of ['contents', 'pages', 'id-token']) {
    check(
      field(permissions, name) === 'write',
      `permissions.${name}: write`,
      `permissions.${name} должен быть write`,
    );
  }
  const concurrency = field(doc, 'concurrency');
  const concurrencyGroup = field(concurrency, 'group');
  check(
    typeof concurrencyGroup === 'string' && concurrencyGroup.includes('pages'),
    `concurrency.group для pages («${String(concurrencyGroup)}»)`,
    'нет concurrency.group для pages',
  );
  check(
    typeof concurrency === 'object' &&
      concurrency !== null &&
      Object.prototype.hasOwnProperty.call(concurrency, 'cancel-in-progress'),
    'concurrency.cancel-in-progress задан явно',
    'нет concurrency.cancel-in-progress',
  );

  // Jobs
  const jobs = field(doc, 'jobs');
  const web = field(jobs, 'web');
  const deploy = field(jobs, 'deploy');
  const android = field(jobs, 'android');
  check(isRecord(jobs), 'секция jobs присутствует', 'нет секции jobs');
  check(isRecord(web), 'job web присутствует', 'нет job web');
  check(isRecord(deploy), 'job deploy присутствует', 'нет job deploy');
  check(isRecord(android), 'job android присутствует', 'нет job android');

  if (isRecord(web)) {
    check(field(web, 'runs-on') === 'ubuntu-latest', 'web: runs-on ubuntu-latest', 'web: runs-on должен быть ubuntu-latest');
    const webSteps = stepsOf(web);
    check(hasUse(web, 'actions/checkout'), 'web: actions/checkout', 'web: нет actions/checkout');
    const setupNode = findUse(web, 'actions/setup-node');
    check(setupNode !== undefined, 'web: actions/setup-node', 'web: нет actions/setup-node');
    if (setupNode !== undefined) {
      const withBlock = field(setupNode, 'with');
      check(
        normalizeVersion(field(withBlock, 'node-version')) === '22',
        'web: setup-node node-version 22',
        'web: setup-node должен использовать node-version 22',
      );
      check(field(withBlock, 'cache') === 'npm', 'web: setup-node cache npm', 'web: setup-node без cache: npm');
    }
    const runs = jobRuns(web);
    const required = [
      [/\bnpm ci\b/, 'npm ci'],
      [/\bnpm run typecheck\b/, 'npm run typecheck'],
      [/\bnpm run test:run\b/, 'npm run test:run'],
      [/\bnpm run build\b/, 'npm run build'],
      [/\bnpm run verify:dist\b/, 'npm run verify:dist'],
      [/node scripts\/generate-manifest\.mjs --out dist\/manifest\.json/, 'node scripts/generate-manifest.mjs --out dist/manifest.json'],
      [/cd dist && zip -r \.\.\/dist\.zip \./, 'cd dist && zip -r ../dist.zip .'],
      [/unzip -l (?:\.\.\/)?dist\.zip index\.html/, 'unzip -l dist.zip index.html'],
      [/cp dist\.zip dist\/dist\.zip/, 'cp dist.zip dist/dist.zip (dist.zip на Pages)'],
      [/\bnpm run e2e\b/, 'npm run e2e'],
    ];
    for (const [regex, label] of required) {
      const step = findRunStep(web, regex);
      check(step !== undefined, `web: шаг «${label}»`, `web: отсутствует шаг «${label}»`);
    }
    // Порядок: typecheck → build → test:run → verify:dist → manifest → zip →
    // unzip → copy → e2e → upload. test:run идёт после build, чтобы dist-тесты
    // выполнялись, а не пропускались.
    const order = [
      [/npm run typecheck\b/],
      [/npm run build\b/],
      [/npm run test:run\b/],
      [/npm run verify:dist\b/],
      [/node scripts\/generate-manifest\.mjs --out dist\/manifest\.json/],
      [/cd dist && zip -r \.\.\/dist\.zip \./],
      [/unzip -l (?:\.\.\/)?dist\.zip index\.html/],
      [/cp dist\.zip dist\/dist\.zip/],
      [/npm run e2e\b/],
    ];
    const indices = order.map(([regex]) => runIndex(web, regex));
    const ordered = indices.every((value, i) => value !== -1 && (i === 0 || value > indices[i - 1]));
    check(
      ordered,
      'web: порядок typecheck → build → test:run → verify:dist → manifest → zip → unzip → copy → e2e',
      `web: нарушен порядок шагов (${indices.join(', ')})`,
    );
    const buildIndex = runIndex(web, /npm run build\b/);
    const testIndex = runIndex(web, /npm run test:run\b/);
    check(
      buildIndex !== -1 && testIndex > buildIndex,
      'web: test:run выполняется после build (dist-тесты не пропускаются)',
      `web: test:run должен идти после build (build=${buildIndex}, test:run=${testIndex})`,
    );
    const uploadPages = findUse(web, 'actions/upload-pages-artifact');
    check(uploadPages !== undefined, 'web: actions/upload-pages-artifact@v3', 'web: нет actions/upload-pages-artifact');
    if (uploadPages !== undefined) {
      check(/@v3$/.test(usesOf(uploadPages)), 'web: upload-pages-artifact@v3', 'web: upload-pages-artifact должен быть @v3');
      const withBlock = field(uploadPages, 'with');
      check(field(withBlock, 'path') === 'dist', 'web: upload-pages-artifact path dist', 'web: upload-pages-artifact path должен быть dist');
      const uploadIdx = stepsOf(web).indexOf(uploadPages);
      const e2eIdx = runIndex(web, /npm run e2e\b/);
      check(uploadIdx > e2eIdx, 'web: Pages-артефакт загружается после E2E', 'web: upload-pages-artifact должен идти после e2e');
    }
    check(webSteps.length > 0, `web: шагов ${webSteps.length}`, 'web: нет шагов');
  }

  if (isRecord(deploy)) {
    const needs = field(deploy, 'needs');
    const needsWeb = needs === 'web' || (Array.isArray(needs) && needs.includes('web'));
    check(needsWeb, 'deploy: needs web', 'deploy: нет needs: web');
    const env = field(deploy, 'environment');
    const envName = typeof env === 'string' ? env : field(env, 'name');
    check(envName === 'github-pages', 'deploy: environment github-pages', 'deploy: environment должен быть github-pages');
    const deployStep = findUse(deploy, 'actions/deploy-pages');
    check(deployStep !== undefined, 'deploy: actions/deploy-pages@v4', 'deploy: нет actions/deploy-pages');
    if (deployStep !== undefined) {
      check(/@v4$/.test(usesOf(deployStep)), 'deploy: deploy-pages@v4', 'deploy: deploy-pages должен быть @v4');
    }
  }

  if (isRecord(android)) {
    check(field(android, 'runs-on') === 'ubuntu-latest', 'android: runs-on ubuntu-latest', 'android: runs-on должен быть ubuntu-latest');
    check(hasUse(android, 'actions/checkout'), 'android: actions/checkout', 'android: нет actions/checkout');
    const setupNode = findUse(android, 'actions/setup-node');
    check(setupNode !== undefined, 'android: actions/setup-node', 'android: нет actions/setup-node');
    if (setupNode !== undefined) {
      const withBlock = field(setupNode, 'with');
      check(normalizeVersion(field(withBlock, 'node-version')) === '22', 'android: setup-node node-version 22', 'android: setup-node должен быть node 22');
      check(field(withBlock, 'cache') === 'npm', 'android: setup-node cache npm', 'android: setup-node без cache: npm');
    }
    const setupJava = findUse(android, 'actions/setup-java');
    check(setupJava !== undefined, 'android: actions/setup-java@v4', 'android: нет actions/setup-java');
    if (setupJava !== undefined) {
      check(/@v4$/.test(usesOf(setupJava)), 'android: setup-java@v4', 'android: setup-java должен быть @v4');
      const withBlock = field(setupJava, 'with');
      check(field(withBlock, 'distribution') === 'temurin', 'android: setup-java distribution temurin', 'android: setup-java distribution должен быть temurin');
      check(normalizeVersion(field(withBlock, 'java-version')) === '21', 'android: setup-java java-version 21', 'android: setup-java java-version должен быть 21');
    }
    const sdkStep = findRunStep(android, /ANDROID_HOME/);
    check(
      sdkStep !== undefined,
      'android: шаг проверки предустановленного Android SDK (ANDROID_HOME)',
      'android: нет шага проверки предустановленного Android SDK (ANDROID_HOME)',
    );
    if (sdkStep !== undefined) {
      const sdkRun = runOf(sdkStep);
      check(
        sdkRun.includes('test -d "$SDK"') &&
          (sdkRun.includes('/usr/local/lib/android/sdk') || sdkRun.includes('ANDROID_SDK_ROOT')),
        'android: SDK-шаг проверяет каталог предустановленного SDK',
        'android: SDK-шаг не проверяет каталог предустановленного SDK',
      );
      check(
        /echo\s+"ANDROID_HOME=\$SDK"\s+>>\s+"\$GITHUB_ENV"/.test(sdkRun) &&
          /echo\s+"ANDROID_SDK_ROOT=\$SDK"\s+>>\s+"\$GITHUB_ENV"/.test(sdkRun),
        'android: SDK-шаг экспортирует ANDROID_HOME и ANDROID_SDK_ROOT через GITHUB_ENV',
        'android: SDK-шаг не экспортирует ANDROID_HOME/ANDROID_SDK_ROOT в GITHUB_ENV',
      );
      const sdkIdx = stepsOf(android).indexOf(sdkStep);
      const gradleIdx = runIndex(android, /\.\/gradlew assembleDebug --no-daemon/);
      check(
        gradleIdx === -1 || sdkIdx < gradleIdx,
        'android: проверка Android SDK выполняется до сборки APK',
        `android: проверка Android SDK должна идти до gradlew (sdk=${sdkIdx}, gradle=${gradleIdx})`,
      );
    }
    check(
      !/android-actions\/setup-android/.test(text),
      'android: android-actions/setup-android не используется',
      'android: запрещённый android-actions/setup-android присутствует в workflow',
    );
    check(
      !/\bsdkmanager\s+tools\b/.test(text),
      'android: sdkmanager tools не вызывается',
      'android: запрещённый вызов sdkmanager tools присутствует в workflow',
    );
    const runs = jobRuns(android);
    const required = [
      [/\bnpm ci\b/, 'npm ci'],
      [/\bnpm run build\b/, 'npm run build'],
      [/\bnpx cap sync android\b/, 'npx cap sync android'],
      [/\.\/gradlew assembleDebug --no-daemon/, './gradlew assembleDebug --no-daemon'],
    ];
    for (const [regex, label] of required) {
      check(findRunStep(android, regex) !== undefined, `android: шаг «${label}»`, `android: отсутствует шаг «${label}»`);
    }
    const uploadArtifact = findUse(android, 'actions/upload-artifact');
    check(uploadArtifact !== undefined, 'android: actions/upload-artifact@v4', 'android: нет actions/upload-artifact');
    if (uploadArtifact !== undefined) {
      check(/@v4$/.test(usesOf(uploadArtifact)), 'android: upload-artifact@v4', 'android: upload-artifact должен быть @v4');
      const condition = field(uploadArtifact, 'if');
      check(
        typeof condition === 'string' && condition.replace(/\s+/g, '') === 'always()',
        'android: upload-artifact с if: always()',
        'android: upload-artifact должен иметь if: always()',
      );
      const withBlock = field(uploadArtifact, 'with');
      check(field(withBlock, 'name') === 'snake-arena-debug-apk', 'android: artifact name snake-arena-debug-apk', 'android: artifact name должен быть snake-arena-debug-apk');
      check(field(withBlock, 'path') === APK_PATH, `android: artifact path ${APK_PATH}`, `android: artifact path должен быть ${APK_PATH}`);
    }
    const releaseStep = stepsOf(android).find((step) => {
      const uses = usesOf(step);
      return (
        uses === 'softprops/action-gh-release@v2' ||
        /^softprops\/action-gh-release@v2\b/.test(uses) ||
        /\bgh release create\b/.test(runOf(step))
      );
    });
    check(releaseStep !== undefined, 'android: создание GitHub Release на тег v*', 'android: нет шага GitHub Release (softprops/action-gh-release@v2 или gh release)');
    if (releaseStep !== undefined) {
      const condition = field(releaseStep, 'if');
      check(
        typeof condition === 'string' && condition.includes('refs/tags/v'),
        'android: Release только для тега v*',
        'android: условие Release должно проверять refs/tags/v',
      );
      const uses = usesOf(releaseStep);
      if (uses.includes('softprops/action-gh-release')) {
        const withBlock = field(releaseStep, 'with');
        const files = field(withBlock, 'files');
        check(
          typeof files === 'string' && files.includes(APK_PATH),
          'android: Release прикрепляет app-debug.apk',
          'android: Release не прикрепляет app-debug.apk',
        );
        const hasChangelog =
          (typeof field(withBlock, 'body') === 'string' && field(withBlock, 'body').trim().length > 0) ||
          field(withBlock, 'generate_release_notes') === true ||
          (typeof field(withBlock, 'body_path') === 'string' && field(withBlock, 'body_path').trim().length > 0);
        check(hasChangelog, 'android: Release с changelog/описанием', 'android: Release без changelog/тела');
        const token = field(withBlock, 'token');
        if (token !== undefined) {
          check(
            typeof token === 'string' && /\$\{\{\s*(secrets\.GITHUB_TOKEN|github\.token)\s*\}\}/.test(token),
            'android: Release token из secrets.GITHUB_TOKEN/github.token',
            'android: Release token должен быть ${{ secrets.GITHUB_TOKEN }} или ${{ github.token }}',
          );
        }
      } else {
        const run = runOf(releaseStep);
        check(run.includes(APK_PATH), 'android: gh release прикрепляет app-debug.apk', 'android: gh release без app-debug.apk');
      }
    }
  }

  checkSecrets(text);
  checkGitignore();

  // Совместимость манифеста: сгенерированный url должен совпадать с OTA-конфигом.
  const configText = readFileSync(resolve(ROOT, 'src/updater/config.ts'), 'utf8');
  check(
    configText.includes("'https://lbb4000-dotcom.github.io/snake-arena/'") &&
      configText.includes('DIST_ZIP_URL'),
    'src/updater/config.ts: база GitHub Pages совпадает с manifest url',
    'src/updater/config.ts не содержит ожидаемую базу GitHub Pages',
  );
  check(
    text.includes('lbb4000-dotcom.github.io/snake-arena') || !text.includes('--base'),
    `manifest url по умолчанию: ${EXPECTED_URL}`,
    'workflow переопределяет --base не на ожидаемый URL',
  );

  for (const message of passed) console.log(`[OK]   ${message}`);
  if (failures.length === 0) {
    console.log(`verify:workflow: успех — ${passed.length} проверок workflow release.yml.`);
    process.exit(0);
  }
  for (const message of failures) console.error(`[FAIL] ${message}`);
  console.error(`verify:workflow: провал — ${failures.length} проверок не прошло.`);
  process.exit(1);
}

main();
