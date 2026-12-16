import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const WORKFLOW_PATH = join(ROOT, '.github', 'workflows', 'release.yml');
const SCRIPT = join(ROOT, 'scripts', 'verify-workflow.mjs');
const WORKFLOW_TEXT = readFileSync(WORKFLOW_PATH, 'utf8');
const APK_PATH = 'android/app/build/outputs/apk/debug/app-debug.apk';

type Rec = Record<string, unknown>;

function rec(value: unknown): Rec {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`ожидался объект, получено ${JSON.stringify(value)}`);
  }
  return value as Rec;
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error(`ожидался массив, получено ${JSON.stringify(value)}`);
  return value;
}

function steps(job: Rec): Rec[] {
  return list(job.steps).map(rec);
}

function uses(step: Rec): string {
  return typeof step.uses === 'string' ? step.uses : '';
}

function runText(job: Rec): string {
  return steps(job)
    .map((step) => (typeof step.run === 'string' ? step.run : ''))
    .join('\n');
}

function findStepByUses(job: Rec, prefix: string): Rec | undefined {
  return steps(job).find((step) => uses(step).startsWith(prefix));
}

const doc = rec(parse(WORKFLOW_TEXT) as unknown);
const jobs = rec(doc.jobs);
const web = rec(jobs.web);
const deploy = rec(jobs.deploy);
const android = rec(jobs.android);

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'snake-workflow-'));
  tempDirs.push(dir);
  return dir;
}

function runVerify(extraArgs: string[] = []) {
  return spawnSync(process.execPath, [SCRIPT, ...extraArgs], {
    cwd: ROOT,
    encoding: 'utf8',
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});

describe('.github/workflows/release.yml: структура', () => {
  it('триггеры push v* и workflow_dispatch, permissions и concurrency для pages', () => {
    const on = rec(doc.on);
    const push = rec(on.push);
    expect(list(push.tags)).toContain('v*');
    expect(Object.prototype.hasOwnProperty.call(on, 'workflow_dispatch')).toBe(true);
    const permissions = rec(doc.permissions);
    expect(permissions).toMatchObject({ contents: 'write', pages: 'write', 'id-token': 'write' });
    const concurrency = rec(doc.concurrency);
    expect(String(concurrency.group)).toContain('pages');
    expect(Object.prototype.hasOwnProperty.call(concurrency, 'cancel-in-progress')).toBe(true);
  });

  it('job web: сборка, тесты, манифест, zip-в-корне, E2E и Pages-артефакт', () => {
    expect(web['runs-on']).toBe('ubuntu-latest');
    expect(findStepByUses(web, 'actions/checkout@')).toBeDefined();
    const setupNode = rec(findStepByUses(web, 'actions/setup-node@'));
    expect(uses(setupNode)).toMatch(/@v4$/);
    expect(rec(setupNode.with)).toMatchObject({ 'node-version': '22', cache: 'npm' });
    const runs = runText(web);
    for (const command of [
      'npm ci',
      'npm run typecheck',
      'npm run test:run',
      'npm run build',
      'npm run verify:dist',
      'node scripts/generate-manifest.mjs --out dist/manifest.json',
      'cd dist && zip -r ../dist.zip .',
      'unzip -l dist.zip index.html',
      'cp dist.zip dist/dist.zip',
      'npm run e2e',
    ]) {
      expect(runs, command).toContain(command);
    }
    const uploadPages = rec(findStepByUses(web, 'actions/upload-pages-artifact@'));
    expect(uses(uploadPages)).toBe('actions/upload-pages-artifact@v3');
    expect(rec(uploadPages.with).path).toBe('dist');
    const allSteps = steps(web);
    const uploadIndex = allSteps.indexOf(uploadPages);
    const e2eIndex = allSteps.findIndex((step) => typeof step.run === 'string' && step.run.includes('npm run e2e'));
    expect(uploadIndex).toBeGreaterThan(e2eIndex);

    // NIT: typecheck → build → test:run → verify:dist, чтобы dist-тесты не
    // пропускались на чистом runner.
    const runsInOrder = steps(web).map((step) => (typeof step.run === 'string' ? step.run : ''));
    const indexOf = (needle: string): number =>
      runsInOrder.findIndex((run) => run.includes(needle));
    const typecheckIndex = indexOf('npm run typecheck');
    const buildIndex = indexOf('npm run build');
    const testRunIndex = indexOf('npm run test:run');
    const verifyDistIndex = indexOf('npm run verify:dist');
    expect(typecheckIndex).toBeGreaterThanOrEqual(0);
    expect(buildIndex).toBeGreaterThan(typecheckIndex);
    expect(testRunIndex).toBeGreaterThan(buildIndex);
    expect(verifyDistIndex).toBeGreaterThan(testRunIndex);
  });

  it('job deploy: needs web, environment github-pages, deploy-pages@v4', () => {
    expect(deploy.needs).toBe('web');
    expect(rec(deploy.environment)).toMatchObject({ name: 'github-pages' });
    const deployStep = rec(findStepByUses(deploy, 'actions/deploy-pages@'));
    expect(uses(deployStep)).toBe('actions/deploy-pages@v4');
  });

  it('job android: JDK 21 Temurin, предустановленный Android SDK, APK всегда и Release на тег v*', () => {
    expect(android['runs-on']).toBe('ubuntu-latest');
    const setupNode = rec(findStepByUses(android, 'actions/setup-node@'));
    expect(rec(setupNode.with)).toMatchObject({ 'node-version': '22', cache: 'npm' });
    const setupJava = rec(findStepByUses(android, 'actions/setup-java@'));
    expect(uses(setupJava)).toBe('actions/setup-java@v4');
    expect(rec(setupJava.with)).toMatchObject({ distribution: 'temurin', 'java-version': '21' });
    const androidSteps = steps(android);
    const sdkIndex = androidSteps.findIndex(
      (step) => typeof step.run === 'string' && step.run.includes('ANDROID_HOME'),
    );
    expect(sdkIndex).toBeGreaterThanOrEqual(0);
    const sdkRun = String(androidSteps[sdkIndex]?.run ?? '');
    expect(sdkRun).toContain('test -d "$SDK"');
    expect(sdkRun).toContain('/usr/local/lib/android/sdk');
    expect(sdkRun).toContain('ANDROID_SDK_ROOT');
    expect(sdkRun).toMatch(/echo\s+"ANDROID_HOME=\$SDK"\s+>>\s+"\$GITHUB_ENV"/);
    expect(sdkRun).toMatch(/echo\s+"ANDROID_SDK_ROOT=\$SDK"\s+>>\s+"\$GITHUB_ENV"/);
    const gradleIndex = androidSteps.findIndex(
      (step) => typeof step.run === 'string' && step.run.includes('./gradlew assembleDebug --no-daemon'),
    );
    expect(gradleIndex).toBeGreaterThan(sdkIndex);
    expect(findStepByUses(android, 'android-actions/setup-android@')).toBeUndefined();
    expect(WORKFLOW_TEXT).not.toMatch(/android-actions\/setup-android/);
    expect(WORKFLOW_TEXT).not.toMatch(/\bsdkmanager\s+tools\b/);
    const runs = runText(android);
    expect(runs).toContain('npm ci');
    expect(runs).toContain('npm run build');
    expect(runs).toContain('npx cap sync android');
    expect(runs).toContain('./gradlew assembleDebug --no-daemon');
    const uploadArtifact = rec(findStepByUses(android, 'actions/upload-artifact@'));
    expect(uses(uploadArtifact)).toBe('actions/upload-artifact@v4');
    expect(uploadArtifact.if).toBe('always()');
    expect(rec(uploadArtifact.with)).toMatchObject({
      name: 'snake-arena-debug-apk',
      path: APK_PATH,
    });
    const release = rec(findStepByUses(android, 'softprops/action-gh-release@'));
    expect(uses(release)).toBe('softprops/action-gh-release@v2');
    expect(String(release.if)).toContain('refs/tags/v');
    const withBlock = rec(release.with);
    expect(String(withBlock.files)).toContain(APK_PATH);
    expect(String(withBlock.body)).toMatch(/Snake Arena/);
    expect(String(withBlock.token)).toMatch(/\$\{\{\s*secrets\.GITHUB_TOKEN\s*\}\}/);
  });

  it('нет захардкоженных секретов; .gitignore не игнорирует workflow', () => {
    expect(WORKFLOW_TEXT).not.toMatch(/ghp_[A-Za-z0-9]{8,}/);
    expect(WORKFLOW_TEXT).not.toMatch(/github_pat_[A-Za-z0-9_]{8,}/);
    expect(WORKFLOW_TEXT).not.toMatch(/-----BEGIN [A-Z ]*PRIVATE KEY-----/);
    const secretRefs = [...WORKFLOW_TEXT.matchAll(/secrets\.([A-Za-z0-9_]+)/g)].map((m) => m[1]);
    expect(secretRefs.length).toBeGreaterThan(0);
    expect(new Set(secretRefs)).toEqual(new Set(['GITHUB_TOKEN']));
    const gitignore = readFileSync(join(ROOT, '.gitignore'), 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));
    expect(gitignore).not.toContain('.github');
    expect(gitignore).not.toContain('.github/');
    expect(gitignore).not.toContain('.github/workflows');
    expect(gitignore).not.toContain('.github/workflows/');
    expect(gitignore).not.toContain('*.yml');
    expect(gitignore).not.toContain('*.yaml');
  });
});

describe('scripts/verify-workflow.mjs: валидатор', () => {
  it('принимает фактический workflow (exit 0)', () => {
    const result = runVerify();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('verify:workflow: успех');
    expect(result.stdout).not.toContain('[FAIL]');
  });

  it('возвращает exit≠0 при нарушении прав, триггеров, Release и if: always()', () => {
    const dir = makeTempDir();
    const broken = join(dir, 'broken.yml');
    writeFileSync(broken, WORKFLOW_TEXT.replace('  pages: write\n', '  pages: read\n'));
    const permissions = runVerify(['--file', broken]);
    expect(permissions.status).not.toBe(0);
    expect(permissions.stderr).toContain('[FAIL] permissions.pages');

    const noDispatch = join(dir, 'no-dispatch.yml');
    writeFileSync(noDispatch, WORKFLOW_TEXT.replace('  workflow_dispatch:\n', ''));
    const dispatch = runVerify(['--file', noDispatch]);
    expect(dispatch.status).not.toBe(0);
    expect(dispatch.stderr).toContain('workflow_dispatch');

    const noRelease = join(dir, 'no-release.yml');
    writeFileSync(noRelease, WORKFLOW_TEXT.replace(/      - name: GitHub Release \(тег v\*\)[\s\S]*$/, ''));
    const release = runVerify(['--file', noRelease]);
    expect(release.status).not.toBe(0);
    expect(release.stderr).toContain('GitHub Release');

    const noAlways = join(dir, 'no-always.yml');
    writeFileSync(noAlways, WORKFLOW_TEXT.replace('        if: always()\n', ''));
    const always = runVerify(['--file', noAlways]);
    expect(always.status).not.toBe(0);
    expect(always.stderr).toContain('always()');

    const withSetupAndroid = join(dir, 'with-setup-android.yml');
    const setupInsert = `      - name: Android SDK
        uses: android-actions/setup-android@v3
`;
    const injected = WORKFLOW_TEXT.replace(
      '      - name: Установка зависимостей\n',
      `${setupInsert}
      - name: Установка зависимостей
`,
    );
    expect(injected).not.toBe(WORKFLOW_TEXT);
    writeFileSync(withSetupAndroid, injected);
    const legacySetup = runVerify(['--file', withSetupAndroid]);
    expect(legacySetup.status).not.toBe(0);
    expect(legacySetup.stderr).toContain('setup-android');

    const withSdkManager = join(dir, 'with-sdkmanager.yml');
    const withSdkManagerText = WORKFLOW_TEXT.replace(
      '          ls "$SDK/platforms" "$SDK/build-tools"',
      '          sdkmanager tools',
    );
    expect(withSdkManagerText).not.toBe(WORKFLOW_TEXT);
    writeFileSync(withSdkManager, withSdkManagerText);
    const sdkManager = runVerify(['--file', withSdkManager]);
    expect(sdkManager.status).not.toBe(0);
    expect(sdkManager.stderr).toContain('sdkmanager tools');

    const noSdkStep = join(dir, 'no-sdk-step.yml');
    const withoutSdkStep = WORKFLOW_TEXT.replace(
      /      - name: Android SDK \(предустановлен на раннере\)\n[\s\S]*?      - name: Установка зависимостей\n/,
      '      - name: Установка зависимостей\n',
    );
    expect(withoutSdkStep).not.toBe(WORKFLOW_TEXT);
    writeFileSync(noSdkStep, withoutSdkStep);
    const sdkMissing = runVerify(['--file', noSdkStep]);
    expect(sdkMissing.status).not.toBe(0);
    expect(sdkMissing.stderr).toContain('ANDROID_HOME');
  });

  it('требует test:run после build (иначе dist-тесты пропускаются)', () => {
    const dir = makeTempDir();
    const wrongOrder = join(dir, 'wrong-order.yml');
    const buildStep = `      - name: Сборка production-бандла
        run: npm run build
`;
    const testStep = `      - name: Unit-тесты (после build, включая dist-тесты)
        run: npm run test:run
`;
    expect(WORKFLOW_TEXT).toContain(buildStep);
    expect(WORKFLOW_TEXT).toContain(testStep);
    const swapped = WORKFLOW_TEXT.replace(`${buildStep}
${testStep}`, `${testStep}
${buildStep}`);
    expect(swapped).not.toBe(WORKFLOW_TEXT);
    writeFileSync(wrongOrder, swapped);
    const result = runVerify(['--file', wrongOrder]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('test:run должен идти после build');
  });

  it('возвращает exit≠0 при захардкоженном токене и битом YAML', () => {
    const dir = makeTempDir();
    const withToken = join(dir, 'token.yml');
    const fakeToken = ['ghp', '1234567890abcdefghij'].join('_');
    writeFileSync(withToken, `${WORKFLOW_TEXT}\n# ${fakeToken}\n`);
    const token = runVerify(['--file', withToken]);
    expect(token.status).not.toBe(0);
    expect(token.stderr).toContain('секрет');

    const badYaml = join(dir, 'bad.yml');
    writeFileSync(badYaml, 'on: [\n');
    const broken = runVerify(['--file', badYaml]);
    expect(broken.status).not.toBe(0);
    expect(broken.stderr).toContain('YAML не парсится');
  });
});
