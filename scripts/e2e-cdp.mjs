#!/usr/bin/env node
// E2E-харнесс этапа 5В-1: сборка (при необходимости) → vite preview →
// headless Chrome → CDP (WebSocket, /json/list) → мобильные сценарии.
// Только встроенные модули Node 22: без playwright/puppeteer и без внешних пакетов.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const REPORTS_DIR = join(ROOT, 'reports', 'stage5c');
const STAGE6B_REPORTS_DIR = join(ROOT, 'reports', 'stage6b');
const DIST_DIR = join(ROOT, 'dist');
const VITE_BIN = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const CHROME_BIN = process.env.CHROME_PATH || 'google-chrome';
const VIEWPORT_PORTRAIT = { width: 390, height: 844 };
const VIEWPORT_LANDSCAPE = { width: 844, height: 390 };
const SCREENSHOT_SCALE = 0.5;
/** Этап 7В: фиксированный seed сундуков при `?e2e=1` (см. E2E_CHEST_SEED в app.ts). */
const E2E_CHEST_SEED = 20261216;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function log(message) {
  console.log(`[e2e] ${message}`);
}

function formatValue(value) {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function round(value, digits = 3) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function angleDiff(a, b) {
  let diff = a - b;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function newestMtime(target) {
  if (!existsSync(target)) return 0;
  const stat = statSync(target);
  if (!stat.isDirectory()) return stat.mtimeMs;
  let newest = stat.mtimeMs;
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    const child = newestMtime(join(target, entry.name));
    if (child > newest) newest = child;
  }
  return newest;
}

function ensureBuild() {
  if (process.env.E2E_SKIP_BUILD === '1') {
    log('E2E_SKIP_BUILD=1 — сборка пропущена');
    return;
  }
  const distIndex = join(DIST_DIR, 'index.html');
  const sourceNewest = Math.max(
    newestMtime(join(ROOT, 'src')),
    newestMtime(join(ROOT, 'index.html')),
    newestMtime(join(ROOT, 'package.json')),
    newestMtime(join(ROOT, 'vite.config.ts')),
  );
  const distMtime = existsSync(distIndex) ? statSync(distIndex).mtimeMs : 0;
  if (distMtime > 0 && distMtime >= sourceNewest) {
    log('dist/ актуален — сборка не требуется');
    return;
  }
  log('сборка production-бандла (npm run build)…');
  const result = spawnSync('npm', ['run', 'build'], { cwd: ROOT, encoding: 'utf8' });
  if (result.status !== 0) {
    process.stderr.write(result.stdout || '');
    process.stderr.write(result.stderr || '');
    throw new Error(`npm run build завершился с кодом ${result.status}`);
  }
  log('сборка завершена');
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(350, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

async function findFreePort(start, used) {
  for (let port = start; port < start + 40; port++) {
    if (used.has(port)) continue;
    if (!(await isPortOpen(port))) return port;
  }
  throw new Error(`Не найден свободный TCP-порт начиная с ${start}`);
}

async function waitForPreview(child, port, expectedHtml, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  let exited = false;
  let stderr = '';
  child.once('exit', () => {
    exited = true;
  });
  child.stderr.on('data', (chunk) => {
    stderr += String(chunk);
  });
  while (Date.now() < deadline) {
    if (exited) return { ok: false, reason: stderr.trim() || 'preview завершился' };
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`);
      if (response.ok) {
        const text = await response.text();
        if (text === expectedHtml || text.includes(expectedHtml)) return { ok: true };
      }
    } catch {
      // сервер ещё стартует
    }
    await sleep(150);
  }
  return { ok: false, reason: 'таймаут ожидания preview' };
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function signalGroup(pid, signal) {
  if (!pid) return;
  try {
    process.kill(-pid, signal);
    return;
  } catch {
    // группы может не быть — убиваем сам PID
  }
  try {
    process.kill(pid, signal);
  } catch {
    // процесс уже завершён
  }
}

async function stopPid(pid) {
  if (!pid) return;
  signalGroup(pid, 'SIGTERM');
  for (let i = 0; i < 25; i++) {
    if (!isAlive(pid)) return;
    await sleep(100);
  }
  signalGroup(pid, 'SIGKILL');
  await sleep(150);
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.id !== undefined) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        clearTimeout(pending.timer);
        this.pending.delete(message.id);
        if (message.error) {
          pending.reject(new Error(`${pending.method}: ${message.error.message} (${message.error.code})`));
        } else {
          pending.resolve(message.result);
        }
        return;
      }
      if (message.method) {
        const handlers = this.listeners.get(message.method);
        if (!handlers) return;
        for (const handler of [...handlers]) handler(message.params);
      }
    });
    ws.addEventListener('close', () => {
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error('CDP WebSocket закрыт'));
      }
      this.pending.clear();
    });
  }

  static connect(url, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          // ignore
        }
        reject(new Error(`Таймаут подключения к CDP: ${url}`));
      }, timeoutMs);
      ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve(new CdpClient(ws));
        },
        { once: true },
      );
      ws.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error(`Ошибка подключения к CDP: ${url}`));
        },
        { once: true },
      );
    });
  }

  on(method, handler) {
    let handlers = this.listeners.get(method);
    if (!handlers) {
      handlers = new Set();
      this.listeners.set(method, handlers);
    }
    handlers.add(handler);
    return () => handlers.delete(handler);
  }

  waitForEvent(method, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      let off = () => {};
      const timer = setTimeout(() => {
        off();
        reject(new Error(`Таймаут ожидания события ${method}`));
      }, timeoutMs);
      off = this.on(method, (params) => {
        clearTimeout(timer);
        off();
        resolve(params);
      });
    });
  }

  send(method, params = {}, timeoutMs = 120000) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Таймаут CDP-команды ${method} (${timeoutMs} мс)`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

class Runner {
  constructor(cdp, baseUrl, meta) {
    this.cdp = cdp;
    this.baseUrl = baseUrl;
    this.meta = meta;
    this.touchSeq = 1;
    this.activeTouches = new Set();
    this.cdpErrors = [];
    this.screenshots = [];
    this.currentViewport = { ...VIEWPORT_PORTRAIT };
    cdp.on('Runtime.exceptionThrown', (params) => {
      const details = params.exceptionDetails || {};
      const exception = details.exception || {};
      this.cdpErrors.push({
        kind: 'exception',
        text: exception.description || details.text || 'exception',
        url: details.url || '',
        line: details.lineNumber,
      });
    });
    cdp.on('Log.entryAdded', (params) => {
      const entry = params.entry || {};
      if (entry.level === 'error') {
        this.cdpErrors.push({
          kind: 'log',
          text: entry.text || '',
          url: entry.url || '',
          source: entry.source || '',
        });
      }
    });
    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type !== 'error') return;
      const text = (params.args || [])
        .map((arg) => arg.value ?? arg.description ?? '')
        .join(' ');
      this.cdpErrors.push({ kind: 'console', text, url: '', line: 0 });
    });
  }

  async evaluate(expression, timeoutMs = 120000) {
    const result = await this.cdp.send(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      timeoutMs,
    );
    if (result.exceptionDetails) {
      const details = result.exceptionDetails;
      const description =
        (details.exception && details.exception.description) || details.text || 'исключение';
      throw new Error(`Ошибка выполнения в странице: ${description}`);
    }
    return result.result ? result.result.value : undefined;
  }

  async call(fn, ...args) {
    const encoded = args.map((arg) => JSON.stringify(arg)).join(', ');
    return this.evaluate(`(${fn.toString()})(${encoded})`);
  }

  async waitFor(description, expression, predicate = Boolean, timeoutMs = 8000, intervalMs = 50) {
    const deadline = Date.now() + timeoutMs;
    let last;
    while (Date.now() < deadline) {
      try {
        const value = await this.evaluate(expression, 30000);
        last = value;
        if (predicate(value)) return value;
      } catch (error) {
        last = { error: String((error && error.message) || error) };
      }
      await sleep(intervalMs);
    }
    throw new Error(`Таймаут: ${description}; последнее значение: ${formatValue(last)}`);
  }

  async navigate(url, timeoutMs = 15000) {
    const load = this.cdp.waitForEvent('Page.loadEventFired', timeoutMs).catch(() => null);
    await this.cdp.send('Page.navigate', { url });
    await load;
    await this.waitFor(
      `загрузка ${url}`,
      `document.readyState === 'complete' && location.href === ${JSON.stringify(url)}`,
      (value) => value === true,
      timeoutMs,
      40,
    );
  }

  async setViewport(width, height) {
    this.currentViewport = { width, height };
    await this.cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 2,
      mobile: true,
      screenWidth: width,
      screenHeight: height,
      screenOrientation: {
        type: width >= height ? 'landscapePrimary' : 'portraitPrimary',
        angle: width >= height ? 90 : 0,
      },
    });
    await this.cdp.send('Emulation.setTouchEmulationEnabled', {
      enabled: true,
      maxTouchPoints: 5,
    });
  }

  async clearStorage() {
    const load = this.cdp.waitForEvent('Page.loadEventFired', 15000).catch(() => null);
    await this.cdp.send('Page.navigate', { url: `${this.baseUrl}favicon.png` });
    await load;
    await sleep(40);
    await this.evaluate('localStorage.clear(); sessionStorage.clear(); true');
  }

  async waitAppReady(timeoutMs = 10000) {
    await this.waitFor(
      'приложение готово (splash завершён, отладочный API доступен)',
      `document.documentElement.dataset.splashDone === '1' && ` +
        `window.__snakeArenaSplashDone === true && ` +
        `typeof window.__snakeArenaDebug === 'object' && ` +
        `!!document.querySelector('.game-canvas')`,
      (value) => value === true,
      timeoutMs,
      50,
    );
  }

  async openApp(path, options = {}) {
    const {
      clearStorage = true,
      width = VIEWPORT_PORTRAIT.width,
      height = VIEWPORT_PORTRAIT.height,
      waitReady = true,
    } = options;
    await this.setViewport(width, height);
    const normalized = path.replace(/^\//, '');
    const url = clearStorage
      ? `${this.baseUrl}${normalized}${normalized.includes('?') ? '&' : '?'}e2eClear=1`
      : `${this.baseUrl}${normalized}`;
    await this.navigate(url);
    if (waitReady) await this.waitAppReady();
    return this.state();
  }

  async state() {
    return this.evaluate('window.__snakeArenaDebug.state()');
  }

  async waitState(description, predicate, timeoutMs = 6000) {
    const deadline = Date.now() + timeoutMs;
    let last = null;
    while (Date.now() < deadline) {
      last = await this.state();
      if (predicate(last)) return last;
      await sleep(50);
    }
    const brief = last
      ? {
          phase: last.phase,
          tab: last.tab,
          mode: last.mode,
          touchMode: last.touchMode,
          menuOpen: last.menuOpen,
          pauseOpen: last.pauseOpen,
          garageOpen: last.garageOpen,
          settingsOpen: last.settingsOpen,
          runId: last.runId,
          campaign: last.campaign && { phase: last.campaign.phase, level: last.campaign.level },
        }
      : null;
    throw new Error(`Таймаут состояния: ${description}; последнее: ${formatValue(brief)}`);
  }

  async advance(seconds) {
    return this.evaluate(`window.__snakeArenaDebug.advance(${Number(seconds)})`);
  }

  touchPoint(id, x, y) {
    return { id, x: round(x, 2), y: round(y, 2), radiusX: 4, radiusY: 4, force: 1 };
  }

  async dispatchTouch(type, touchPoints) {
    await this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  }

  async touchStart(id, x, y) {
    this.activeTouches.add(id);
    await this.dispatchTouch('touchStart', [this.touchPoint(id, x, y)]);
    await sleep(20);
  }

  async touchMove(id, x, y) {
    await this.dispatchTouch('touchMove', [this.touchPoint(id, x, y)]);
    await sleep(15);
  }

  async touchEnd(id, x, y) {
    this.activeTouches.delete(id);
    await this.dispatchTouch('touchEnd', [this.touchPoint(id, x, y)]);
    await sleep(20);
  }

  async touchCancelAll() {
    if (this.activeTouches.size === 0) return;
    this.activeTouches.clear();
    await this.dispatchTouch('touchCancel', []);
    await sleep(20);
  }

  async waitRect(selector, timeoutMs = 5000) {
    const expression =
      `(() => { const els = [...document.querySelectorAll(${JSON.stringify(selector)})]; ` +
      `for (const el of els) { const r = el.getBoundingClientRect(); ` +
      `if (r.width > 0 && r.height > 0 && el.getClientRects().length > 0) { ` +
      `return { x: r.x, y: r.y, width: r.width, height: r.height, ` +
      `cx: r.x + r.width / 2, cy: r.y + r.height / 2, ` +
      `text: (el.textContent || '').trim(), tag: el.tagName, disabled: el.disabled === true }; } } ` +
      `return null; })()`;
    return this.waitFor(`элемент ${selector}`, expression, (value) => value !== null, timeoutMs, 50);
  }

  async tapSelector(selector, options = {}) {
    const { waitAfter = 120, scroll = true } = options;
    if (scroll) {
      try {
        await this.evaluate(
          `(() => { const els = [...document.querySelectorAll(${JSON.stringify(selector)})]; ` +
            `for (const el of els) { const r = el.getBoundingClientRect(); ` +
            `if (r.width > 0 && r.height > 0 && el.getClientRects().length > 0) { ` +
            `el.scrollIntoView({ block: 'center', inline: 'center' }); return true; } } return false; })()`,
        );
        await sleep(60);
      } catch {
        // прокрутка не критична
      }
    }
    const rect = await this.waitRect(selector);
    const viewport = await this.layoutInfo();
    if (
      rect.cx < 0 ||
      rect.cy < 0 ||
      rect.cx > viewport.innerWidth ||
      rect.cy > viewport.innerHeight
    ) {
      throw new Error(
        `Элемент ${selector} вне экрана: (${round(rect.cx)}, ${round(rect.cy)}) при ` +
          `${viewport.innerWidth}x${viewport.innerHeight}`,
      );
    }
    const id = this.touchSeq++;
    await this.touchStart(id, rect.cx, rect.cy);
    await sleep(25);
    await this.touchEnd(id, rect.cx, rect.cy);
    await sleep(waitAfter);
    return rect;
  }

  async tapAt(x, y, waitAfter = 100) {
    const id = this.touchSeq++;
    await this.touchStart(id, x, y);
    await sleep(25);
    await this.touchEnd(id, x, y);
    await sleep(waitAfter);
    return id;
  }

  async layoutInfo() {
    return this.evaluate(
      `(() => { const de = document.documentElement; const b = document.body; ` +
        `const app = document.getElementById('app'); ` +
        `return { innerWidth: window.innerWidth, innerHeight: window.innerHeight, ` +
        `dpr: window.devicePixelRatio, docScrollWidth: de.scrollWidth, docScrollHeight: de.scrollHeight, ` +
        `bodyScrollWidth: b.scrollWidth, bodyScrollHeight: b.scrollHeight, ` +
        `appScrollWidth: app ? app.scrollWidth : 0, ` +
        `visualViewport: window.visualViewport ? ` +
        `{ width: window.visualViewport.width, height: window.visualViewport.height, scale: window.visualViewport.scale } : null }; })()`,
    );
  }

  async pageErrors() {
    try {
      const value = await this.evaluate('Array.isArray(window.__e2eErrors) ? window.__e2eErrors.slice() : []', 10000);
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  }

  async screenshot(fileName, width = this.currentViewport.width, height = this.currentViewport.height, dir = REPORTS_DIR) {
    try {
      await this.evaluate(
        'document.fonts && document.fonts.ready ? document.fonts.ready.then(() => true) : true',
        10000,
      );
    } catch {
      // шрифты не критичны
    }
    await sleep(150);
    const response = await this.cdp.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      clip: { x: 0, y: 0, width, height, scale: SCREENSHOT_SCALE },
    });
    const buffer = Buffer.from(response.data, 'base64');
    const filePath = join(dir, fileName);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, buffer);
    const info = {
      file: relative(ROOT, filePath),
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
      bytes: buffer.length,
      cssWidth: width,
      cssHeight: height,
    };
    this.screenshots.push(info);
    return info;
  }
}

class ScenarioContext {
  constructor(id, title) {
    this.id = id;
    this.title = title;
    this.checks = [];
    this.metrics = {};
    this.notes = [];
  }

  check(name, condition, actual, expected) {
    const ok = Boolean(condition);
    this.checks.push({ name, ok, actual, expected });
    if (!ok) {
      throw new Error(
        `Проверка не прошла: ${name}; факт: ${formatValue(actual)}; ожидалось: ${formatValue(expected)}`,
      );
    }
  }

  metric(name, value) {
    this.metrics[name] = value;
  }

  note(text) {
    this.notes.push(text);
  }

  passedCount() {
    return this.checks.filter((check) => check.ok).length;
  }
}

async function installPointerRecorder(r) {
  await r.evaluate(
    `(() => { window.__e2ePointers = []; ` +
      `const types = ['pointerdown', 'pointerup', 'pointercancel']; ` +
      `for (const type of types) { window.addEventListener(type, (event) => { ` +
      `const target = event.target; ` +
      `const targetName = target && typeof target.className === 'string' && target.className ` +
      `? target.className : (target && target.tagName ? target.tagName : ''); ` +
      `window.__e2ePointers.push({ type, pointerId: event.pointerId, pointerType: event.pointerType, ` +
      `x: Math.round(event.clientX), y: Math.round(event.clientY), target: targetName }); }, true); } ` +
      `return true; })()`,
  );
}

async function getPointerLog(r) {
  return r.evaluate('Array.isArray(window.__e2ePointers) ? window.__e2ePointers.slice() : []');
}

async function freezeLoop(r) {
  await r.evaluate('window.__snakeArenaDebug.freeze(); true');
}

async function unfreezeLoop(r) {
  await r.evaluate('window.__snakeArenaDebug.unfreeze(); true');
}

async function startModeFromMenu(r, playMode, expectedMode, options = {}) {
  const { freeze = false } = options;
  if (freeze) await freezeLoop(r);
  await r.tapSelector(`button[data-play-mode="${playMode}"]`);
  const started = await r.waitState(
    `старт режима ${expectedMode}`,
    (state) => state.phase === 'game' && state.mode === expectedMode && state.runId !== null,
    7000,
  );
  // При freeze=true мир не шагает между touch-тапом и возвратом состояния:
  // синхронный драйвер (advance) стартует из зафиксированного состояния.
  return started;
}

async function scenarioLoading(r, t) {
  await r.setViewport(VIEWPORT_PORTRAIT.width, VIEWPORT_PORTRAIT.height);
  const skipState = await r.openApp('/?skipSplash=1&e2e=1', {
    clearStorage: true,
    width: VIEWPORT_PORTRAIT.width,
    height: VIEWPORT_PORTRAIT.height,
  });
  t.check(
    'skipSplash: меню открыто',
    skipState.phase === 'menu' && skipState.menuOpen,
    { phase: skipState.phase, menuOpen: skipState.menuOpen },
    { phase: 'menu', menuOpen: true },
  );
  t.check('skipSplash: вкладка «Игра» по умолчанию', skipState.tab === 'game', skipState.tab, 'game');
  const menuInfo = await r.evaluate(
    `(() => { const tabs = [...document.querySelectorAll('.menu-tab')].map((b) => ({ ` +
      `id: b.dataset.menuTab, label: b.textContent, selected: b.getAttribute('aria-selected'), disabled: b.disabled })); ` +
      `const panel = document.querySelector('[data-menu-panel="game"]'); ` +
      `const cards = [...document.querySelectorAll('button[data-play-mode]')].map((b) => b.dataset.playMode); ` +
      `const overlay = document.querySelector('.menu-overlay'); ` +
      `return { tabs, gamePanelHidden: panel ? panel.hidden : null, cards, ` +
      `overlayHidden: overlay ? overlay.hidden : null, splash: !!document.querySelector('.splash-overlay'), ` +
      `splashDone: window.__snakeArenaSplashDone === true, dataSplash: document.documentElement.dataset.splashDone }; })()`,
  );
  t.check(
    'skipSplash: оверлея splash нет, флаг завершения установлен',
    menuInfo.splash === false && menuInfo.splashDone === true && menuInfo.dataSplash === '1',
    { splash: menuInfo.splash, splashDone: menuInfo.splashDone, dataSplash: menuInfo.dataSplash },
    { splash: false, splashDone: true, dataSplash: '1' },
  );
  const gameTab = menuInfo.tabs.find((tab) => tab.id === 'game');
  t.check(
    'skipSplash: вкладка «Игра» выбрана и доступна',
    Boolean(gameTab) && gameTab.selected === 'true' && gameTab.disabled === false && menuInfo.gamePanelHidden === false,
    gameTab,
    { selected: 'true', disabled: false, panelHidden: false },
  );
  t.check(
    'skipSplash: карточки режимов Classic/Blitz/Campaign',
    menuInfo.cards.length === 3 && menuInfo.cards.includes('classic') && menuInfo.cards.includes('treasure') && menuInfo.cards.includes('campaign'),
    menuInfo.cards,
    ['classic', 'treasure', 'campaign'],
  );
  t.metric('skipSplash', {
    phase: skipState.phase,
    tab: skipState.tab,
    tabs: menuInfo.tabs.map((tab) => `${tab.id}:${tab.selected}`),
    cards: menuInfo.cards,
  });

  const apiSmoke = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const s = d.state(); ` +
      `const keys = ['mode', 'paused', 'phase', 'tab', 'touchMode', 'player', 'boostActive', 'steer', 'coins', ` +
      `'save', 'runId', 'renderScale', 'autoFps', 'frameStats', 'menuOpen', 'garageOpen', 'settingsOpen', ` +
      `'creatorOpen', 'updateSlot', 'worldTime']; ` +
      `const missing = keys.filter((key) => !(key in s)); const coinsBefore = s.save.coins; ` +
      `s.save.coins = 999999; const s2 = d.state(); const copyOk = s2.save.coins === coinsBefore; ` +
      `d.openTab('creator'); const s3 = d.state(); d.openTab('game'); const s4 = d.state(); ` +
      `d.setTouchMode('follow'); const s5 = d.state(); d.setTouchMode('joystick'); const s6 = d.state(); ` +
      `const opened = d.openGarage(); const s7 = d.state(); ` +
      `return { missing, copyOk, tabAfterCreator: s3.tab, creatorOpenAfter: s3.creatorOpen, ` +
      `tabBack: s4.tab, follow: s5.touchMode, followSaved: s5.save.settings.controlMode, ` +
      `joystick: s6.touchMode, joystickSaved: s6.save.settings.controlMode, ` +
      `garageOpenReturn: opened, garageOpenState: s7.garageOpen, garageOverlayHidden: ` +
      `(document.querySelector('.garage-overlay') || {}).hidden }; })()`,
  );
  t.check(
    'отладочный API state(): все поля снимка присутствуют, save — копия',
    apiSmoke.missing.length === 0 && apiSmoke.copyOk === true,
    { missing: apiSmoke.missing, copyOk: apiSmoke.copyOk },
    { missing: [], copyOk: true },
  );
  t.check(
    'отладочный API: openTab/setTouchMode/openGarage работают',
    apiSmoke.tabAfterCreator === 'creator' &&
      apiSmoke.creatorOpenAfter === true &&
      apiSmoke.tabBack === 'game' &&
      apiSmoke.follow === 'follow' &&
      apiSmoke.followSaved === 'follow' &&
      apiSmoke.joystick === 'joystick' &&
      apiSmoke.joystickSaved === 'joystick' &&
      apiSmoke.garageOpenReturn === true &&
      apiSmoke.garageOpenState === true &&
      apiSmoke.garageOverlayHidden === false,
    apiSmoke,
    {
      tabAfterCreator: 'creator',
      tabBack: 'game',
      follow: 'follow',
      joystick: 'joystick',
      garageOpen: true,
      garageOverlayHidden: false,
    },
  );
  await r.tapSelector('.garage-close');
  const afterGarageClose = await r.waitState(
    'закрытие гаража после openGarage',
    (state) => state.garageOpen === false && state.phase === 'menu',
  );
  t.check(
    'после закрытия гаража меню остаётся на вкладке «Игра»',
    afterGarageClose.menuOpen === true && afterGarageClose.tab === 'game',
    { menuOpen: afterGarageClose.menuOpen, tab: afterGarageClose.tab },
    { menuOpen: true, tab: 'game' },
  );
  t.metric('debugApi', {
    missingKeys: apiSmoke.missing,
    saveCopy: apiSmoke.copyOk,
    openTab: `${apiSmoke.tabAfterCreator}→${apiSmoke.tabBack}`,
    setTouchMode: `${apiSmoke.follow}→${apiSmoke.joystick}`,
    openGarage: apiSmoke.garageOpenReturn,
  });

  const targetUrl = `${r.baseUrl}?e2e=1`;
  const navStart = performance.now();
  await r.cdp.send('Page.navigate', { url: targetUrl });
  let splashSeen = false;
  let splashMs = null;
  let lastInfo = null;
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    let info = null;
    try {
      info = await r.evaluate(
        `({ href: location.href, ready: document.readyState, splash: !!document.querySelector('.splash-overlay'), ` +
          `done: window.__snakeArenaSplashDone === true, ds: document.documentElement.dataset.splashDone === '1', ` +
          `dbg: typeof window.__snakeArenaDebug === 'object' })`,
        5000,
      );
    } catch {
      // документ ещё не создан
    }
    if (info && info.href === targetUrl) {
      lastInfo = info;
      if (info.splash) splashSeen = true;
      if (info.done && info.ds && info.dbg && !info.splash) {
        splashMs = Math.round(performance.now() - navStart);
        break;
      }
    }
    await sleep(25);
  }
  t.check('splash показан при обычном запуске', splashSeen, splashSeen, true);
  t.check(
    'splash завершается ≤ 3000 мс',
    splashMs !== null && splashMs <= 3000,
    { ms: splashMs, last: lastInfo },
    { ms: '<= 3000', overlayAfter: false },
  );
  await r.waitAppReady(5000);
  const afterSplash = await r.state();
  t.check(
    'после splash открыто меню на вкладке «Игра»',
    afterSplash.phase === 'menu' && afterSplash.menuOpen && afterSplash.tab === 'game',
    { phase: afterSplash.phase, menuOpen: afterSplash.menuOpen, tab: afterSplash.tab },
    { phase: 'menu', menuOpen: true, tab: 'game' },
  );
  const overlayGone = await r.evaluate(`!document.querySelector('.splash-overlay')`);
  t.check('после splash оверлей удалён из DOM', overlayGone === true, overlayGone, true);
  t.metric('splash', { seen: splashSeen, durationMs: splashMs, limitMs: 3000 });

  await r.navigate(`${r.baseUrl}?skipSplash=1`);
  await r.waitFor(
    'обычный запуск без ?e2e=1: меню готово',
    `document.documentElement.dataset.splashDone === '1' && ` +
      `!!document.querySelector('.game-canvas') && !!document.querySelector('.menu-overlay') && ` +
      `!document.querySelector('.menu-overlay').hidden`,
    (value) => value === true,
    8000,
    50,
  );
  const noE2e = await r.evaluate(
    `({ debugType: typeof window.__snakeArenaDebug, splashDone: window.__snakeArenaSplashDone === true, ` +
      `tabSelected: (document.querySelector('.menu-tab[aria-selected="true"]') || {}).dataset ? ` +
      `document.querySelector('.menu-tab[aria-selected="true"]').dataset.menuTab : null })`,
  );
  t.check(
    'без ?e2e=1 отладочный объект не выставляется',
    noE2e.debugType === 'undefined' && noE2e.splashDone === true && noE2e.tabSelected === 'game',
    noE2e,
    { debugType: 'undefined', splashDone: true, tabSelected: 'game' },
  );
  t.metric('launchWithoutE2e', noE2e);
}

async function scenarioCreator(r, t) {
  await r.setViewport(VIEWPORT_PORTRAIT.width, VIEWPORT_PORTRAIT.height);
  const initial = await r.openApp('/?skipSplash=1&e2e=1', {
    clearStorage: true,
    width: VIEWPORT_PORTRAIT.width,
    height: VIEWPORT_PORTRAIT.height,
  });
  t.check(
    'меню открывается на вкладке «Игра»',
    initial.phase === 'menu' && initial.menuOpen && initial.tab === 'game',
    { phase: initial.phase, menuOpen: initial.menuOpen, tab: initial.tab },
    { phase: 'menu', menuOpen: true, tab: 'game' },
  );
  const initialTabs = await r.evaluate(
    `[...document.querySelectorAll('.menu-tab')].map((b) => ({ id: b.dataset.menuTab, label: b.textContent, ` +
      `selected: b.getAttribute('aria-selected'), disabled: b.disabled, ` +
      `rect: (() => { const r = b.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), ` +
      `width: Math.round(r.width), height: Math.round(r.height) }; })() }))`,
  );
  const gameTab = initialTabs.find((tab) => tab.id === 'game');
  t.check(
    'вкладка «Игра» доступна сразу (выбрана, не disabled, в экране)',
    Boolean(gameTab) &&
      gameTab.selected === 'true' &&
      gameTab.disabled === false &&
      gameTab.rect.width > 0 &&
      gameTab.rect.height >= 40 &&
      gameTab.rect.x >= 0 &&
      gameTab.rect.y >= 0 &&
      gameTab.rect.x + gameTab.rect.width <= VIEWPORT_PORTRAIT.width,
    gameTab,
    { selected: 'true', disabled: false, minHeight: 44, insideViewport: true },
  );
  t.check(
    'все 4 вкладки меню присутствуют',
    initialTabs.length === 4 &&
      ['game', 'garage', 'settings', 'creator'].every((id) => initialTabs.some((tab) => tab.id === id)),
    initialTabs.map((tab) => `${tab.id}:${tab.label}`),
    ['game:Игра', 'garage:Гараж', 'settings:Настройки', 'creator:Создатель проекта'],
  );

  await r.tapSelector('button[data-menu-tab="creator"]');
  const creatorState = await r.waitState(
    'переключение на вкладку «Создатель проекта»',
    (state) => state.tab === 'creator' && state.creatorOpen && state.menuOpen,
  );
  t.check(
    'вкладка «Создатель проекта» активна',
    creatorState.tab === 'creator' && creatorState.creatorOpen,
    { tab: creatorState.tab, creatorOpen: creatorState.creatorOpen },
    { tab: 'creator', creatorOpen: true },
  );

  const emblem = await r.waitFor(
    'эмблема вкладки Создателя загружена',
    `(() => { const img = document.querySelector('.creator-emblem'); return img && img.complete && img.naturalWidth > 0 ` +
      `? { src: img.currentSrc || img.src, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, ` +
      `width: img.getBoundingClientRect().width, height: img.getBoundingClientRect().height } : null; })()`,
    (value) => value !== null && value.naturalWidth > 0,
    5000,
    50,
  );
  t.check(
    'emblem-512.webp загружен (naturalWidth = 512)',
    emblem.naturalWidth === 512 && emblem.naturalHeight === 512 && /emblem-512.*\.webp/.test(emblem.src),
    emblem,
    { naturalWidth: 512, naturalHeight: 512, src: 'emblem-512*.webp' },
  );

  const creatorInfo = await r.evaluate(
    `(() => { const panel = document.querySelector('[data-menu-panel="creator"]'); ` +
      `const gamePanel = document.querySelector('[data-menu-panel="game"]'); ` +
      `const stats = [...document.querySelectorAll('.creator-stat')].map((tile) => ({ ` +
      `label: (tile.querySelector('.creator-stat-label') || {}).textContent || '', ` +
      `value: (tile.querySelector('.creator-stat-value') || {}).textContent || '' })); ` +
      `const active = document.querySelector('.menu-tab[aria-selected="true"]'); ` +
      `return { creatorHidden: panel ? panel.hidden : null, gameHidden: gamePanel ? gamePanel.hidden : null, ` +
      `caption: (document.querySelector('.creator-caption') || {}).textContent || '', ` +
      `badge: (document.querySelector('.creator-badge') || {}).textContent || '', ` +
      `title: (document.querySelector('.creator-title') || {}).textContent || '', ` +
      `stats, campaignLabel: (document.querySelector('.creator-campaign-head strong') || {}).textContent || '', ` +
      `campaignFill: (document.querySelector('.creator-campaign-bar i') || {}).style.width || '', ` +
      `activeTab: active ? active.dataset.menuTab : null }; })()`,
  );
  t.check(
    'видна панель «Создатель проекта», панель «Игра» скрыта',
    creatorInfo.creatorHidden === false && creatorInfo.gameHidden === true && creatorInfo.activeTab === 'creator',
    { creatorHidden: creatorInfo.creatorHidden, gameHidden: creatorInfo.gameHidden, activeTab: creatorInfo.activeTab },
    { creatorHidden: false, gameHidden: true, activeTab: 'creator' },
  );
  t.check(
    'подпись «Руководитель и создатель проекта — Артём Кузьмин»',
    creatorInfo.caption === 'Руководитель и создатель проекта — Артём Кузьмин',
    creatorInfo.caption,
    'Руководитель и создатель проекта — Артём Кузьмин',
  );
  t.check('бейдж Creator Edition', creatorInfo.badge === 'Creator Edition', creatorInfo.badge, 'Creator Edition');

  const save = creatorState.save;
  const expectedValues = [
    String(save.coins),
    String(save.stats.runs),
    String(save.stats.kills),
    String(save.stats.bosses),
    `${Math.round(save.stats.maxLength)} px`,
    `${save.unlockedSkins.length}/11`,
    `${Math.round(save.best.classicMass)} px`,
    String(save.best.blitzScore),
    `${save.best.campaignLevel}/6`,
    String(save.stats.crystals),
  ];
  const actualValues = creatorInfo.stats.map((tile) => tile.value);
  t.check(
    'живые статистики совпадают с сохранением (10 плиток)',
    creatorInfo.stats.length === 10 && actualValues.join('|') === expectedValues.join('|'),
    creatorInfo.stats,
    expectedValues,
  );
  t.check(
    'прогресс кампании отображается (уровень 1/6)',
    creatorInfo.campaignLabel === `Уровень ${save.campaign.level}/6` && creatorInfo.campaignFill === '16.67%',
    { label: creatorInfo.campaignLabel, fill: creatorInfo.campaignFill },
    { label: 'Уровень 1/6', fill: '16.67%' },
  );

  await r.waitFor(
    'тихая стартовая проверка OTA завершилась без сети',
    `window.__snakeArenaDebug && window.__snakeArenaDebug.updates ? window.__snakeArenaDebug.updates.status() : null`,
    (value) => value !== null && (value.kind === 'offline' || value.kind === 'none'),
    4500,
    50,
  );
  const ota = await r.evaluate(
    `(() => { const slots = [...document.querySelectorAll('.updates-slot')]; ` +
      `const buttons = [...document.querySelectorAll('.updates-slot-button')]; ` +
      `return { slots: slots.length, visibleSlots: slots.filter((el) => el.offsetParent !== null).length, ` +
      `buttons: buttons.length, buttonTexts: buttons.map((b) => b.textContent.trim()), ` +
      `statuses: [...document.querySelectorAll('.updates-slot-status')].map((e) => e.textContent.trim()), ` +
      `versions: [...document.querySelectorAll('.updates-slot-version')].map((e) => e.textContent.trim()) }; })()`,
  );
  t.check(
    'OTA-слот присутствует в меню (кнопка-заглушка)',
    ota.slots >= 1 &&
      ota.buttons >= 1 &&
      ota.buttonTexts.includes('Проверить обновления') &&
      ota.statuses.includes('Нет сети — обновления недоступны'),
    ota,
    { slots: '>=1', buttons: '>=1', buttonText: 'Проверить обновления', status: 'Нет сети — обновления недоступны' },
  );
  t.check(
    'state().updateSlot описывает слот OTA',
    creatorState.updateSlot.present === true &&
      creatorState.updateSlot.buttonText === 'Проверить обновления' &&
      creatorState.updateSlot.status === 'Нет сети — обновления недоступны' &&
      creatorState.updateSlot.version === 'Версия 1.0.1',
    creatorState.updateSlot,
    { present: true, buttonText: 'Проверить обновления', status: 'Нет сети — обновления недоступны', version: 'Версия 1.0.1' },
  );

  const creatorShot = await r.screenshot('creator-portrait.png', VIEWPORT_PORTRAIT.width, VIEWPORT_PORTRAIT.height);
  t.check(
    'скриншот creator-portrait.png снят 390×844',
    creatorShot.width === 390 && creatorShot.height === 844 && creatorShot.bytes > 10000,
    creatorShot,
    { width: 390, height: 844, bytes: '>10000' },
  );
  t.metric('creator', {
    tab: creatorState.tab,
    emblemNaturalWidth: emblem.naturalWidth,
    emblemSrc: emblem.src,
    badges: creatorInfo.badge,
    stats: actualValues,
    campaignLabel: creatorInfo.campaignLabel,
    otaSlots: ota.slots,
    otaButton: creatorState.updateSlot.buttonText,
    screenshot: `${creatorShot.width}x${creatorShot.height}, ${creatorShot.bytes} Б`,
  });

  await r.tapSelector('button[data-menu-tab="game"]');
  const backToGame = await r.waitState(
    'возврат на вкладку «Игра»',
    (state) => state.tab === 'game' && !state.creatorOpen,
  );
  const gamePanelState = await r.evaluate(
    `(() => { const panel = document.querySelector('[data-menu-panel="game"]'); ` +
      `const tab = document.querySelector('button[data-menu-tab="game"]'); ` +
      `return { hidden: panel ? panel.hidden : null, selected: tab ? tab.getAttribute('aria-selected') : null, ` +
      `modes: [...document.querySelectorAll('button[data-play-mode]')].length }; })()`,
  );
  t.check(
    'вкладка «Игра» открывается сразу после Создателя',
    backToGame.tab === 'game' && gamePanelState.hidden === false && gamePanelState.selected === 'true' && gamePanelState.modes === 3,
    { tab: backToGame.tab, ...gamePanelState },
    { tab: 'game', hidden: false, selected: 'true', modes: 3 },
  );

  // Этап 7Б: окно прогресса (Звания и Кубки / Уровень Пилота / Звёзды и награды).
  const progressUi = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const opened = d.openProgress('stars'); ` +
      `const overlay = document.querySelector('.progression-overlay'); ` +
      `const tabs = document.querySelectorAll('.progression-tab').length; ` +
      `const starChests = document.querySelectorAll('.star-chest').length; ` +
      `const road = document.querySelectorAll('.trophy-reward').length; ` +
      `const stages = document.querySelectorAll('.star-level').length; ` +
      `const starsText = (document.querySelector('.progression-stars-total') || {}).textContent || ''; ` +
      `const visible = overlay ? !overlay.hidden : false; ` +
      `const activeTab = (document.querySelector('.progression-tab.is-selected') || {}).textContent || ''; ` +
      `d.closeProgress(); const closed = overlay ? overlay.hidden : false; ` +
      `return { opened, visible, tabs, starChests, road, stages, starsText, activeTab, closed }; })()`,
  );
  t.check(
    'Меню: окно прогресса 7Б открывается (3 вкладки, 6 уровней, 3 звёздных сундука, Дорога Кубков) и закрывается',
    progressUi.opened === true &&
      progressUi.visible === true &&
      progressUi.tabs === 3 &&
      progressUi.starChests === 3 &&
      progressUi.road === 6 &&
      progressUi.stages === 6 &&
      progressUi.starsText === 'Звёзды Кампании: 0/18' &&
      progressUi.activeTab === 'Звёзды и награды' &&
      progressUi.closed === true,
    progressUi,
    { opened: true, tabs: 3, starChests: 3, road: 6, stages: 6, starsText: 'Звёзды Кампании: 0/18' },
  );

  // --- Этап 7В: кликабельная шапка меню (4 кнопки → подробные окна) ---
  const headerButtons = await r.evaluate(
    `(() => [...document.querySelectorAll('.menu-header-stat')].map((b) => ({ ` +
      `id: b.dataset.headerStat || '', label: (b.querySelector('.menu-header-stat-label') || {}).textContent || '', ` +
      `value: (b.querySelector('.menu-header-stat-value') || {}).textContent || '', ` +
      `haspopup: b.getAttribute('aria-haspopup'), expanded: b.getAttribute('aria-expanded'), ` +
      `tag: b.tagName })))()`,
  );
  const headerState = await r.state();
  const headerMenuSummary = headerState.save;
  t.check(
    'Меню 7В: кликабельная шапка — 4 кнопки (Звание, Пилот, Звёзды, Монеты) с данными 7Б',
    headerButtons.length === 4 &&
      headerButtons.map((b) => b.id).join(',') === 'rank,pilot,stars,coins' &&
      headerButtons.every((b) => b.tag === 'BUTTON' && b.haspopup === 'dialog' && b.expanded === 'false') &&
      headerButtons[0].value === 'Юный Пилот · 0' &&
      headerButtons[1].value === 'Ур. 1/50' &&
      headerButtons[2].value === '0/18 ★' &&
      headerButtons[3].value === String(headerMenuSummary.coins),
    headerButtons,
    { ids: 'rank,pilot,stars,coins', rank: 'Юный Пилот · 0', pilot: 'Ур. 1/50', stars: '0/18 ★' },
  );
  const headerInfoResults = {};
  for (const section of ['rank', 'pilot', 'stars', 'coins']) {
    await r.tapSelector(`.menu-header-stat[data-header-stat="${section}"]`);
    const info = await r.waitFor(
      `подробное окно шапки «${section}»`,
      `(() => { const o = document.querySelector('.header-info-overlay'); ` +
        `if (!o || o.hidden) return null; const s = window.__snakeArenaDebug.state(); ` +
        `return { open: s.headerInfoOpen, active: s.headerInfoSection, title: (document.querySelector('.header-info-title') || {}).textContent || '', ` +
        `expanded: (document.querySelector('.menu-header-stat[data-header-stat="${section}"]') || {}).getAttribute ? ` +
        `document.querySelector('.menu-header-stat[data-header-stat="${section}"]').getAttribute('aria-expanded') : '', ` +
        `ranks: document.querySelectorAll('.header-rank-row').length, road: document.querySelectorAll('.header-road-row').length, ` +
        `pilotLevel: (document.querySelector('.header-info-pilot-level') || {}).textContent || '', ` +
        `pilotBonus: (document.querySelector('.header-info-pilot-bonus') || {}).textContent || '', ` +
        `stars: (document.querySelector('.header-info-stars') || {}).textContent || '', ` +
        `starLevels: document.querySelectorAll('.header-star-level').length, ` +
        `starChests: document.querySelectorAll('.header-star-chest').length, ` +
        `balance: (document.querySelector('.header-info-coins-balance') || {}).textContent || '', ` +
        `prices: [...document.querySelectorAll('.header-info-chest-price')].map((e) => e.textContent || ''), ` +
        `closeButton: !!document.querySelector('.header-info-close') }; })()`,
      (value) => value !== null,
      4000,
      40,
    );
    headerInfoResults[section] = info;
    await r.tapSelector('.header-info-close');
    await r.waitFor(
      `закрытие окна «${section}»`,
      `(() => { const o = document.querySelector('.header-info-overlay'); return !!o && o.hidden && window.__snakeArenaDebug.state().headerInfoOpen === false; })()`,
      (value) => value === true,
      3000,
      40,
    );
  }
  t.check(
    'Меню 7В: окна шапки открываются (звания/Дорога, Пилот, звёзды/сундуки, монеты/цены) и закрываются',
    headerInfoResults.rank.open === true &&
      headerInfoResults.rank.active === 'rank' &&
      headerInfoResults.rank.title === 'Звание и Кубки' &&
      headerInfoResults.rank.expanded === 'true' &&
      headerInfoResults.rank.ranks === 7 &&
      headerInfoResults.rank.road === 6 &&
      headerInfoResults.pilot.title === 'Уровень Пилота' &&
      headerInfoResults.pilot.pilotLevel === 'Пилот Ур. 1/50' &&
      headerInfoResults.pilot.pilotBonus === 'Бонус к монетам: +0%' &&
      headerInfoResults.stars.title === 'Звёзды и награды' &&
      headerInfoResults.stars.stars === 'Звёзды: 0/18' &&
      headerInfoResults.stars.starLevels === 6 &&
      headerInfoResults.stars.starChests === 3 &&
      headerInfoResults.coins.title === 'Монеты и баланс' &&
      headerInfoResults.coins.balance === 'Баланс: 0 монет' &&
      headerInfoResults.coins.prices.length === 2 &&
      headerInfoResults.coins.prices[0].includes('120') &&
      headerInfoResults.coins.prices[1].includes('320') &&
      headerInfoResults.coins.closeButton === true,
    headerInfoResults,
    { rank: '7 званий, 6 наград, aria-expanded=true', pilot: 'Ур. 1/50, +0%', stars: '0/18, 6 уровней, 3 сундука', coins: 'баланс и цены 120/320' },
  );
  await r.tapSelector('.menu-header-stat[data-header-stat="rank"]');
  await r.waitFor(
    'окно шапки открыто перед Esc',
    `(() => { const o = document.querySelector('.header-info-overlay'); return !!o && !o.hidden; })()`,
    (value) => value === true,
    3000,
    40,
  );
  await r.evaluate(
    `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); true`,
  );
  const headerEsc = await r.waitFor(
    'Esc закрывает окно шапки',
    `(() => { const o = document.querySelector('.header-info-overlay'); const b = document.querySelector('.menu-header-stat[data-header-stat="rank"]'); ` +
      `return { hidden: !!o && o.hidden, open: window.__snakeArenaDebug.state().headerInfoOpen, expanded: b ? b.getAttribute('aria-expanded') : null, ` +
      `menuOpen: window.__snakeArenaDebug.state().menuOpen, phase: window.__snakeArenaDebug.state().phase }; })()`,
    (value) => value.hidden === true && value.open === false && value.expanded === 'false',
    3000,
    40,
  );
  t.check(
    'Меню 7В: Esc закрывает окно шапки, aria-expanded сбрасывается, меню остаётся открытым',
    headerEsc.hidden === true && headerEsc.open === false && headerEsc.expanded === 'false' && headerEsc.menuOpen === true && headerEsc.phase === 'menu',
    headerEsc,
    { hidden: true, open: false, expanded: 'false', menuOpen: true, phase: 'menu' },
  );

  // --- Этап 7В: «? Как играть» из меню ---
  await r.tapSelector('.menu-help-button');
  const helpMenu = await r.waitFor(
    'памятка «Как играть» открыта из меню',
    `(() => { const o = document.querySelector('.howto-overlay'); if (!o || o.hidden) return null; ` +
      `const blocks = [...document.querySelectorAll('.howto-block')]; const panel = document.querySelector('.howto-panel'); ` +
      `const r = panel ? panel.getBoundingClientRect() : null; const body = document.querySelector('.howto-body'); ` +
      `const text = blocks.map((b) => b.textContent || '').join(' '); ` +
      `return { title: (document.querySelector('.howto-title') || {}).textContent || '', blocks: blocks.length, ` +
      `topics: blocks.map((b) => b.dataset.topic || ''), scrollable: body ? body.scrollHeight > body.clientHeight : false, ` +
      `inViewport: r ? (r.top >= -1 && r.bottom <= window.innerHeight + 1 && r.left >= -1 && r.right <= window.innerWidth + 1) : false, ` +
      `hasWeapon: text.includes('Квантовый Клинок Всевластия'), hasPity: text.includes('каждый 5-й Золотой'), ` +
      `hasOta: text.includes('OTA') || text.includes('Обновления'), stateOpen: window.__snakeArenaDebug.state().howToPlayOpen }; })()`,
    (value) => value !== null,
    4000,
    40,
  );
  t.check(
    'Меню 7В: «? Как играть» — 8 блоков правил, прокрутка, в экране 390×844',
    helpMenu.title === '? КАК ИГРАТЬ' &&
      helpMenu.blocks === 8 &&
      helpMenu.topics.join(',') === 'controls,loot,evolution,bosses,perks,contracts,garage,updates' &&
      helpMenu.stateOpen === true &&
      helpMenu.inViewport === true &&
      helpMenu.scrollable === true &&
      helpMenu.hasWeapon === true &&
      helpMenu.hasPity === true &&
      helpMenu.hasOta === true,
    helpMenu,
    { title: '? КАК ИГРАТЬ', blocks: 8, inViewport: true, scrollable: true },
  );
  await r.tapSelector('.howto-close');
  const helpMenuClosed = await r.waitFor(
    'закрытие памятки из меню',
    `(() => { const o = document.querySelector('.howto-overlay'); const s = window.__snakeArenaDebug.state(); ` +
      `return { hidden: !!o && o.hidden, open: s.howToPlayOpen, menuOpen: s.menuOpen, phase: s.phase }; })()`,
    (value) => value.hidden === true && value.open === false,
    3000,
    40,
  );
  t.check(
    'Меню 7В: памятка закрывается кнопкой × и возвращает в меню',
    helpMenuClosed.hidden === true && helpMenuClosed.open === false && helpMenuClosed.menuOpen === true && helpMenuClosed.phase === 'menu',
    helpMenuClosed,
    { hidden: true, open: false, menuOpen: true, phase: 'menu' },
  );

  await r.tapSelector('button[data-menu-tab="settings"]');
  const settingsState = await r.waitState('открытие настроек из меню', (state) => state.settingsOpen);
  const settingsOta = await r.evaluate(
    `(() => { const slot = document.querySelector('.settings-overlay .updates-slot'); ` +
      `const button = document.querySelector('.settings-overlay .updates-slot-button'); ` +
      `if (!slot || !button) return null; const r = button.getBoundingClientRect(); ` +
      `return { visible: slot.offsetParent !== null, buttonText: button.textContent.trim(), ` +
      `buttonRect: { x: r.x, y: r.y, width: r.width, height: r.height }, ` +
      `status: (slot.querySelector('.updates-slot-status') || {}).textContent || '' }; })()`,
  );
  t.check(
    'OTA-слот виден в настройках (кнопка «Проверить обновления»)',
    settingsState.updateSlot.present === true &&
      settingsState.updateSlot.visible === true &&
      settingsOta !== null &&
      settingsOta.visible === true &&
      settingsOta.buttonText === 'Проверить обновления',
    { updateSlot: settingsState.updateSlot, settingsOta },
    { present: true, visible: true, buttonText: 'Проверить обновления' },
  );
  await r.tapSelector('.settings-overlay .updates-slot-button');
  const otaAfterClick = await r.waitFor(
    'ручная проверка OTA в настройках: тихий offline',
    `(() => { const status = document.querySelector('.settings-overlay .updates-slot-status'); ` +
      `return status ? status.textContent.trim() : null; })()`,
    (value) => value === 'Нет сети — обновления недоступны',
    4000,
    40,
  );
  t.check(
    'кнопка OTA в настройках отвечает тихим статусом без сети',
    otaAfterClick === 'Нет сети — обновления недоступны',
    otaAfterClick,
    'Нет сети — обновления недоступны',
  );
  await r.tapSelector('.settings-close');
  await r.waitState('закрытие настроек', (state) => !state.settingsOpen);
  t.metric('navigation', { backToGame: backToGame.tab, settingsOtaVisible: settingsOta ? settingsOta.visible : null });
}

async function scenarioMultitouchJoystick(r, t) {
  await r.setViewport(VIEWPORT_PORTRAIT.width, VIEWPORT_PORTRAIT.height);
  await r.openApp('/?skipSplash=1&e2e=1', {
    clearStorage: true,
    width: VIEWPORT_PORTRAIT.width,
    height: VIEWPORT_PORTRAIT.height,
  });
  await installPointerRecorder(r);
  const started = await r.waitState(
    'меню готово перед стартом Classic',
    (state) => state.phase === 'menu' && state.menuOpen,
  );
  t.check('старт из меню (вкладка «Игра»)', started.tab === 'game', started.tab, 'game');
  await startModeFromMenu(r, 'classic', 'classic', { freeze: true });

  const boostRect = await r.waitRect('.boost-button');
  const pauseRect = await r.waitRect('.pause-hud-button');
  t.check(
    'кнопки BOOST и паузы видны в портрете',
    boostRect.width >= 44 &&
      boostRect.height >= 44 &&
      boostRect.cx < VIEWPORT_PORTRAIT.width &&
      boostRect.cy < VIEWPORT_PORTRAIT.height &&
      pauseRect.width >= 44 &&
      pauseRect.height >= 44,
    { boost: boostRect, pause: pauseRect },
    { boost: '>=44x44 в экране', pause: '>=44x44 в экране' },
  );

  const ax = 110;
  const ay = 560;
  const bx = 160;
  const by = 520;
  const expectedAngle = Math.atan2(by - ay, bx - ax);
  const vectorLength = Math.hypot(bx - ax, by - ay);
  const expectedKnobX = ax + ((bx - ax) * 56) / vectorLength;
  const expectedKnobY = ay + ((by - ay) * 56) / vectorLength;
  const t1 = r.touchSeq++;
  await r.touchStart(t1, ax, ay);
  let state = await r.state();
  t.check(
    'touch1: джойстик появился под пальцем, управление ещё не активно',
    state.joystick.active === true &&
      Math.abs(state.joystick.originX - ax) < 0.01 &&
      Math.abs(state.joystick.originY - ay) < 0.01 &&
      state.steer === false &&
      state.steerAngle === null,
    { joystick: state.joystick, steer: state.steer, steerAngle: state.steerAngle },
    { active: true, origin: [ax, ay], steer: false, steerAngle: null },
  );
  await r.touchMove(t1, bx, by);
  state = await r.state();
  const angleJoystick = state.steerAngle;
  t.check(
    'touch1 move: курс по вектору от origin',
    state.steer === true &&
      angleJoystick !== null &&
      Math.abs(angleDiff(angleJoystick, expectedAngle)) < 1e-6 &&
      state.joystick.active === true &&
      Math.abs(state.joystick.strength - 1) < 1e-6 &&
      Math.abs(state.joystick.knobX - expectedKnobX) < 0.01 &&
      Math.abs(state.joystick.knobY - expectedKnobY) < 0.01,
    {
      steer: state.steer,
      steerAngle: angleJoystick,
      expected: expectedAngle,
      diff: angleJoystick === null ? null : Math.abs(angleDiff(angleJoystick, expectedAngle)),
      joystick: state.joystick,
      expectedKnob: { x: round(expectedKnobX, 2), y: round(expectedKnobY, 2) },
    },
    { steerAngle: round(expectedAngle, 6), joystickActive: true, strength: 1, knobClampedToRadius: 56 },
  );
  const turnCheck = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const before = d.state(); d.advance(0.3); ` +
      `const after = d.state(); return { beforeAngle: before.player.angle, afterAngle: after.player.angle, ` +
      `beforeSteerAngle: before.steerAngle, afterSteerAngle: after.steerAngle, steer: after.steer }; })()`,
  );
  t.check(
    'курс змейки меняется в сторону вектора джойстика',
    turnCheck.steer === true &&
      turnCheck.afterSteerAngle !== null &&
      Math.abs(angleDiff(turnCheck.afterSteerAngle, expectedAngle)) < 1e-6 &&
      Math.abs(angleDiff(turnCheck.afterAngle, turnCheck.beforeAngle)) > 0.05 &&
      Math.abs(angleDiff(turnCheck.afterAngle, expectedAngle)) <=
        Math.abs(angleDiff(turnCheck.beforeAngle, expectedAngle)) + 1e-6,
    turnCheck,
    { steerAngle: round(expectedAngle, 6), angleChanged: true, closerToVector: true },
  );

  const t2 = r.touchSeq++;
  await r.touchStart(t2, boostRect.cx, boostRect.cy);
  state = await r.state();
  t.check(
    'touch2 BOOST: boostActive=true, курс и джойстик не изменились',
    state.activePointers === 2 &&
      state.boostActive === true &&
      state.boostInput === true &&
      state.steer === true &&
      state.steerAngle !== null &&
      Math.abs(angleDiff(state.steerAngle, angleJoystick)) < 1e-9 &&
      Math.abs(state.joystick.originX - ax) < 0.01 &&
      Math.abs(state.joystick.originY - ay) < 0.01 &&
      state.joystick.active === true,
    {
      activePointers: state.activePointers,
      boostActive: state.boostActive,
      steerAngle: state.steerAngle,
      joystick: state.joystick,
    },
    { activePointers: 2, boostActive: true, steerAngle: round(angleJoystick, 6), origin: [ax, ay] },
  );
  const pointerLog1 = await getPointerLog(r);
  const downs1 = pointerLog1.filter((entry) => entry.type === 'pointerdown' && entry.pointerType === 'touch');
  const boostDown = downs1.find((entry) => entry.target.includes('boost'));
  const canvasDown = downs1.find((entry) => entry.target.includes('game-canvas'));
  t.check(
    'Pointer Events получили разные pointerId для touch1 и touch2',
    Boolean(boostDown) &&
      Boolean(canvasDown) &&
      boostDown.pointerId !== canvasDown.pointerId &&
      downs1.length >= 2,
    downs1,
    { distinctPointerIds: true, pointerType: 'touch' },
  );

  await r.touchMove(t2, 180, 180);
  state = await r.state();
  t.check(
    'движение пальца на BOOST не меняет курс',
    state.boostActive === true &&
      state.steer === true &&
      state.steerAngle !== null &&
      Math.abs(angleDiff(state.steerAngle, angleJoystick)) < 1e-9 &&
      Math.abs(state.joystick.originX - ax) < 0.01 &&
      Math.abs(state.joystick.originY - ay) < 0.01,
    { boostActive: state.boostActive, steerAngle: state.steerAngle, joystick: state.joystick },
    { boostActive: true, steerAngle: round(angleJoystick, 6), origin: [ax, ay] },
  );
  await r.touchEnd(t2, 180, 180);
  state = await r.state();
  t.check(
    'release touch2: boostActive=false, джойстик touch1 активен, курс не сброшен',
    state.boostActive === false &&
      state.activePointers === 1 &&
      state.steer === true &&
      state.steerAngle !== null &&
      Math.abs(angleDiff(state.steerAngle, angleJoystick)) < 1e-9 &&
      state.joystick.active === true &&
      Math.abs(state.joystick.originX - ax) < 0.01 &&
      Math.abs(state.joystick.originY - ay) < 0.01,
    {
      boostActive: state.boostActive,
      activePointers: state.activePointers,
      steer: state.steer,
      steerAngle: state.steerAngle,
      joystick: state.joystick,
    },
    { boostActive: false, activePointers: 1, steer: true, steerAngle: round(angleJoystick, 6) },
  );

  const tHud = r.touchSeq++;
  await r.touchStart(tHud, 60, 40);
  state = await r.state();
  t.check(
    'второй палец в HUD-зоне поля даёт буст и не меняет курс джойстика',
    state.activePointers === 2 &&
      state.boostActive === true &&
      state.steer === true &&
      state.steerAngle !== null &&
      Math.abs(angleDiff(state.steerAngle, angleJoystick)) < 1e-9 &&
      Math.abs(state.joystick.originX - ax) < 0.01 &&
      Math.abs(state.joystick.originY - ay) < 0.01,
    { activePointers: state.activePointers, boostActive: state.boostActive, steerAngle: state.steerAngle, joystick: state.joystick },
    { activePointers: 2, boostActive: true, steerAngle: round(angleJoystick, 6) },
  );
  await r.touchEnd(tHud, 60, 40);
  state = await r.state();
  t.check(
    'отпускание второго пальца в HUD-зоне не меняет курс',
    state.activePointers === 1 &&
      state.boostActive === false &&
      state.steer === true &&
      state.steerAngle !== null &&
      Math.abs(angleDiff(state.steerAngle, angleJoystick)) < 1e-9,
    { activePointers: state.activePointers, boostActive: state.boostActive, steerAngle: state.steerAngle },
    { activePointers: 1, boostActive: false, steerAngle: round(angleJoystick, 6) },
  );

  const cornerAngle = Math.atan2(0 - VIEWPORT_PORTRAIT.height / 2, 0 - VIEWPORT_PORTRAIT.width / 2);
  const tPause = r.touchSeq++;
  await r.touchStart(tPause, pauseRect.cx, pauseRect.cy);
  state = await r.state();
  t.check(
    'нажатие кнопки паузы не меняет курс джойстика (нет поворота в угол/кнопку)',
    state.phase === 'game' &&
      state.activePointers === 2 &&
      state.steer === true &&
      state.steerAngle !== null &&
      Math.abs(angleDiff(state.steerAngle, angleJoystick)) < 1e-9 &&
      Math.abs(angleDiff(state.steerAngle, cornerAngle)) > 0.2 &&
      Math.abs(state.joystick.originX - ax) < 0.01 &&
      Math.abs(state.joystick.originY - ay) < 0.01,
    { phase: state.phase, activePointers: state.activePointers, steerAngle: state.steerAngle, cornerAngle, joystickOrigin: [state.joystick.originX, state.joystick.originY] },
    { phase: 'game', steerAngle: round(angleJoystick, 6), cornerAngleDiff: '>0.2' },
  );
  const pauseLog = await getPointerLog(r);
  const pauseDowns = pauseLog.filter(
    (entry) => entry.type === 'pointerdown' && entry.pointerType === 'touch' && entry.target.includes('pause-hud'),
  );
  const pausePointerId = pauseDowns.length ? pauseDowns[pauseDowns.length - 1].pointerId : null;
  t.check('найден pointerId UI-указателя кнопки паузы', pausePointerId !== null, pauseDowns, 'pointerdown с целью pause-hud-button');
  const uiCancel = await r.evaluate(
    `(() => { const btn = document.querySelector('.pause-hud-button'); const rect = btn.getBoundingClientRect(); ` +
      `btn.dispatchEvent(new PointerEvent('pointercancel', { pointerId: ${JSON.stringify(pausePointerId)}, ` +
      `pointerType: 'touch', clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2, bubbles: true, cancelable: true })); ` +
      `return window.__snakeArenaDebug.state(); })()`,
  );
  t.check(
    'отпускание UI-указателя паузы не меняет курс джойстика и не открывает паузу',
    uiCancel.phase === 'game' &&
      uiCancel.pauseOpen === false &&
      uiCancel.activePointers === 1 &&
      uiCancel.steer === true &&
      uiCancel.steerAngle !== null &&
      Math.abs(angleDiff(uiCancel.steerAngle, angleJoystick)) < 1e-9 &&
      Math.abs(uiCancel.joystick.originX - ax) < 0.01 &&
      Math.abs(uiCancel.joystick.originY - ay) < 0.01,
    { phase: uiCancel.phase, pauseOpen: uiCancel.pauseOpen, activePointers: uiCancel.activePointers, steerAngle: uiCancel.steerAngle, joystick: uiCancel.joystick },
    { phase: 'game', pauseOpen: false, activePointers: 1, steerAngle: round(angleJoystick, 6) },
  );
  await r.touchCancelAll();
  const afterCancel = await r.state();
  t.check(
    'touchCancel очищает оставшиеся касания, игра продолжается',
    afterCancel.phase === 'game' &&
      afterCancel.activePointers === 0 &&
      afterCancel.steer === false &&
      afterCancel.boostActive === false,
    { phase: afterCancel.phase, activePointers: afterCancel.activePointers, steer: afterCancel.steer, boostActive: afterCancel.boostActive },
    { phase: 'game', activePointers: 0, steer: false, boostActive: false },
  );

  await r.tapSelector('.pause-hud-button');
  const paused = await r.waitState('пауза по кнопке HUD', (s) => s.phase === 'pause' && s.pauseOpen);
  const pauseOverlay = await r.evaluate(
    `(() => { const overlay = document.querySelector('.pause-overlay'); const title = document.querySelector('.pause-title'); ` +
      `return { hidden: overlay ? overlay.hidden : null, title: title ? title.textContent : null }; })()`,
  );
  t.check(
    'кнопка паузы открывает оверлей «ПАУЗА» и сбрасывает ввод',
    pauseOverlay.hidden === false &&
      pauseOverlay.title === 'ПАУЗА' &&
      paused.activePointers === 0 &&
      paused.steer === false &&
      paused.steerAngle === null &&
      paused.boostActive === false,
    { overlay: pauseOverlay, activePointers: paused.activePointers, steer: paused.steer, steerAngle: paused.steerAngle, boostActive: paused.boostActive },
    { hidden: false, title: 'ПАУЗА', activePointers: 0, steer: false, steerAngle: null, boostActive: false },
  );

  await r.tapSelector('.pause-overlay button[data-action="resume"]');
  await r.waitState('возврат в игру после паузы', (s) => s.phase === 'game' && !s.pauseOpen);

  const tRelease = r.touchSeq++;
  await r.touchStart(tRelease, 120, 600);
  await r.touchMove(tRelease, 120, 540);
  state = await r.state();
  const releaseAngle = state.steerAngle;
  t.check(
    'после resume новый джойстик ведёт курс вверх',
    state.steer === true && releaseAngle !== null && Math.abs(angleDiff(releaseAngle, -Math.PI / 2)) < 1e-6,
    { steer: state.steer, steerAngle: releaseAngle, expected: -Math.PI / 2 },
    { steerAngle: round(-Math.PI / 2, 6) },
  );
  await r.touchEnd(tRelease, 120, 540);
  const releaseResult = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const before = d.state(); d.advance(0.5); const after = d.state(); ` +
      `return { before: { angle: before.player.angle, steer: before.steer, steerAngle: before.steerAngle, activePointers: before.activePointers, joystick: before.joystick.active }, ` +
      `after: { angle: after.player.angle, steer: after.steer, steerAngle: after.steerAngle, activePointers: after.activePointers, joystick: after.joystick.active } }; })()`,
  );
  t.check(
    'release touch1: управление отпущено, нет поворота в угол экрана',
    releaseResult.before.steer === false &&
      releaseResult.before.steerAngle === null &&
      releaseResult.before.activePointers === 0 &&
      releaseResult.before.joystick === false &&
      releaseResult.after.steer === false &&
      releaseResult.after.steerAngle === null &&
      Math.abs(angleDiff(releaseResult.after.angle, releaseResult.before.angle)) < 0.03,
    releaseResult,
    { steer: false, steerAngle: null, activePointers: 0, headingDrift: '<0.03 рад' },
  );

  const fullLog = await getPointerLog(r);
  const downIds = [...new Set(fullLog.filter((entry) => entry.type === 'pointerdown').map((entry) => entry.pointerId))];
  t.check('все касания получили разные pointerId', downIds.length >= 4, downIds, '>=4 уникальных pointerId');
  t.metric('multitouch', {
    joystickAngle: round(angleJoystick, 4),
    expectedAngle: round(expectedAngle, 4),
    boostPointerId: boostDown ? boostDown.pointerId : null,
    canvasPointerId: canvasDown ? canvasDown.pointerId : null,
    pointerIds: downIds,
    releaseAngle: round(releaseAngle, 4),
    headingAfterRelease: round(releaseResult.after.angle, 4),
    headingDrift: round(Math.abs(angleDiff(releaseResult.after.angle, releaseResult.before.angle)), 5),
    cornerAngle: round(cornerAngle, 4),
  });
}

async function scenarioFollow(r, t) {
  await r.setViewport(VIEWPORT_PORTRAIT.width, VIEWPORT_PORTRAIT.height);
  await r.openApp('/?skipSplash=1&e2e=1', {
    clearStorage: true,
    width: VIEWPORT_PORTRAIT.width,
    height: VIEWPORT_PORTRAIT.height,
  });
  await installPointerRecorder(r);
  await startModeFromMenu(r, 'classic', 'classic', { freeze: true });
  const boostRect = await r.waitRect('.boost-button');

  await r.tapSelector('.pause-hud-button');
  await r.waitState('пауза перед сменой режима', (state) => state.phase === 'pause' && state.pauseOpen);
  await r.tapSelector('.pause-overlay button[data-control-mode="follow"]');
  const followState = await r.waitState(
    'переключение на «Тык и полёт»',
    (state) => state.touchMode === 'follow' && state.save.settings.controlMode === 'follow',
  );
  t.check(
    'режим «Тык и полёт» включается из паузы и сохраняется',
    followState.touchMode === 'follow' && followState.save.settings.controlMode === 'follow',
    { touchMode: followState.touchMode, saved: followState.save.settings.controlMode },
    { touchMode: 'follow', saved: 'follow' },
  );
  await r.tapSelector('.pause-overlay button[data-action="resume"]');
  await r.waitState('возврат в игру в режиме follow', (state) => state.phase === 'game' && !state.pauseOpen);

  const layout = await r.layoutInfo();
  const cx = layout.innerWidth / 2;
  const cy = layout.innerHeight / 2;
  const p1 = { x: 310, y: 250 };
  const expected1 = Math.atan2(p1.y - cy, p1.x - cx);
  const t1 = r.touchSeq++;
  await r.touchStart(t1, p1.x, p1.y);
  let state = await r.state();
  const angle1 = state.steerAngle;
  t.check(
    'тап в точке: курс ≈ atan2(y-cy, x-cx) от центра экрана',
    state.steer === true &&
      angle1 !== null &&
      Math.abs(angleDiff(angle1, expected1)) < 1e-6 &&
      state.joystick.active === false &&
      state.activePointers === 1,
    { steer: state.steer, angle: angle1, expected: expected1, diff: angle1 === null ? null : Math.abs(angleDiff(angle1, expected1)), center: [cx, cy], joystick: state.joystick.active },
    { angle: round(expected1, 6), joystickActive: false, activePointers: 1 },
  );

  const t2 = r.touchSeq++;
  await r.touchStart(t2, boostRect.cx, boostRect.cy);
  state = await r.state();
  t.check(
    'второй палец BOOST в follow: boostActive=true, курс не изменился',
    state.boostActive === true &&
      state.activePointers === 2 &&
      state.steer === true &&
      state.steerAngle !== null &&
      Math.abs(angleDiff(state.steerAngle, angle1)) < 1e-9,
    { boostActive: state.boostActive, activePointers: state.activePointers, angle: state.steerAngle },
    { boostActive: true, activePointers: 2, angle: round(angle1, 6) },
  );
  const log1 = await getPointerLog(r);
  const followDowns = log1.filter((entry) => entry.type === 'pointerdown' && entry.pointerType === 'touch');
  const boostDown = followDowns.find((entry) => entry.target.includes('boost'));
  const canvasDown = followDowns.find((entry) => entry.target.includes('game-canvas'));
  t.check(
    'Pointer Events follow: разные pointerId у поля и BOOST',
    Boolean(boostDown) && Boolean(canvasDown) && boostDown.pointerId !== canvasDown.pointerId,
    followDowns,
    { distinctPointerIds: true },
  );
  await r.touchEnd(t2, boostRect.cx, boostRect.cy);
  state = await r.state();
  t.check(
    'отпускание BOOST в follow не сбрасывает курс и оставляет палец управления',
    state.boostActive === false &&
      state.activePointers === 1 &&
      state.steer === true &&
      state.steerAngle !== null &&
      Math.abs(angleDiff(state.steerAngle, angle1)) < 1e-9,
    { boostActive: state.boostActive, activePointers: state.activePointers, angle: state.steerAngle },
    { boostActive: false, activePointers: 1, angle: round(angle1, 6) },
  );
  await r.touchEnd(t1, p1.x, p1.y);
  state = await r.state();
  t.check(
    'отпускание пальца в follow сохраняет курс',
    state.activePointers === 0 &&
      state.steer === true &&
      state.steerAngle !== null &&
      Math.abs(angleDiff(state.steerAngle, angle1)) < 1e-9,
    { activePointers: state.activePointers, steer: state.steer, angle: state.steerAngle },
    { activePointers: 0, steer: true, angle: round(angle1, 6) },
  );

  const indicator = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const canvas = document.querySelector('.game-canvas'); ` +
      `const w = window.innerWidth, h = window.innerHeight; const tx = 90, ty = 700; ` +
      `const expected = Math.atan2(ty - h / 2, tx - w / 2); ` +
      `const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, { pointerId: 7777, ` +
      `pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true })); ` +
      `fire('pointerdown', tx, ty); const s0 = d.state(); d.advance(0.25); const s1 = d.state(); ` +
      `d.advance(0.11); const s2 = d.state(); fire('pointerup', tx, ty); ` +
      `return { expected, s0: { angle: s0.steerAngle, ind: s0.followIndicator, steer: s0.steer }, ` +
      `s1: { angle: s1.steerAngle, ind: s1.followIndicator, steer: s1.steer }, ` +
      `s2: { angle: s2.steerAngle, ind: s2.followIndicator, steer: s2.steer } }; })()`,
  );
  t.check(
    'индикатор follow стартует с 0.35 с, через 0.25 с ещё активен, через 0.36 с гаснет; курс сохраняется',
    indicator.s0.steer === true &&
      Math.abs(angleDiff(indicator.s0.angle, indicator.expected)) < 1e-6 &&
      indicator.s0.ind.active === true &&
      Math.abs(indicator.s0.ind.remaining - 0.35) < 1e-6 &&
      indicator.s1.steer === true &&
      indicator.s1.ind.active === true &&
      Math.abs(indicator.s1.ind.remaining - 0.1) < 0.002 &&
      Math.abs(angleDiff(indicator.s1.angle, indicator.expected)) < 1e-6 &&
      indicator.s2.steer === true &&
      indicator.s2.ind.active === false &&
      indicator.s2.ind.remaining === 0 &&
      Math.abs(angleDiff(indicator.s2.angle, indicator.expected)) < 1e-6,
    {
      expected: round(indicator.expected, 6),
      start: { active: indicator.s0.ind.active, remaining: round(indicator.s0.ind.remaining, 4), angle: round(indicator.s0.angle, 6) },
      at250ms: { active: indicator.s1.ind.active, remaining: round(indicator.s1.ind.remaining, 4), angle: round(indicator.s1.angle, 6) },
      at360ms: { active: indicator.s2.ind.active, remaining: indicator.s2.ind.remaining, angle: round(indicator.s2.angle, 6) },
    },
    { remainingStart: 0.35, remainingAt250ms: 0.1, activeAt250ms: true, activeAt360ms: false, coursePreserved: true },
  );

  const p2 = { x: 120, y: 650 };
  const expected2 = Math.atan2(p2.y - cy, p2.x - cx);
  const t3 = r.touchSeq++;
  await r.touchStart(t3, p2.x, p2.y);
  state = await r.state();
  const angle2 = state.steerAngle;
  t.check(
    'повторный тап в другую точку обновляет курс по центру',
    state.steer === true && angle2 !== null && Math.abs(angleDiff(angle2, expected2)) < 1e-6,
    { angle: angle2, expected: expected2, diff: angle2 === null ? null : Math.abs(angleDiff(angle2, expected2)) },
    { angle: round(expected2, 6) },
  );
  const t4 = r.touchSeq++;
  await r.touchStart(t4, boostRect.cx, boostRect.cy);
  state = await r.state();
  t.check(
    'перед отменой: удерживаются два указателя (steer + boost)',
    state.activePointers === 2 && state.boostActive === true && state.steerAngle !== null && Math.abs(angleDiff(state.steerAngle, angle2)) < 1e-9,
    { activePointers: state.activePointers, boostActive: state.boostActive, angle: state.steerAngle },
    { activePointers: 2, boostActive: true, angle: round(angle2, 6) },
  );
  const log2 = await getPointerLog(r);
  const boostDowns2 = log2.filter((entry) => entry.type === 'pointerdown' && entry.pointerType === 'touch' && entry.target.includes('boost'));
  const boostPointerId = boostDowns2.length ? boostDowns2[boostDowns2.length - 1].pointerId : null;
  t.check('найден pointerId пальца BOOST для отмены', boostPointerId !== null, boostPointerId, 'number');
  const cancelState = await r.evaluate(
    `(() => { const id = ${JSON.stringify(boostPointerId)}; const btn = document.querySelector('.boost-button'); ` +
      `const rect = btn.getBoundingClientRect(); ` +
      `btn.dispatchEvent(new PointerEvent('pointercancel', { pointerId: id, pointerType: 'touch', ` +
      `clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2, bubbles: true, cancelable: true })); ` +
      `return window.__snakeArenaDebug.state(); })()`,
  );
  t.check(
    'pointercancel BOOST очищает только свой pointerId (steer и курс живы)',
    cancelState.activePointers === 1 &&
      cancelState.boostActive === false &&
      cancelState.steer === true &&
      cancelState.steerAngle !== null &&
      Math.abs(angleDiff(cancelState.steerAngle, angle2)) < 1e-9,
    { activePointers: cancelState.activePointers, boostActive: cancelState.boostActive, steer: cancelState.steer, angle: cancelState.steerAngle },
    { activePointers: 1, boostActive: false, steer: true, angle: round(angle2, 6) },
  );
  const logAfterCancel = await getPointerLog(r);
  const cancelEvents = logAfterCancel.filter((entry) => entry.type === 'pointercancel');
  t.check(
    'событие pointercancel дошло до DOM только для BOOST-указателя',
    cancelEvents.length === 1 && cancelEvents[0].pointerId === boostPointerId && cancelEvents[0].target.includes('boost'),
    cancelEvents,
    { pointerId: boostPointerId, target: 'boost-button' },
  );
  await r.touchEnd(t4, boostRect.cx, boostRect.cy);
  await r.touchEnd(t3, p2.x, p2.y);
  state = await r.state();
  t.check(
    'после отпусканий follow-курс сохраняется, активных указателей нет',
    state.activePointers === 0 &&
      state.boostActive === false &&
      state.steer === true &&
      state.steerAngle !== null &&
      Math.abs(angleDiff(state.steerAngle, angle2)) < 1e-9,
    { activePointers: state.activePointers, boostActive: state.boostActive, steer: state.steer, angle: state.steerAngle },
    { activePointers: 0, boostActive: false, steer: true, angle: round(angle2, 6) },
  );

  t.metric('follow', {
    touchMode: 'follow',
    center: [cx, cy],
    tap: { point: [p1.x, p1.y], angle: round(angle1, 4), expected: round(expected1, 4) },
    boostSteerPointerIds: { steer: canvasDown ? canvasDown.pointerId : null, boost: boostDown ? boostDown.pointerId : null },
    indicator: {
      remainingStart: round(indicator.s0.ind.remaining, 4),
      remainingAt250ms: round(indicator.s1.ind.remaining, 4),
      activeAt250ms: indicator.s1.ind.active,
      activeAt360ms: indicator.s2.ind.active,
    },
    secondTap: { point: [p2.x, p2.y], angle: round(angle2, 4), expected: round(expected2, 4) },
    cancel: { boostPointerId, activeAfter: cancelState.activePointers, boostAfter: cancelState.boostActive, steerAngleAfter: round(cancelState.steerAngle, 4) },
  });
}

async function scenarioPauseRestart(r, t) {
  await r.setViewport(VIEWPORT_PORTRAIT.width, VIEWPORT_PORTRAIT.height);
  await r.openApp('/?skipSplash=1&e2e=1', {
    clearStorage: true,
    width: VIEWPORT_PORTRAIT.width,
    height: VIEWPORT_PORTRAIT.height,
  });
  const started = await startModeFromMenu(r, 'classic', 'classic');
  const initialRunId = started.runId;
  t.check('Classic стартует, runId активного забега есть', initialRunId !== null, initialRunId, 'string');

  await r.tapSelector('.pause-hud-button');
  const paused = await r.waitState('пауза по кнопке HUD', (state) => state.phase === 'pause' && state.pauseOpen);
  const pauseDom = await r.evaluate(
    `(() => { const overlay = document.querySelector('.pause-overlay'); const title = document.querySelector('.pause-title'); ` +
      `return { hidden: overlay ? overlay.hidden : null, title: title ? title.textContent : null, ` +
      `resume: (document.querySelector('.pause-overlay button[data-action="resume"]') || {}).textContent || null }; })()`,
  );
  t.check(
    'оверлей паузы открыт («ПАУЗА», кнопка «Продолжить»)',
    paused.phase === 'pause' &&
      paused.paused === true &&
      pauseDom.hidden === false &&
      pauseDom.title === 'ПАУЗА' &&
      pauseDom.resume === 'Продолжить',
    { phase: paused.phase, paused: paused.paused, dom: pauseDom },
    { phase: 'pause', paused: true, hidden: false, title: 'ПАУЗА', resume: 'Продолжить' },
  );
  const pauseTime1 = paused.worldTime;
  const pauseX = paused.player.x;
  const pauseY = paused.player.y;
  await sleep(320);
  const pauseStill = await r.state();
  t.check(
    'на паузе мир не движется (worldTime за 0.3 с не меняется)',
    pauseStill.worldTime === pauseTime1 &&
      pauseStill.player.x === pauseX &&
      pauseStill.player.y === pauseY &&
      pauseStill.phase === 'pause',
    { worldTimeBefore: pauseTime1, worldTimeAfter: pauseStill.worldTime, dt: round(pauseStill.worldTime - pauseTime1, 6), playerMoved: pauseStill.player.x !== pauseX || pauseStill.player.y !== pauseY },
    { dt: 0, playerMoved: false },
  );

  // --- Этап 7В: «? Как играть» из паузы ---
  await r.tapSelector('.pause-overlay button[data-action="help"]');
  const pauseHelp = await r.waitFor(
    'памятка «Как играть» из паузы',
    `(() => { const o = document.querySelector('.howto-overlay'); if (!o || o.hidden) return null; ` +
      `const s = window.__snakeArenaDebug.state(); return { blocks: document.querySelectorAll('.howto-block').length, ` +
      `open: s.howToPlayOpen, pauseOpen: s.pauseOpen, phase: s.phase, pauseHidden: document.querySelector('.pause-overlay').hidden, ` +
      `worldTime: s.worldTime }; })()`,
    (value) => value !== null && value.open === true,
    4000,
    40,
  );
  t.check(
    'Пауза 7В: «? Как играть» открывается поверх паузы, мир остаётся на паузе',
    pauseHelp.blocks === 8 && pauseHelp.open === true && pauseHelp.pauseOpen === true && pauseHelp.phase === 'pause' &&
      pauseHelp.pauseHidden === false && pauseHelp.worldTime === pauseStill.worldTime,
    pauseHelp,
    { blocks: 8, open: true, pauseOpen: true, phase: 'pause' },
  );
  await r.tapSelector('.howto-close');
  const pauseHelpClosed = await r.waitFor(
    'закрытие памятки возвращает в паузу',
    `(() => { const o = document.querySelector('.howto-overlay'); const s = window.__snakeArenaDebug.state(); ` +
      `return { hidden: !!o && o.hidden, open: s.howToPlayOpen, pauseOpen: s.pauseOpen, phase: s.phase, ` +
      `worldTime: s.worldTime, pauseHidden: document.querySelector('.pause-overlay').hidden }; })()`,
    (value) => value.hidden === true && value.open === false,
    3000,
    40,
  );
  t.check(
    'Пауза 7В: после закрытия памятки пауза и её оверлей сохранены (worldTime не изменился)',
    pauseHelpClosed.hidden === true && pauseHelpClosed.open === false && pauseHelpClosed.pauseOpen === true &&
      pauseHelpClosed.phase === 'pause' && pauseHelpClosed.pauseHidden === false &&
      pauseHelpClosed.worldTime === pauseStill.worldTime,
    pauseHelpClosed,
    { hidden: true, open: false, pauseOpen: true, phase: 'pause' },
  );

  const backdropHit = await r.evaluate(
    `(() => { const overlay = document.querySelector('.pause-overlay'); const panel = document.querySelector('.pause-panel'); ` +
      `const el = document.elementFromPoint(10, 10); ` +
      `return { inPanel: panel ? panel.contains(el) : null, targetIsOverlay: el === overlay, ` +
      `tag: el ? el.tagName : null, className: el && typeof el.className === 'string' ? el.className : '', ` +
      `overlayHidden: overlay ? overlay.hidden : null }; })()`,
  );
  t.check(
    'пауза: точка (10,10) вне .pause-panel приходится на фон оверлея',
    backdropHit.targetIsOverlay === true &&
      backdropHit.inPanel === false &&
      backdropHit.overlayHidden === false,
    backdropHit,
    { targetIsOverlay: true, inPanel: false, overlayHidden: false },
  );
  await r.tapAt(10, 10);
  const backdropResumed = await r.waitState(
    'тап по фону паузы возобновляет игру',
    (state) => state.phase === 'game' && state.paused === false && !state.pauseOpen,
  );
  const backdropHud = await r.evaluate(
    `(() => { const overlay = document.querySelector('.pause-overlay'); const pause = document.querySelector('.pause-hud-button'); ` +
      `const boost = document.querySelector('.boost-button'); return { overlayHidden: overlay ? overlay.hidden : null, ` +
      `pauseHidden: pause ? pause.hidden : null, boostHidden: boost ? boost.hidden : null }; })()`,
  );
  t.check(
    'тап по фону паузы: phase=game, pauseOpen=false, HUD-кнопки паузы и BOOST вернулись',
    backdropResumed.phase === 'game' &&
      backdropResumed.paused === false &&
      backdropResumed.pauseOpen === false &&
      backdropHud.overlayHidden === true &&
      backdropHud.pauseHidden === false &&
      backdropHud.boostHidden === false,
    {
      phase: backdropResumed.phase,
      paused: backdropResumed.paused,
      pauseOpen: backdropResumed.pauseOpen,
      overlayHidden: backdropHud.overlayHidden,
      pauseHidden: backdropHud.pauseHidden,
      boostHidden: backdropHud.boostHidden,
    },
    { phase: 'game', paused: false, pauseOpen: false, overlayHidden: true, pauseHidden: false, boostHidden: false },
  );
  const backdropGrowth = await r.evaluate(
    `(() => new Promise((resolve) => { const d = window.__snakeArenaDebug; const started = performance.now(); ` +
      `const t0 = d.state().worldTime; setTimeout(() => { const s = d.state(); ` +
      `resolve({ phase: s.phase, pauseOpen: s.pauseOpen, worldTimeBefore: t0, worldTimeAfter: s.worldTime, ` +
      `dt: s.worldTime - t0, elapsedMs: performance.now() - started }); }, 300); }))()`,
  );
  const backdropDelta = backdropGrowth.dt;
  t.check(
    'после тапа по фону worldTime растёт (~0.3 с за 300 мс)',
    backdropGrowth.phase === 'game' &&
      backdropGrowth.pauseOpen === false &&
      backdropDelta > 0.15 &&
      backdropDelta < 0.55,
    {
      phase: backdropGrowth.phase,
      pauseOpen: backdropGrowth.pauseOpen,
      worldTimeBefore: backdropGrowth.worldTimeBefore,
      worldTimeAfter: backdropGrowth.worldTimeAfter,
      dt: round(backdropDelta, 4),
      elapsedMs: round(backdropGrowth.elapsedMs, 1),
    },
    { dt: '≈0.3 (0.15..0.55) за 300 мс' },
  );

  await r.tapSelector('.pause-hud-button');
  await r.waitState('повторная пауза перед «Продолжить»', (state) => state.phase === 'pause' && state.pauseOpen);
  await r.tapSelector('.pause-overlay button[data-action="resume"]');
  const resumed = await r.waitState('«Продолжить» возвращает в игру', (state) => state.phase === 'game' && !state.pauseOpen);
  const resumeTime = resumed.worldTime;
  await sleep(280);
  const moving = await r.state();
  t.check(
    'после «Продолжить» мир снова движется',
    moving.phase === 'game' && moving.worldTime > resumeTime + 0.05,
    { phase: moving.phase, worldTimeBefore: resumeTime, worldTimeAfter: moving.worldTime, dt: round(moving.worldTime - resumeTime, 4) },
    { paused: false, dt: '>0.05' },
  );

  await freezeLoop(r);
  const collect = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const before = d.state(); ` +
      `const spawned = d.spawnCoinsAhead(30, 0.5); d.advance(1.0); d.openPause(); const after = d.state(); ` +
      `return { spawned, before: { coins: before.coins, collected: before.coinsCollected, runs: before.save.stats.runs, ` +
      `runId: before.runId, worldTime: before.worldTime }, after: { coins: after.coins, collected: after.coinsCollected, ` +
      `runs: after.save.stats.runs, runId: after.runId, lastRunId: after.save.lastRunId, phase: after.phase, ` +
      `pauseOpen: after.pauseOpen, worldTime: after.worldTime } }; })()`,
  );
  const collectedDelta = collect.after.collected - collect.before.collected;
  const coinDelta = collect.after.coins - collect.before.coins;
  t.check(
    'перед «Заново» монеты собраны реальными сигналами (30 шт.)',
    collect.spawned === 30 && collectedDelta === 30 && coinDelta === 30 && collect.after.phase === 'pause' && collect.after.pauseOpen,
    { spawned: collect.spawned, coinsDelta: coinDelta, collectedDelta, phase: collect.after.phase },
    { spawned: 30, coinsDelta: 30, collectedDelta: 30, phase: 'pause' },
  );

  const oldRunId = collect.after.runId;
  const runsBeforeRestart = collect.after.runs;
  await r.tapSelector('.pause-overlay button[data-action="restart"]');
  const afterRestart = await r.waitState(
    '«Заново» создаёт новый забег',
    (state) =>
      state.phase === 'game' &&
      !state.pauseOpen &&
      state.runId !== null &&
      state.runId !== oldRunId &&
      state.save.lastRunId === oldRunId,
  );
  const rewardDelta = (afterRestart.coins - collect.after.coins) - (afterRestart.coinsCollected - collect.after.collected);
  t.check(
    '«Заново»: новый runId, монеты/статистика не удваиваются',
    afterRestart.runId !== oldRunId &&
      afterRestart.save.lastRunId === oldRunId &&
      afterRestart.save.stats.runs === runsBeforeRestart + 1 &&
      rewardDelta === 0 &&
      afterRestart.coins >= collect.after.coins &&
      afterRestart.worldTime < collect.after.worldTime + 0.5,
    {
      oldRunId,
      newRunId: afterRestart.runId,
      lastRunId: afterRestart.save.lastRunId,
      runsBefore: runsBeforeRestart,
      runsAfter: afterRestart.save.stats.runs,
      coinsBefore: collect.after.coins,
      coinsAfter: afterRestart.coins,
      collectedAfter: afterRestart.coinsCollected,
      extraWithoutSignal: rewardDelta,
      worldTimeBefore: round(collect.after.worldTime, 3),
      worldTimeAfter: round(afterRestart.worldTime, 3),
    },
    { newRunId: '!= old', lastRunId: '= old', runsDelta: 1, extraWithoutSignal: 0 },
  );

  await unfreezeLoop(r);
  const hiddenResult = await r.evaluate(
    `(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); ` +
      `document.dispatchEvent(new Event('visibilitychange')); return document.visibilityState; })()`,
  );
  const autoPaused = await r.waitState('автопауза по visibilitychange', (state) => state.phase === 'pause' && state.pauseOpen);
  t.check(
    'visibilitychange (hidden) включает автопаузу',
    hiddenResult === 'hidden' && autoPaused.phase === 'pause' && autoPaused.pauseOpen === true,
    { visibility: hiddenResult, phase: autoPaused.phase, pauseOpen: autoPaused.pauseOpen },
    { visibility: 'hidden', phase: 'pause', pauseOpen: true },
  );
  const hiddenTime1 = autoPaused.worldTime;
  await sleep(300);
  const hiddenStill = await r.state();
  t.check(
    'на автопаузе worldTime не меняется',
    hiddenStill.worldTime === hiddenTime1 && hiddenStill.phase === 'pause',
    { before: hiddenTime1, after: hiddenStill.worldTime, dt: round(hiddenStill.worldTime - hiddenTime1, 6) },
    { dt: 0 },
  );
  await r.evaluate(
    `(() => { delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); return document.visibilityState; })()`,
  );
  await r.waitFor(
    'visibilityState восстановлен в visible',
    `document.visibilityState === 'visible'`,
    (value) => value === true,
    3000,
    40,
  );
  await sleep(120);
  const afterVisible = await r.state();
  t.check(
    'после возврата видимости игра остаётся на паузе (возврат только «Продолжить»)',
    afterVisible.phase === 'pause' && afterVisible.pauseOpen === true && afterVisible.worldTime === hiddenStill.worldTime,
    { phase: afterVisible.phase, pauseOpen: afterVisible.pauseOpen, worldTime: afterVisible.worldTime },
    { phase: 'pause', pauseOpen: true, worldTime: hiddenStill.worldTime },
  );
  await r.tapSelector('.pause-overlay button[data-action="resume"]');
  const resumedAfterVisibility = await r.waitState(
    'возврат в игру после автопаузы',
    (state) => state.phase === 'game' && !state.pauseOpen,
  );
  const resumeTime2 = resumedAfterVisibility.worldTime;
  await sleep(280);
  const moving2 = await r.state();
  t.check(
    'после автопаузы и «Продолжить» игровой цикл снова идёт',
    moving2.phase === 'game' && moving2.worldTime > resumeTime2 + 0.05,
    { phase: moving2.phase, worldTimeBefore: resumeTime2, worldTimeAfter: moving2.worldTime, dt: round(moving2.worldTime - resumeTime2, 4) },
    { dt: '>0.05' },
  );

  t.metric('pause', {
    pauseWorldTimeDelta: round(pauseStill.worldTime - pauseTime1, 6),
    resumeWorldTimeDelta: round(moving.worldTime - resumeTime, 4),
    backdropResume: {
      point: [10, 10],
      targetIsOverlay: backdropHit.targetIsOverlay,
      inPanel: backdropHit.inPanel,
      worldTimeDelta: round(backdropDelta, 4),
      elapsedMs: round(backdropGrowth.elapsedMs, 1),
      hud: backdropHud,
    },
    collect: { spawned: collect.spawned, coinsDelta: coinDelta, collectedDelta },
    restart: {
      oldRunId,
      newRunId: afterRestart.runId,
      lastRunId: afterRestart.save.lastRunId,
      runsBefore: runsBeforeRestart,
      runsAfter: afterRestart.save.stats.runs,
      extraWithoutSignal: rewardDelta,
    },
    visibilityAutopause: {
      phase: autoPaused.phase,
      pauseOpen: autoPaused.pauseOpen,
      pausedWorldDelta: round(hiddenStill.worldTime - hiddenTime1, 6),
      afterVisiblePhase: afterVisible.phase,
      resumeWorldDelta: round(moving2.worldTime - resumeTime2, 4),
    },
  });
}

async function scenarioEconomy(r, t) {
  await r.setViewport(VIEWPORT_PORTRAIT.width, VIEWPORT_PORTRAIT.height);
  await r.openApp('/?skipSplash=1&e2e=1', {
    clearStorage: true,
    width: VIEWPORT_PORTRAIT.width,
    height: VIEWPORT_PORTRAIT.height,
  });
  await startModeFromMenu(r, 'classic', 'classic', { freeze: true });

  const economy = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const before = d.state(); ` +
      `const spawned = d.spawnCoinsAhead(700); let steps = 0; ` +
      `for (let i = 0; i < 20; i++) { steps += d.advance(0.5); let s = d.state(); ` +
      `if (s.perkOpen) { d.choosePerk(0); s = d.state(); } ` +
      `if (s.coinsCollected - before.coinsCollected >= spawned) break; } ` +
      `d.openPause(); const after = d.state(); ` +
      `return { spawned, steps, before: { coins: before.coins, collected: before.coinsCollected, runs: before.save.stats.runs, runId: before.runId }, ` +
      `after: { coins: after.coins, collected: after.coinsCollected, runs: after.save.stats.runs, runId: after.runId, ` +
      `lastRunId: after.save.lastRunId, phase: after.phase, pauseOpen: after.pauseOpen, worldTime: after.worldTime } }; })()`,
  );
  const collectedDelta = economy.after.collected - economy.before.collected;
  const coinDelta = economy.after.coins - economy.before.coins;
  t.check(
    'spawnCoinsAhead(700): все 700 монет собраны движением через реальные сигналы coin',
    economy.spawned === 700 && collectedDelta === 700 && economy.after.phase === 'pause' && economy.after.pauseOpen === true,
    { spawned: economy.spawned, collectedDelta, steps: economy.steps, phase: economy.after.phase },
    { spawned: 700, collectedDelta: 700, phase: 'pause' },
  );
  t.check(
    'save.coins вырос ровно на собранное (700)',
    coinDelta === collectedDelta && coinDelta === 700,
    { coinsBefore: economy.before.coins, coinsAfter: economy.after.coins, coinsDelta: coinDelta, collectedDelta },
    { coinsDelta: collectedDelta, equal: true },
  );

  await r.tapSelector('.pause-overlay button[data-action="garage"]');
  const garageState = await r.waitState('открытие гаража из паузы', (state) => state.garageOpen === true);
  const garageDom = await r.evaluate(
    `(() => { const overlay = document.querySelector('.garage-overlay'); ` +
      `const upgrade = document.querySelector('button[data-action="buy-upgrade"][data-id="startLength"]'); ` +
      `const skin = document.querySelector('button[data-id="common-ember"]'); ` +
      `return { overlayHidden: overlay ? overlay.hidden : null, ` +
      `upgrade: upgrade ? { text: upgrade.textContent.trim(), disabled: upgrade.disabled } : null, ` +
      `skin: skin ? { text: skin.textContent.trim(), action: skin.dataset.action, unlocked: skin.classList.contains('is-unlocked') } : null }; })()`,
  );
  t.check(
    'гараж открыт: кнопка апгрейда «Стартовая длина» за 100 доступна',
    garageState.garageOpen === true &&
      garageDom.overlayHidden === false &&
      garageDom.upgrade !== null &&
      garageDom.upgrade.text === '100' &&
      garageDom.upgrade.disabled === false,
    { garageOpen: garageState.garageOpen, dom: garageDom },
    { garageOpen: true, upgradeText: '100', upgradeDisabled: false },
  );
  t.check(
    'скин Common (common-ember) продаётся за 300 монет',
    garageDom.skin !== null &&
      garageDom.skin.action === 'unlock-skin' &&
      garageDom.skin.text.includes('300 монет') &&
      garageDom.skin.unlocked === false,
    garageDom.skin,
    { action: 'unlock-skin', price: '300 монет', unlocked: false },
  );
  const balanceBefore = garageState.coins;

  await r.tapSelector('button[data-action="buy-upgrade"][data-id="startLength"]');
  const afterUpgrade = await r.waitState(
    'покупка апгрейда startLength',
    (state) => state.save.upgrades.startLength === 1 && state.coins === balanceBefore - 100,
  );
  const upgradeRow = await r.evaluate(
    `(() => { const row = document.querySelector('.garage-upgrade[data-id="startLength"]'); ` +
      `return row ? { level: (row.querySelector('.garage-level') || {}).textContent || '', ` +
      `button: (row.querySelector('button[data-action="buy-upgrade"]') || {}).textContent || '' } : null; })()`,
  );
  t.check(
    'апгрейд «Стартовая длина» куплен: уровень 1, списано 100',
    afterUpgrade.save.upgrades.startLength === 1 &&
      afterUpgrade.coins === balanceBefore - 100 &&
      upgradeRow !== null &&
      upgradeRow.level === 'Ур. 1/5',
    { coins: afterUpgrade.coins, spent: balanceBefore - afterUpgrade.coins, upgrade: afterUpgrade.save.upgrades, row: upgradeRow },
    { coins: balanceBefore - 100, spent: 100, level: 'Ур. 1/5' },
  );

  await r.tapSelector('button[data-id="common-ember"]');
  const afterSkin = await r.waitState(
    'покупка скина common-ember',
    (state) => state.save.unlockedSkins.includes('common-ember') && state.coins === balanceBefore - 400,
  );
  const skinCard = await r.evaluate(
    `(() => { const card = document.querySelector('button[data-id="common-ember"]'); ` +
      `return card ? { action: card.dataset.action, unlocked: card.classList.contains('is-unlocked'), text: card.textContent.trim() } : null; })()`,
  );
  t.check(
    'скин Common куплен: в unlockedSkins, баланс уменьшен на 400',
    afterSkin.save.unlockedSkins.includes('common-ember') &&
      afterSkin.coins === balanceBefore - 400 &&
      balanceBefore - afterSkin.coins === 400 &&
      skinCard !== null &&
      skinCard.action === 'select-skin' &&
      skinCard.unlocked === true,
    {
      coinsBefore: balanceBefore,
      coinsAfter: afterSkin.coins,
      spentTotal: balanceBefore - afterSkin.coins,
      unlockedSkins: afterSkin.save.unlockedSkins,
      upgradeLevel: afterSkin.save.upgrades.startLength,
      skinCard,
    },
    { spentTotal: 400, unlockedSkins: 'includes common-ember', upgradeLevel: 1, skinAction: 'select-skin' },
  );

  const stored = await r.evaluate(
    `(() => { const raw = localStorage.getItem('snake-arena-save-v1'); return raw ? JSON.parse(raw) : null; })()`,
  );
  t.check(
    'покупки записаны в localStorage',
    stored !== null &&
      stored.coins === afterSkin.coins &&
      stored.upgrades.startLength === 1 &&
      stored.unlockedSkins.includes('common-ember'),
    stored ? { coins: stored.coins, startLength: stored.upgrades.startLength, unlockedSkins: stored.unlockedSkins } : null,
    { coins: afterSkin.coins, startLength: 1, unlockedSkins: 'includes common-ember' },
  );

  await r.navigate(`${r.baseUrl}?skipSplash=1&e2e=1`);
  await r.waitAppReady();
  const afterReload = await r.state();
  const menuCoins = await r.evaluate(
    `(() => { const el = document.querySelector('.menu-coins strong'); return el ? el.textContent.trim() : null; })()`,
  );
  t.check(
    'после перезагрузки покупки и баланс сохранились',
    afterReload.phase === 'menu' &&
      afterReload.menuOpen === true &&
      afterReload.save.coins === afterSkin.coins &&
      afterReload.save.upgrades.startLength === 1 &&
      afterReload.save.unlockedSkins.includes('common-ember') &&
      menuCoins === String(afterSkin.coins),
    {
      phase: afterReload.phase,
      coins: afterReload.save.coins,
      upgrade: afterReload.save.upgrades.startLength,
      unlockedSkins: afterReload.save.unlockedSkins,
      menuCoins,
    },
    { phase: 'menu', coins: afterSkin.coins, upgrade: 1, unlockedSkins: 'includes common-ember', menuCoins: String(afterSkin.coins) },
  );

  await startModeFromMenu(r, 'classic', 'classic', { freeze: true });
  const restartBase = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const s0 = d.state(); const spawned = d.spawnCoinsAhead(20, 0.5); ` +
      `let steps = 0; for (let i = 0; i < 10; i++) { steps += d.advance(0.5); const s = d.state(); ` +
      `if (s.coinsCollected - s0.coinsCollected >= spawned) break; } d.openPause(); const s1 = d.state(); ` +
      `return { spawned, steps, s0: { coins: s0.coins, collected: s0.coinsCollected, runs: s0.save.stats.runs, runId: s0.runId }, ` +
      `s1: { coins: s1.coins, collected: s1.coinsCollected, runs: s1.save.stats.runs, runId: s1.runId, ` +
      `lastRunId: s1.save.lastRunId, phase: s1.phase, pauseOpen: s1.pauseOpen } }; })()`,
  );
  const restartCollected = restartBase.s1.collected - restartBase.s0.collected;
  const restartCoins = restartBase.s1.coins - restartBase.s0.coins;
  t.check(
    'повторный забег после reload собирает монеты через сигналы',
    restartBase.spawned === 20 && restartCollected === 20 && restartCoins === 20 && restartBase.s1.phase === 'pause',
    { spawned: restartBase.spawned, collectedDelta: restartCollected, coinsDelta: restartCoins, phase: restartBase.s1.phase },
    { spawned: 20, collectedDelta: 20, coinsDelta: 20, phase: 'pause' },
  );
  const oldRunA = restartBase.s1.runId;
  const runsA = restartBase.s1.runs;
  await r.tapSelector('.pause-overlay button[data-action="restart"]');
  const afterRestartA = await r.waitState(
    'первый «Заново» после reload',
    (state) =>
      state.phase === 'game' &&
      state.runId !== null &&
      state.runId !== oldRunA &&
      state.save.lastRunId === oldRunA,
  );
  const rewardA = (afterRestartA.coins - restartBase.s1.coins) - (afterRestartA.coinsCollected - restartBase.s1.collected);
  t.check(
    'первый «Заново» не начисляет монеты/статистику дважды',
    afterRestartA.save.stats.runs === runsA + 1 && rewardA === 0 && afterRestartA.coins >= restartBase.s1.coins,
    {
      oldRunId: oldRunA,
      newRunId: afterRestartA.runId,
      runsBefore: runsA,
      runsAfter: afterRestartA.save.stats.runs,
      coinsBefore: restartBase.s1.coins,
      coinsAfter: afterRestartA.coins,
      collectedBefore: restartBase.s1.collected,
      collectedAfter: afterRestartA.coinsCollected,
      extraWithoutSignal: rewardA,
    },
    { runsDelta: 1, extraWithoutSignal: 0 },
  );

  await r.tapSelector('.pause-hud-button');
  const pausedSecond = await r.waitState('пауза перед вторым «Заново»', (state) => state.phase === 'pause' && state.pauseOpen);
  const oldRunB = pausedSecond.runId;
  const runsB = pausedSecond.save.stats.runs;
  await r.tapSelector('.pause-overlay button[data-action="restart"]');
  const afterRestartB = await r.waitState(
    'второй «Заново»',
    (state) =>
      state.phase === 'game' &&
      state.runId !== null &&
      state.runId !== oldRunB &&
      state.save.lastRunId === oldRunB,
  );
  const rewardB = (afterRestartB.coins - pausedSecond.coins) - (afterRestartB.coinsCollected - pausedSecond.coinsCollected);
  t.check(
    'повторный «Заново» снова не начисляет монеты дважды',
    afterRestartB.save.stats.runs === runsB + 1 && rewardB === 0 && afterRestartB.coins >= pausedSecond.coins,
    {
      oldRunId: oldRunB,
      newRunId: afterRestartB.runId,
      runsBefore: runsB,
      runsAfter: afterRestartB.save.stats.runs,
      coinsBefore: pausedSecond.coins,
      coinsAfter: afterRestartB.coins,
      extraWithoutSignal: rewardB,
    },
    { runsDelta: 1, extraWithoutSignal: 0 },
  );

  // --- Этап 7В: гараж — сундуки, экран открытия, экипировка, прокачка и слияние 3→1 ---
  await freezeLoop(r);
  const equipCoins = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const s0 = d.state(); const spawned = d.spawnCoinsAhead(500); ` +
      `d.setPlayerInvulnerable(true); let steps = 0, chunks = 0; ` +
      `for (let i = 0; i < 60; i++) { steps += d.advance(0.25); chunks++; let s = d.state(); ` +
      `if (s.perkOpen) { d.choosePerk(0); s = d.state(); } ` +
      `if (s.coinsCollected - s0.coinsCollected >= spawned) break; } ` +
      `d.setPlayerInvulnerable(false); d.openPause(); const s1 = d.state(); ` +
      `return { spawned, steps, chunks, collected: s1.coinsCollected - s0.coinsCollected, coinsDelta: s1.coins - s0.coins, ` +
      `coins: s1.coins, phase: s1.phase, pauseOpen: s1.pauseOpen }; })()`,
  );
  t.check(
    'Гараж 7В: монеты на квантовые сундуки собраны реальными сигналами (500)',
    equipCoins.spawned === 500 && equipCoins.collected === 500 && equipCoins.coinsDelta === 500 &&
      equipCoins.phase === 'pause' && equipCoins.pauseOpen === true,
    { spawned: equipCoins.spawned, collected: equipCoins.collected, coinsDelta: equipCoins.coinsDelta, coins: equipCoins.coins },
    { spawned: 500, collected: 500, coinsDelta: 500, phase: 'pause' },
  );
  await r.tapSelector('.pause-overlay button[data-action="garage"]');
  await r.waitState('гараж 7В открыт из паузы', (state) => state.garageOpen === true);
  const garage7v = await r.evaluate(
    `(() => { const chests = [...document.querySelectorAll('.garage-chest')].map((c) => ({ kind: c.dataset.kind || '', text: c.textContent || '' })); ` +
      `return { chests: chests.length, commonPrice: chests.some((c) => c.kind === 'common' && c.text.includes('120 монет')), ` +
      `goldenPrice: chests.some((c) => c.kind === 'golden' && c.text.includes('320 монет')), ` +
      `relics: document.querySelectorAll('.relic-card').length, ` +
      `relicPaths: [...document.querySelectorAll('.relic-card .relic-card-path')].map((e) => e.textContent || ''), ` +
      `slots: document.querySelectorAll('.garage-equip-slot').length, ` +
      `pity: (document.querySelector('.garage-chest-pity') || {}).textContent || '', ` +
      `inventoryItems: document.querySelectorAll('.garage-item').length }; })()`,
  );
  t.check(
    'Гараж 7В: 2 сундука (120/320), счётчик pity 0/4, 4 слота экипировки и 4 реликвии Витрины Мечты',
    garage7v.chests === 2 && garage7v.commonPrice && garage7v.goldenPrice && garage7v.relics === 4 &&
      garage7v.relicPaths.length === 4 &&
      garage7v.relicPaths.some((p) => p.includes('16★')) &&
      garage7v.relicPaths.some((p) => p.includes('1500')) &&
      garage7v.relicPaths.filter((p) => p.includes('Золотой сундук')).length === 2 &&
      garage7v.slots === 4 &&
      garage7v.pity === 'Гарантия Золотого сундука: 0/4 · осталось 5 золотых до Эпик/Легенды' &&
      garage7v.inventoryItems === 0,
    { ...garage7v, relicPaths: undefined },
    { chests: 2, relics: 4, slots: 4, pity: '0/4 · осталось 5' },
  );

  // --- Детерминированные сундуки 7В: seed фиксирован только при ?e2e=1 ---
  // Ожидаемый дроп и точная строка ТТХ вычисляются той же чистой функцией
  // приложения через debug-хук chestOutcome(statSummary), а проверки инвентаря
  // строятся по дельте от фактического состояния до покупки/гранта.
  const goldenPlan = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const seed = ${E2E_CHEST_SEED}; ` +
      `d.setChestSeed(seed); const s = d.state(); const expected = d.chestOutcome('golden', s.save.chestPity, seed); ` +
      `const items = s.save.inventory.items; const total = Object.values(items).reduce((a, b) => a + b, 0); ` +
      `const exactSummary = expected ? d.statSummary(expected.itemId, expected.rarityIndex, 1) : ''; ` +
      `return { seed, coins: s.coins, pity: s.save.chestPity, total, expected, exactSummary, ` +
      `beforeCount: expected ? (items[expected.itemKey] || 0) : 0 }; })()`,
  );
  t.check(
    'Золотой сундук: при фиксированном seed ожидаемый дроп и точная строка ТТХ известны',
    goldenPlan.expected !== null &&
      goldenPlan.expected.kind === 'golden' &&
      goldenPlan.expected.itemId.length > 0 &&
      goldenPlan.expected.slotTitle.length > 0 &&
      goldenPlan.expected.rarityTitle.length > 0 &&
      goldenPlan.expected.statSummary.length > 4 &&
      goldenPlan.exactSummary === goldenPlan.expected.statSummary &&
      goldenPlan.expected.pityBefore === goldenPlan.pity &&
      goldenPlan.pity === 0,
    goldenPlan.expected,
    { kind: 'golden', pityBefore: 0, exactStatSummary: true },
  );

  // Золотой сундук за 320: pity 0 → 1, яркий экран открытия.
  await r.tapSelector('button[data-action="buy-chest"][data-kind="golden"]');
  const goldenReveal = await r.waitFor(
    'экран открытия Золотого сундука',
    `(() => { const o = document.querySelector('.chest-reveal-overlay'); const p = document.querySelector('.chest-reveal-panel'); ` +
      `if (!o || o.hidden) return null; const s = window.__snakeArenaDebug.state(); const items = s.save.inventory.items; ` +
      `return { open: s.chestRevealOpen, pity: s.save.chestPity, coins: s.coins, ` +
      `title: (document.querySelector('.chest-reveal-title') || {}).textContent || '', ` +
      `item: (document.querySelector('.chest-reveal-item') || {}).textContent || '', ` +
      `rarity: (document.querySelector('.chest-reveal-rarity') || {}).textContent || '', ` +
      `slot: (document.querySelector('.chest-reveal-slot') || {}).textContent || '', ` +
      `stats: (document.querySelector('.chest-reveal-stats') || {}).textContent || '', ` +
      `icon: (document.querySelector('.chest-reveal-icon') || {}).textContent || '', ` +
      `panelRarity: p ? p.dataset.rarity || '' : '', panelItem: p ? p.dataset.item || '' : '', ` +
      `total: Object.values(items).reduce((a, b) => a + b, 0), ` +
      `afterCount: items['${goldenPlan.expected.itemKey}'] || 0, ` +
      `pityAfter: String(s.save.chestPity) }; })()`,
    (value) => value !== null,
    4000,
    40,
  );
  t.check(
    'Золотой сундук: списано 320, pity 0→1, экран с точной строкой ТТХ equipmentStatSummary',
    goldenReveal.open === true &&
      goldenReveal.coins === goldenPlan.coins - 320 &&
      goldenReveal.pity === 1 &&
      goldenReveal.pityAfter === '1' &&
      goldenReveal.title === 'ЗОЛОТОЙ СУНДУК ОТКРЫТ!' &&
      goldenReveal.panelItem === goldenPlan.expected.itemId &&
      goldenReveal.panelRarity === goldenPlan.expected.rarity &&
      goldenReveal.item === goldenPlan.expected.itemTitle &&
      goldenReveal.rarity === `${goldenPlan.expected.rarityTitle} · ${goldenPlan.expected.slotTitle}` &&
      goldenReveal.slot === `Слот: ${goldenPlan.expected.slotTitle} · Ур. 1/5` &&
      goldenReveal.icon === goldenPlan.expected.itemSymbol &&
      goldenReveal.stats === goldenPlan.exactSummary &&
      goldenReveal.stats === goldenPlan.expected.statSummary &&
      goldenReveal.total === goldenPlan.total + 1 &&
      goldenReveal.afterCount === goldenPlan.beforeCount + 1,
    {
      ...goldenReveal,
      expected: goldenPlan.expected,
      plan: { coins: goldenPlan.coins, pity: goldenPlan.pity, total: goldenPlan.total, beforeCount: goldenPlan.beforeCount },
    },
    { coinsDelta: -320, pity: 1, exactItem: goldenPlan.expected.itemId, exactStats: goldenPlan.exactSummary },
  );

  // MINOR-3: Escape при открытом сундуке закрывает сначала ChestReveal, гараж остаётся.
  const goldenEscape = await r.evaluate(
    `(() => { const ev = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }); ` +
      `window.dispatchEvent(ev); const s = window.__snakeArenaDebug.state(); ` +
      `const o = document.querySelector('.chest-reveal-overlay'); ` +
      `return { prevented: ev.defaultPrevented, chestRevealOpen: s.chestRevealOpen, garageOpen: s.garageOpen, ` +
      `overlayHidden: !!o && o.hidden, panelOpen: !!document.querySelector('.chest-reveal-panel.is-open') }; })()`,
  );
  t.check(
    'Сундук: Escape закрывает экран открытия первым, гараж остаётся открытым',
    goldenEscape.chestRevealOpen === false &&
      goldenEscape.garageOpen === true &&
      goldenEscape.overlayHidden === true &&
      goldenEscape.panelOpen === false,
    goldenEscape,
    { chestRevealOpen: false, garageOpen: true, overlayHidden: true, panelOpen: false },
  );

  // Обычный сундук за 120: pity остаётся 1; тот же seed, другой вид сундука.
  const commonPlan = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const seed = ${E2E_CHEST_SEED}; const s0 = d.state(); ` +
      `d.setChestSeed(seed); const expected = d.chestOutcome('common', s0.save.chestPity, seed); ` +
      `const items = s0.save.inventory.items; const total = Object.values(items).reduce((a, b) => a + b, 0); ` +
      `const exactSummary = expected ? d.statSummary(expected.itemId, expected.rarityIndex, 1) : ''; ` +
      `return { coins: s0.coins, pity: s0.save.chestPity, total, expected, exactSummary, ` +
      `beforeCount: expected ? (items[expected.itemKey] || 0) : 0 }; })()`,
  );
  t.check(
    'Обычный сундук: при том же seed ожидаемый дроп и точная строка ТТХ известны (pity 1)',
    commonPlan.expected !== null &&
      commonPlan.expected.kind === 'common' &&
      commonPlan.pity === 1 &&
      commonPlan.exactSummary === commonPlan.expected.statSummary &&
      commonPlan.exactSummary.length > 4,
    commonPlan.expected,
    { kind: 'common', pity: 1, exactStatSummary: true },
  );
  await r.tapSelector('button[data-action="buy-chest"][data-kind="common"]');
  const commonReveal = await r.waitFor(
    'экран открытия Обычного сундука',
    `(() => { const o = document.querySelector('.chest-reveal-overlay'); const p = document.querySelector('.chest-reveal-panel'); ` +
      `if (!o || o.hidden) return null; const s = window.__snakeArenaDebug.state(); const items = s.save.inventory.items; ` +
      `return { coins: s.coins, pity: s.save.chestPity, ` +
      `title: (document.querySelector('.chest-reveal-title') || {}).textContent || '', ` +
      `item: (document.querySelector('.chest-reveal-item') || {}).textContent || '', ` +
      `rarity: (document.querySelector('.chest-reveal-rarity') || {}).textContent || '', ` +
      `slot: (document.querySelector('.chest-reveal-slot') || {}).textContent || '', ` +
      `stats: (document.querySelector('.chest-reveal-stats') || {}).textContent || '', ` +
      `icon: (document.querySelector('.chest-reveal-icon') || {}).textContent || '', ` +
      `panelRarity: p ? p.dataset.rarity || '' : '', panelItem: p ? p.dataset.item || '' : '', ` +
      `total: Object.values(items).reduce((a, b) => a + b, 0), ` +
      `afterCount: items['${commonPlan.expected.itemKey}'] || 0, ` +
      `pityText: (document.querySelector('.garage-chest-pity') || {}).textContent || '' }; })()`,
    (value) => value !== null,
    4000,
    40,
  );
  t.check(
    'Обычный сундук: списано 120, pity остаётся 1, точный дроп и ТТХ при фиксированном seed',
    commonReveal.coins === commonPlan.coins - 120 &&
      commonReveal.pity === 1 &&
      commonReveal.title === 'ОБЫЧНЫЙ СУНДУК ОТКРЫТ!' &&
      commonReveal.panelItem === commonPlan.expected.itemId &&
      commonReveal.panelRarity === commonPlan.expected.rarity &&
      commonReveal.item === commonPlan.expected.itemTitle &&
      commonReveal.rarity === `${commonPlan.expected.rarityTitle} · ${commonPlan.expected.slotTitle}` &&
      commonReveal.slot === `Слот: ${commonPlan.expected.slotTitle} · Ур. 1/5` &&
      commonReveal.icon === commonPlan.expected.itemSymbol &&
      commonReveal.stats === commonPlan.exactSummary &&
      commonReveal.stats === commonPlan.expected.statSummary &&
      commonReveal.total === commonPlan.total + 1 &&
      commonReveal.afterCount === commonPlan.beforeCount + 1 &&
      commonReveal.pityText === 'Гарантия Золотого сундука: 1/4 · осталось 4 золотых до Эпик/Легенды',
    {
      ...commonReveal,
      expected: commonPlan.expected,
      plan: { coins: commonPlan.coins, pity: commonPlan.pity, total: commonPlan.total, beforeCount: commonPlan.beforeCount },
    },
    { coinsDelta: -120, pity: 1, exactItem: commonPlan.expected.itemId, exactStats: commonPlan.exactSummary },
  );
  await r.tapSelector('.chest-reveal-close');
  await r.waitFor(
    'экран Обычного сундука закрыт кнопкой «Забрать»',
    `(() => { const o = document.querySelector('.chest-reveal-overlay'); const s = window.__snakeArenaDebug.state(); ` +
      `return !!o && o.hidden && s.chestRevealOpen === false && s.garageOpen === true; })()`,
    (value) => value === true,
    3000,
    40,
  );

  // Экипировка, прокачка 1→2 и слияние 3→1 (копии выдаются debug-хуком grantItem);
  // все проверки — по дельте инвентаря от фактического состояния до операции.
  const grantItems = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const before = d.state(); ` +
      `const beforeCount = before.save.inventory.items['plasma-fangs:common:1'] || 0; ` +
      `const ok1 = d.grantItem('plasma-fangs:common:1', 3); const s1 = d.state(); ` +
      `const item = document.querySelector('.garage-item[data-key="plasma-fangs:common:1"]'); ` +
      `return { ok1, beforeCount, count: s1.save.inventory.items['plasma-fangs:common:1'] || 0, ` +
      `domItem: !!item, domButtons: !!item && !!item.querySelector('button[data-action="equip-item"]') && ` +
      `!!item.querySelector('button[data-action="upgrade-item"]') && !!item.querySelector('button[data-action="merge-items"]') }; })()`,
  );
  t.check(
    'Инвентарь 7В: grantItem +3 к фактическому счётчику, карточка с кнопками в гараже',
    grantItems.ok1 === true &&
      grantItems.count === grantItems.beforeCount + 3 &&
      grantItems.domItem === true &&
      grantItems.domButtons === true,
    grantItems,
    { ok: true, delta: 3, domItem: true, buttons: true },
  );
  await r.tapSelector('button[data-action="equip-item"][data-key="plasma-fangs:common:1"]');
  const equipped7v = await r.waitState(
    'экипировка Плазменных Клыков',
    (state) => state.save.equipped.slots.weapon === 'plasma-fangs:common:1',
  );
  t.check(
    'Экипировка: Плазменные Клыки надеты в слот weapon, слот показывает предмет',
    equipped7v.save.equipped.slots.weapon === 'plasma-fangs:common:1',
    { weapon: equipped7v.save.equipped.slots.weapon },
    { weapon: 'plasma-fangs:common:1' },
  );
  const preUpgrade = await r.state();
  const preUpgradeC1 = preUpgrade.save.inventory.items['plasma-fangs:common:1'] ?? 0;
  const preUpgradeC2 = preUpgrade.save.inventory.items['plasma-fangs:common:2'] ?? 0;
  await r.tapSelector('button[data-action="upgrade-item"][data-key="plasma-fangs:common:1"]');
  const upgraded7v = await r.waitState(
    'прокачка Плазменных Клыков до Ур. 2',
    (state) =>
      state.save.equipped.slots.weapon === 'plasma-fangs:common:2' &&
      (state.save.inventory.items['plasma-fangs:common:2'] ?? 0) === preUpgradeC2 + 1 &&
      (state.save.inventory.items['plasma-fangs:common:1'] ?? 0) === preUpgradeC1 - 1,
  );
  t.check(
    'Прокачка 1→2: списано 60 монет, надетый предмет переехал в common:2, Ур. 1 стало на 1 меньше',
    preUpgradeC1 >= 1 &&
      upgraded7v.save.equipped.slots.weapon === 'plasma-fangs:common:2' &&
      upgraded7v.coins === preUpgrade.coins - 60 &&
      (upgraded7v.save.inventory.items['plasma-fangs:common:1'] ?? 0) === preUpgradeC1 - 1 &&
      (upgraded7v.save.inventory.items['plasma-fangs:common:2'] ?? 0) === preUpgradeC2 + 1,
    {
      weapon: upgraded7v.save.equipped.slots.weapon,
      coinsBefore: preUpgrade.coins,
      coins: upgraded7v.coins,
      items: upgraded7v.save.inventory.items,
      before: { common1: preUpgradeC1, common2: preUpgradeC2 },
    },
    { weapon: 'plasma-fangs:common:2', coinsDelta: -60, common1Delta: -1, common2Delta: 1 },
  );
  const grantMerge = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const before = d.state(); const items = before.save.inventory.items; ` +
      `const beforeCount = items['plasma-fangs:common:2'] || 0; const rareBefore = items['plasma-fangs:rare:2'] || 0; ` +
      `const ok = d.grantItem('plasma-fangs:common:2', 2); const s = d.state(); ` +
      `const b = document.querySelector('button[data-action="merge-items"][data-key="plasma-fangs:common:2"]'); ` +
      `return { ok, beforeCount, rareBefore, count: s.save.inventory.items['plasma-fangs:common:2'] || 0, ` +
      `button: b ? { disabled: b.disabled, text: b.textContent.trim() } : null }; })()`,
  );
  t.check(
    'Слияние 3→1: grantItem +2 к фактическому счётчику, при 3 копиях кнопка активна («Обычный → Редкий»)',
    grantMerge.ok === true &&
      grantMerge.count === grantMerge.beforeCount + 2 &&
      grantMerge.count >= 3 &&
      grantMerge.button !== null &&
      grantMerge.button.disabled === false &&
      grantMerge.button.text.includes('Обычный → Редкий'),
    grantMerge,
    { delta: 2, count: '>=3', disabled: false, text: 'Обычный → Редкий' },
  );
  const mergeCountBefore = grantMerge.count;
  await r.tapSelector('button[data-action="merge-items"][data-key="plasma-fangs:common:2"]');
  const merged7v = await r.waitState(
    'слияние 3→1 Плазменных Клыков',
    (state) =>
      (state.save.inventory.items['plasma-fangs:rare:2'] ?? 0) === grantMerge.rareBefore + 1 &&
      (state.save.inventory.items['plasma-fangs:common:2'] ?? 0) === mergeCountBefore - 3 &&
      state.save.equipped.slots.weapon === 'plasma-fangs:rare:2',
  );
  const slotAfterMerge = await r.evaluate(
    `(() => { const row = document.querySelector('.garage-equip-slot[data-slot="weapon"]'); ` +
      `return { key: row ? row.dataset.key || '' : '', text: row ? (row.querySelector('.garage-equip-slot-value') || {}).textContent || '' : '', ` +
      `itemCards: [...document.querySelectorAll('.garage-item')].map((c) => c.dataset.key || '') }; })()`,
  );
  t.check(
    'Слияние 3→1: 3×Обычный Ур. 2 → 1×Редкий Ур. 2, надетый слот и гараж обновились',
    (merged7v.save.inventory.items['plasma-fangs:rare:2'] ?? 0) === grantMerge.rareBefore + 1 &&
      (merged7v.save.inventory.items['plasma-fangs:common:2'] ?? 0) === mergeCountBefore - 3 &&
      merged7v.save.equipped.slots.weapon === 'plasma-fangs:rare:2' &&
      slotAfterMerge.key === 'plasma-fangs:rare:2' &&
      slotAfterMerge.text.includes('Плазменные Клыки · Редкий · Ур. 2/5') &&
      slotAfterMerge.itemCards.includes('plasma-fangs:rare:2') &&
      (merged7v.save.inventory.items['plasma-fangs:common:1'] ?? 0) ===
        (upgraded7v.save.inventory.items['plasma-fangs:common:1'] ?? 0) &&
      merged7v.coins === upgraded7v.coins,
    {
      weapon: merged7v.save.equipped.slots.weapon,
      items: merged7v.save.inventory.items,
      slot: slotAfterMerge,
      coins: merged7v.coins,
    },
    { weapon: 'plasma-fangs:rare:2', rareDelta: 1, common2Delta: -3, common1Unchanged: true, coinsUnchanged: true },
  );
  await unfreezeLoop(r);

  t.metric('economy', {
    spawnedCoins: economy.spawned,
    collectedCoins: collectedDelta,
    coinsDelta: coinDelta,
    balanceAfterCollect: economy.after.coins,
    purchaseBalance: { before: balanceBefore, after: afterSkin.coins, spent: balanceBefore - afterSkin.coins },
    upgrades: afterSkin.save.upgrades,
    unlockedSkins: afterSkin.save.unlockedSkins,
    savedCoins: stored ? stored.coins : null,
    afterReloadCoins: afterReload.save.coins,
    restart1: { runsBefore: runsA, runsAfter: afterRestartA.save.stats.runs, extraWithoutSignal: rewardA, coinsAfter: afterRestartA.coins },
    restart2: { runsBefore: runsB, runsAfter: afterRestartB.save.stats.runs, extraWithoutSignal: rewardB, coinsAfter: afterRestartB.coins },
    equipment7v: {
      coinsCollected: equipCoins.collected,
      coinsAfterCollect: equipCoins.coins,
      chestSeed: E2E_CHEST_SEED,
      goldenReveal: {
        item: goldenReveal.item,
        expected: goldenPlan.expected,
        rarity: goldenReveal.rarity,
        stats: goldenReveal.stats,
        pity: goldenReveal.pity,
        coins: goldenReveal.coins,
        escape: goldenEscape,
      },
      commonReveal: {
        title: commonReveal.title,
        item: commonReveal.item,
        expected: commonPlan.expected,
        stats: commonReveal.stats,
        pity: commonReveal.pity,
        coins: commonReveal.coins,
      },
      grantItems: { before: grantItems.beforeCount, after: grantItems.count },
      upgraded: { weapon: upgraded7v.save.equipped.slots.weapon, coins: upgraded7v.coins },
      merged: { weapon: merged7v.save.equipped.slots.weapon, items: merged7v.save.inventory.items, coins: merged7v.coins },
    },
  });
}

async function scenarioModes(r, t) {
  await r.setViewport(VIEWPORT_PORTRAIT.width, VIEWPORT_PORTRAIT.height);
  await r.openApp('/?skipSplash=1&e2e=1', {
    clearStorage: true,
    width: VIEWPORT_PORTRAIT.width,
    height: VIEWPORT_PORTRAIT.height,
  });

  // --- Blitz ---
  const blitzStart = await startModeFromMenu(r, 'treasure', 'treasure', { freeze: true });
  const blitzFrozenBefore = await r.state();
  await sleep(180);
  const blitzFrozenAfter = await r.state();
  t.check(
    'Blitz: rAF-цикл заморожен до синхронного драйвера (worldTime не растёт)',
    blitzStart.phase === 'game' &&
      blitzStart.mode === 'treasure' &&
      blitzFrozenAfter.phase === 'game' &&
      blitzFrozenAfter.worldTime === blitzFrozenBefore.worldTime &&
      blitzFrozenAfter.timeLeft === blitzFrozenBefore.timeLeft,
    {
      worldTimeBefore: blitzFrozenBefore.worldTime,
      worldTimeAfter: blitzFrozenAfter.worldTime,
      timeLeftBefore: blitzFrozenBefore.timeLeft,
      timeLeftAfter: blitzFrozenAfter.timeLeft,
    },
    { worldTimeDelta: 0, timeLeftDelta: 0 },
  );
  const timerBefore = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const before = d.state(); d.advance(0.5); const after = d.state(); ` +
      `return { before: before.timeLeft, after: after.timeLeft, finished: after.finished, hudMode: after.mode }; })()`,
  );
  t.check(
    'Blitz стартует, таймер отображается и тикает',
    blitzStart.mode === 'treasure' &&
      timerBefore.hudMode === 'treasure' &&
      timerBefore.before > 170 &&
      timerBefore.before <= 180 &&
      timerBefore.after < timerBefore.before &&
      timerBefore.after > timerBefore.before - 1.0 &&
      timerBefore.finished === false,
    timerBefore,
    { mode: 'treasure', timeLeft: '170..180', decreasing: true },
  );
  const blitz = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const canvas = document.querySelector('.game-canvas'); ` +
      `const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, { pointerId: 5051, ` +
      `pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true })); ` +
      `const ox = 100, oy = 500; const start = d.state(); let steps = 0, chunks = 0, spawnedCoins = 0, perkChoices = 0; ` +
      `d.setPlayerInvulnerable(true); ` +
      `for (let i = 0; i < 8; i++) { spawnedCoins += d.spawnCoinsAhead(10, 0.5); steps += d.advance(0.25); chunks++; ` +
      `let s = d.state(); if (s.perkOpen) { if (d.choosePerk(0)) perkChoices++; s = d.state(); } ` +
      `if (!s.player.alive || s.coinsCollected - start.coinsCollected >= 10) break; } ` +
      `fire('pointerdown', ox, oy); ` +
      `while (chunks < 2000) { let s = d.state(); ` +
      `if (s.perkOpen) { if (d.choosePerk(0)) perkChoices++; s = d.state(); } ` +
      `if (s.finished || s.timeLeft <= 0) break; ` +
      `const a = Math.atan2(-s.player.y, -s.player.x); ` +
      `fire('pointermove', ox + Math.cos(a) * 56, oy + Math.sin(a) * 56); ` +
      `if (s.player.alive && s.player.score === 0) spawnedCoins += d.spawnCoinsAhead(10, 0.5); ` +
      `const chunk = Math.min(0.25, s.timeLeft + 0.05); steps += d.advance(chunk); chunks++; } ` +
      `let end = d.state(); if (end.perkOpen) { if (d.choosePerk(0)) perkChoices++; end = d.state(); } ` +
      `if (!end.finished) steps += d.advance(Math.max(0.1, end.timeLeft + 0.2)); ` +
      `fire('pointerup', ox, oy); d.setPlayerInvulnerable(false); end = d.state(); ` +
      `if (end.perkOpen) { d.choosePerk(0); end = d.state(); } ` +
      `return { steps, chunks, spawnedCoins, start: { timeLeft: start.timeLeft, runId: start.runId, coins: start.coins, ` +
      `collected: start.coinsCollected, runs: start.save.stats.runs, pilotLevel: start.save.pilotLevel, ` +
      `xp: start.save.xp, trophies: start.save.trophies, level: start.player.length }, end: { finished: end.finished, timeLeft: end.timeLeft, ` +
      `result: end.result, best: end.save.best, runs: end.save.stats.runs, lastRunId: end.save.lastRunId, ` +
      `runId: end.runId, coins: end.coins, collected: end.coinsCollected, score: end.player.score, ` +
      `mass: end.player.length, activePointers: end.activePointers, pilotLevel: end.save.pilotLevel, xp: end.save.xp, ` +
      `trophies: end.save.trophies, contractCompleted: end.contract.completed } }; })()`,
    180000,
  );
  const blitzReward = (blitz.end.coins - blitz.start.coins) - (blitz.end.collected - blitz.start.collected);
  const blitzCollected = blitz.end.collected - blitz.start.collected;
  t.check(
    'Blitz: advance(181) доводит до финиша и результата',
    blitz.end.finished === true &&
      blitz.end.timeLeft === 0 &&
      blitz.steps >= 10740 &&
      blitz.end.result.score > 0 &&
      blitz.end.result.mass > 0 &&
      blitz.spawnedCoins >= 10 &&
      blitzCollected > 0,
    {
      steps: blitz.steps,
      chunks: blitz.chunks,
      finished: blitz.end.finished,
      timeLeft: blitz.end.timeLeft,
      result: blitz.end.result,
      spawnedCoins: blitz.spawnedCoins,
      coinsCollected: blitzCollected,
    },
    { finished: true, timeLeft: 0, steps: '>=10740', score: '>0', spawnedCoins: '>=10', coinsCollected: '>0' },
  );
  // 7Б: XP за дистанцию/кристаллы поднимает уровень Пилота (+25 монет за уровень).
  const blitzPilotBonus = 25 * (blitz.end.pilotLevel - blitz.start.pilotLevel);
  t.check(
    'Blitz: best.blitzScore записан, забег учтён один раз (лишние монеты = +25 за уровень Пилота)',
    blitz.end.best.blitzScore === blitz.end.result.score &&
      blitz.end.best.blitzScore > 0 &&
      blitz.end.runs === blitz.start.runs + 1 &&
      blitz.end.lastRunId === blitz.start.runId &&
      blitz.end.runId === null &&
      blitz.end.pilotLevel >= blitz.start.pilotLevel &&
      blitz.end.contractCompleted === 0 &&
      blitzReward === blitzPilotBonus,
    {
      resultScore: blitz.end.result.score,
      bestBlitzScore: blitz.end.best.blitzScore,
      runsBefore: blitz.start.runs,
      runsAfter: blitz.end.runs,
      lastRunId: blitz.end.lastRunId,
      runId: blitz.end.runId,
      extraCoinsWithoutSignal: blitzReward,
      expectedPilotBonus: blitzPilotBonus,
      pilotLevelBefore: blitz.start.pilotLevel,
      pilotLevelAfter: blitz.end.pilotLevel,
      xp: blitz.end.xp,
      spawnedCoins: blitz.spawnedCoins,
    },
    { bestBlitzScore: '= result.score > 0', runsDelta: 1, runId: null, extraCoinsWithoutSignal: '= +25×уровни Пилота', contractCompleted: 0 },
  );
  const blitzExtra = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const before = d.state(); d.advance(2); const after = d.state(); ` +
      `return { before: { runs: before.save.stats.runs, best: before.save.best.blitzScore, coins: before.coins, collected: before.coinsCollected, runId: before.runId }, ` +
      `after: { runs: after.save.stats.runs, best: after.save.best.blitzScore, coins: after.coins, collected: after.coinsCollected, ` +
      `runId: after.runId, finished: after.finished, timeLeft: after.timeLeft } }; })()`,
  );
  t.check(
    'Blitz: повторный advance после финиша не начисляет запись дважды',
    blitzExtra.after.runs === blitzExtra.before.runs &&
      blitzExtra.after.best === blitzExtra.before.best &&
      blitzExtra.after.coins === blitzExtra.before.coins &&
      blitzExtra.after.collected === blitzExtra.before.collected &&
      blitzExtra.after.finished === true &&
      blitzExtra.after.timeLeft === 0,
    blitzExtra,
    { runsUnchanged: true, bestUnchanged: true, coinsUnchanged: true },
  );
  const blitzResultsUi = await r.evaluate(
    `(() => { const overlay = document.querySelector('.blitz-results-overlay'); ` +
      `const rows = [...document.querySelectorAll('.blitz-leaderboard-rows .blitz-leaderboard-row')].map((row) => ({ ` +
      `player: row.dataset.player === 'true', rank: row.dataset.rank || '', ` +
      `cells: [...row.children].map((cell) => cell.textContent || '') })); ` +
      `const stat = (name) => { const row = document.querySelector('.blitz-stat-row[data-stat="' + name + '"]'); ` +
      `return row ? { count: (row.querySelector('.blitz-stat-count') || {}).textContent || '', ` +
      `points: (row.querySelector('.blitz-stat-points') || {}).textContent || '' } : null; }; ` +
      `return { visible: !!overlay && !overlay.hidden, title: (document.querySelector('.blitz-results-title') || {}).textContent || '', ` +
      `score: (document.querySelector('.blitz-results-score-value') || {}).textContent || '', ` +
      `subtitle: (document.querySelector('.blitz-results-subtitle') || {}).textContent || '', ` +
      `kills: stat('kills'), chests: stat('chests'), loot: stat('loot'), rows, ` +
      `rank: (document.querySelector('.blitz-results-rank') || {}).textContent || '', ` +
      `resultsOpen: window.__snakeArenaDebug.state().resultsOpen, ` +
      `restartButton: !!document.querySelector('.blitz-results-button[data-action="restart"]'), ` +
      `garageButton: (() => { const b = document.querySelector('.blitz-results-button[data-action="garage"]'); return b ? b.textContent.trim() : ''; })(), ` +
      `summary: Object.fromEntries([...document.querySelectorAll('.blitz-summary-row')].map((row) => [row.dataset.summary || '', (row.querySelector('.blitz-summary-value') || {}).textContent || ''])), ` +
      `menuButton: !!document.querySelector('.blitz-results-button[data-action="menu"]') }; })()`,
  );
  const blitzRowsSorted = blitzResultsUi.rows.every((row, index, list) => {
    if (index === 0) return true;
    const prev = Number(list[index - 1].cells[2]);
    const cur = Number(row.cells[2]);
    return prev >= cur;
  });
  t.check(
    'Blitz: яркое «ВРЕМЯ ВЫШЛО!», итоги и таблица лидеров по очкам',
    blitzResultsUi.visible === true &&
      blitzResultsUi.resultsOpen === true &&
      blitzResultsUi.title === 'ВРЕМЯ ВЫШЛО!' &&
      blitzResultsUi.subtitle.includes('3:00') &&
      blitzResultsUi.score === String(Math.round(blitz.end.result.score)) &&
      blitzResultsUi.kills !== null &&
      blitzResultsUi.chests !== null &&
      blitzResultsUi.loot !== null &&
      blitzResultsUi.kills.count.startsWith(String(blitz.end.result.kills)) &&
      blitzResultsUi.chests.count.startsWith(String(blitz.end.result.chests)) &&
      blitzResultsUi.kills.points.includes(String(Math.round(blitz.end.result.killScore))) &&
      blitzResultsUi.chests.points.includes(String(Math.round(blitz.end.result.chestScore))) &&
      blitzResultsUi.loot.points.includes(String(Math.round(blitz.end.result.lootScore))) &&
      blitzResultsUi.rows.length >= 2 &&
      blitzResultsUi.rows.some((row) => row.player) &&
      blitzRowsSorted &&
      blitzResultsUi.restartButton === true &&
      blitzResultsUi.menuButton === true,
    {
      visible: blitzResultsUi.visible,
      title: blitzResultsUi.title,
      score: blitzResultsUi.score,
      subtitle: blitzResultsUi.subtitle,
      kills: blitzResultsUi.kills,
      chests: blitzResultsUi.chests,
      loot: blitzResultsUi.loot,
      rows: blitzResultsUi.rows.length,
      playerRow: blitzResultsUi.rows.find((row) => row.player) || null,
      rank: blitzResultsUi.rank,
      sorted: blitzRowsSorted,
      resultsOpen: blitzResultsUi.resultsOpen,
    },
    { visible: true, title: 'ВРЕМЯ ВЫШЛО!', rows: '>=2', playerRow: true, sorted: true, resultsOpen: true },
  );
  const blitzSummaryCoins = blitz.end.coins - blitz.start.coins;
  const blitzSummaryXp = blitz.end.xp - blitz.start.xp;
  const blitzSummaryTrophies = blitz.end.trophies - blitz.start.trophies;
  const expectedTrophyText = `${blitzSummaryTrophies >= 0 ? '+' : ''}${blitzSummaryTrophies}`;
  t.check(
    'Blitz: экран итогов Арены — макс. уровень, контракты, монеты, +XP, Δ Кубков и кнопка «В Гараж»',
    blitz.end.result.maxLevel >= 1 &&
      blitz.end.result.contracts >= 0 &&
      blitz.end.result.coins > 0 &&
      blitz.end.result.xp > 0 &&
      typeof blitz.end.result.trophies === 'number' &&
      blitzResultsUi.garageButton === 'В Гараж' &&
      blitzResultsUi.summary.maxLevel === `Ур. ${blitz.end.result.maxLevel}` &&
      blitzResultsUi.summary.contracts === String(blitz.end.result.contracts) &&
      blitzResultsUi.summary.coins === `+${blitzSummaryCoins}` &&
      blitzResultsUi.summary.xp === `+${blitzSummaryXp} XP` &&
      blitzResultsUi.summary.trophies === expectedTrophyText &&
      blitzSummaryCoins > 0 &&
      blitzSummaryXp > 0,
    {
      result: blitz.end.result,
      summary: blitzResultsUi.summary,
      garageButton: blitzResultsUi.garageButton,
      actualDeltas: { coins: blitzSummaryCoins, xp: blitzSummaryXp, trophies: blitzSummaryTrophies },
    },
    {
      maxLevel: `Ур. ${blitz.end.result.maxLevel}`,
      contracts: String(blitz.end.result.contracts),
      coins: `+${blitzSummaryCoins}`,
      xp: `+${blitzSummaryXp} XP`,
      trophies: expectedTrophyText,
      garageButton: 'В Гараж',
    },
  );
  const blitzPaused = await r.state();
  t.check(
    'Blitz: на экране итогов HUD-кнопки скрыты, результаты открыты',
    blitzPaused.resultsOpen === true &&
      blitzPaused.phase === 'game' &&
      blitzPaused.finished === true,
    { phase: blitzPaused.phase, resultsOpen: blitzPaused.resultsOpen, finished: blitzPaused.finished },
    { phase: 'game', resultsOpen: true, finished: true },
  );
  // --- Этап 7В: кнопка «В Гараж» на итогах Blitz ---
  await r.tapSelector('.blitz-results-button[data-action="garage"]');
  const afterBlitzGarage = await r.waitState(
    '«В Гараж» с итогов Blitz',
    (state) =>
      state.phase === 'menu' &&
      state.menuOpen === true &&
      state.garageOpen === true &&
      state.resultsOpen === false &&
      state.defeatOpen === false &&
      state.pauseOpen === false,
    8000,
  );
  const afterBlitzGarageUi = await r.evaluate(
    `(() => { const o = document.querySelector('.blitz-results-overlay'); const g = document.querySelector('.garage-overlay'); ` +
      `const root = document.getElementById('app'); const visible = (el) => !!el && !el.hidden && el.getClientRects().length > 0; ` +
      `return { resultsHidden: !!o && o.hidden, garageVisible: visible(g), rootResults: root ? root.dataset.results : '', ` +
      `tab: window.__snakeArenaDebug.state().tab }; })()`,
  );
  t.check(
    'Blitz: «В Гараж» закрывает итоги и открывает Гараж из меню',
    afterBlitzGarage.phase === 'menu' &&
      afterBlitzGarage.menuOpen === true &&
      afterBlitzGarage.garageOpen === true &&
      afterBlitzGarage.resultsOpen === false &&
      afterBlitzGarage.defeatOpen === false &&
      afterBlitzGarage.pauseOpen === false &&
      afterBlitzGarageUi.resultsHidden === true &&
      afterBlitzGarageUi.garageVisible === true &&
      afterBlitzGarageUi.rootResults === '0' &&
      afterBlitzGarageUi.tab === 'game',
    { state: { phase: afterBlitzGarage.phase, menuOpen: afterBlitzGarage.menuOpen, garageOpen: afterBlitzGarage.garageOpen, resultsOpen: afterBlitzGarage.resultsOpen, tab: afterBlitzGarageUi.tab }, ui: afterBlitzGarageUi },
    { phase: 'menu', menuOpen: true, garageOpen: true, resultsOpen: false, resultsHidden: true, garageVisible: true },
  );
  await r.tapSelector('.garage-close');
  await r.waitState(
    'закрытие гаража после итогов Blitz',
    (state) => state.phase === 'menu' && state.menuOpen && !state.garageOpen,
    6000,
  );

  // Повторный Blitz из меню (rAF заморожен) — второй экран итогов для проверки «Играть снова».
  const blitzSecondStart = await startModeFromMenu(r, 'treasure', 'treasure', { freeze: true });
  const blitzSecond = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; d.setPlayerInvulnerable(true); let chunks = 0, steps = 0; ` +
      `while (chunks < 700) { let s = d.state(); if (s.perkOpen) { d.choosePerk(0); s = d.state(); } ` +
      `if (s.finished) break; steps += d.advance(0.5); chunks++; } ` +
      `let end = d.state(); if (end.perkOpen) { d.choosePerk(0); end = d.state(); } ` +
      `if (!end.finished) { d.advance(Math.max(0.1, end.timeLeft + 0.2)); end = d.state(); } ` +
      `if (end.perkOpen) { d.choosePerk(0); end = d.state(); } d.setPlayerInvulnerable(false); ` +
      `return { steps, chunks, finished: end.finished, resultsOpen: end.resultsOpen, mode: end.mode, ` +
      `runId: end.runId, runs: end.save.stats.runs, lastRunId: end.save.lastRunId, timeLeft: end.timeLeft }; })()`,
    120000,
  );
  t.check(
    'Blitz: повторный запуск из меню после «В Гараж» завершается и открывает итоги',
    blitzSecondStart.mode === 'treasure' &&
      blitzSecond.finished === true &&
      blitzSecond.resultsOpen === true &&
      blitzSecond.mode === 'treasure' &&
      blitzSecond.runId === null &&
      blitzSecond.timeLeft === 0 &&
      blitzSecond.runs === blitz.end.runs + 1 &&
      blitzSecond.lastRunId === blitzSecondStart.runId,
    { start: { runId: blitzSecondStart.runId, mode: blitzSecondStart.mode }, end: blitzSecond },
    { finished: true, resultsOpen: true, runId: null, runs: blitz.end.runs + 1 },
  );
  const blitzPaused2 = await r.state();
  const blitzPaused2Ui = await r.evaluate(
    `(() => { const o = document.querySelector('.blitz-results-overlay'); const pause = document.querySelector('.pause-hud-button'); ` +
      `const boost = document.querySelector('.boost-button'); return { resultsVisible: !!o && !o.hidden, ` +
      `pauseHidden: pause ? pause.hidden : null, boostHidden: boost ? boost.hidden : null }; })()`,
  );
  t.check(
    'Blitz: после повторного финиша итоги открыты, HUD-кнопки скрыты',
    blitzPaused2.resultsOpen === true &&
      blitzPaused2.phase === 'game' &&
      blitzPaused2.finished === true &&
      blitzPaused2.save.stats.runs === blitz.end.runs + 1 &&
      blitzPaused2Ui.resultsVisible === true &&
      blitzPaused2Ui.pauseHidden === true &&
      blitzPaused2Ui.boostHidden === true,
    { phase: blitzPaused2.phase, resultsOpen: blitzPaused2.resultsOpen, ui: blitzPaused2Ui, runs: blitzPaused2.save.stats.runs },
    { phase: 'game', resultsOpen: true, resultsVisible: true, pauseHidden: true, boostHidden: true },
  );
  await r.tapSelector('.blitz-results-button[data-action="restart"]');
  const blitzRestart = await r.waitState(
    '«Играть снова» в Blitz',
    (state) =>
      state.phase === 'game' &&
      !state.resultsOpen &&
      state.mode === 'treasure' &&
      state.finished === false &&
      state.timeLeft > 170 &&
      state.runId !== null &&
      state.runId !== blitz.start.runId,
    8000,
  );
  const blitzRestartReward = (blitzRestart.coins - blitzPaused2.coins) - (blitzRestart.coinsCollected - blitzPaused2.coinsCollected);
  t.check(
    'Blitz: «Играть снова» начинает новый забег без повторного начисления',
    blitzRestart.mode === 'treasure' &&
      blitzRestart.finished === false &&
      blitzRestart.timeLeft > 170 &&
      blitzRestart.resultsOpen === false &&
      blitzRestart.save.stats.runs === blitzPaused2.save.stats.runs &&
      blitzRestart.save.lastRunId === blitzPaused2.save.lastRunId &&
      blitzRestartReward === 0,
    {
      newRunId: blitzRestart.runId,
      timeLeft: round(blitzRestart.timeLeft, 2),
      runsBefore: blitzPaused2.save.stats.runs,
      runsAfter: blitzRestart.save.stats.runs,
      lastRunIdBefore: blitzPaused2.save.lastRunId,
      lastRunIdAfter: blitzRestart.save.lastRunId,
      extraCoinsWithoutSignal: blitzRestartReward,
      resultsOpen: blitzRestart.resultsOpen,
    },
    { finished: false, timeLeft: '>170', resultsOpen: false, runsUnchanged: true, extraCoinsWithoutSignal: 0 },
  );

  // --- Campaign ---
  await r.openApp('/?skipSplash=1&e2e=1', {
    clearStorage: true,
    width: VIEWPORT_PORTRAIT.width,
    height: VIEWPORT_PORTRAIT.height,
  });
  const campStart = await startModeFromMenu(r, 'campaign', 'campaign', { freeze: true });
  t.check(
    'Campaign стартует с уровня 1 в фазе collect',
    campStart.mode === 'campaign' &&
      campStart.campaign.active === true &&
      campStart.campaign.level === 1 &&
      campStart.campaign.phase === 'collect' &&
      campStart.campaign.targetMass === 400 &&
      campStart.campaign.lives === 3 &&
      campStart.campaign.boss === null,
    campStart.campaign,
    { level: 1, phase: 'collect', targetMass: 400, lives: 3, boss: null },
  );
  const campCollect = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const before = d.state(); const spawned = d.spawnCrystalsAhead(10); ` +
      `let steps = 0, perkCards = 0, perkChosen = 0, perkOverlayVisible = false, perkOffer = [], perkOwned = 0; ` +
      `for (let i = 0; i < 30; i++) { steps += d.advance(0.25); let s = d.state(); ` +
      `if (s.perkOpen) { ` +
      `if (perkChosen === 0) { const overlay = document.querySelector('.perk-overlay'); ` +
      `perkOverlayVisible = overlay ? !overlay.hidden : false; ` +
      `perkCards = document.querySelectorAll('.perk-card').length; perkOffer = s.perkOffer.slice(); ` +
      `const cards = document.querySelectorAll('.perk-card'); if (cards.length === 3) cards[0].click(); ` +
      `const afterClick = d.state(); if (!afterClick.perkOpen) perkChosen = 1; else if (d.choosePerk(0)) perkChosen = 1; } ` +
      `s = d.state(); } ` +
      `if (s.campaign.phase === 'siren') break; } const after = d.state(); ` +
      `return { spawned, steps, perkCards, perkChosen, perkOverlayVisible, perkOffer, ` +
      `before: { crystals: before.crystalsCollected, mass: before.campaign.mass, phase: before.campaign.phase }, ` +
      `after: { crystals: after.crystalsCollected, mass: after.campaign.mass, targetMass: after.campaign.targetMass, ` +
      `phase: after.campaign.phase, level: after.campaign.level, runId: after.runId, perkOpen: after.perkOpen } }; })()`,
  );
  const campCrystalDelta = campCollect.after.crystals - campCollect.before.crystals;
  t.check(
    'Campaign: сбор кристаллов доводит массу до цели → фаза siren',
    campCollect.spawned === 10 &&
      campCrystalDelta === 10 &&
      campCollect.after.mass >= campCollect.after.targetMass &&
      campCollect.after.phase === 'siren' &&
      campCollect.after.level === 1,
    { spawned: campCollect.spawned, crystalsDelta: campCrystalDelta, mass: campCollect.after.mass, targetMass: campCollect.after.targetMass, phase: campCollect.after.phase },
    { spawned: 10, crystalsDelta: 10, mass: '>= targetMass', phase: 'siren' },
  );
  t.check(
    'Campaign: на Ур. 3 открывается выбор перка 1 из 3 (3 карточки, тап по карточке продолжает забег)',
    campCollect.perkChosen === 1 &&
      campCollect.perkCards === 3 &&
      campCollect.perkOverlayVisible === true &&
      new Set(campCollect.perkOffer.filter((id) => typeof id === 'string' && id.length > 0)).size === 3 &&
      campCollect.after.perkOpen === false &&
      campCollect.after.phase === 'siren',
    {
      perkChosen: campCollect.perkChosen,
      perkCards: campCollect.perkCards,
      perkOverlayVisible: campCollect.perkOverlayVisible,
      perkOffer: campCollect.perkOffer,
      phase: campCollect.after.phase,
    },
    { perkChosen: 1, perkCards: 3, perkOverlayVisible: true, offer: '3 разных', phase: 'siren' },
  );
  const campBoss = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; let steps = 0; for (let i = 0; i < 60; i++) { ` +
      `steps += d.advance(0.1); const s = d.state(); if (s.campaign.phase === 'boss') break; } ` +
      `const s = d.state(); return { steps, phase: s.campaign.phase, level: s.campaign.level, lives: s.campaign.lives, ` +
      `boss: s.campaign.boss, runId: s.runId, worldTime: s.worldTime, coins: s.coins, collected: s.coinsCollected, ` +
      `runs: s.save.stats.runs, lastRunId: s.save.lastRunId }; })()`,
  );
  t.check(
    'Campaign: через сирену появляется босс уровня 1 (iron-ram)',
    campBoss.phase === 'boss' &&
      campBoss.level === 1 &&
      campBoss.lives === 3 &&
      campBoss.boss !== null &&
      campBoss.boss.kind === 'iron-ram' &&
      campBoss.boss.armor === 3 &&
      campBoss.boss.maxArmor === 3 &&
      campBoss.boss.defeated === false &&
      campBoss.steps > 0 &&
      campBoss.steps <= 240,
    { phase: campBoss.phase, level: campBoss.level, lives: campBoss.lives, boss: campBoss.boss, steps: campBoss.steps },
    { phase: 'boss', level: 1, bossKind: 'iron-ram', armor: 3, steps: '<=240' },
  );
  const campBossRunId = campBoss.runId;

  await r.tapSelector('.pause-hud-button');
  const campPausedBoss = await r.waitState('пауза в бою с боссом', (state) => state.phase === 'pause' && state.pauseOpen);
  await r.tapSelector('.pause-overlay button[data-action="restart"]');
  const campRestartBoss = await r.waitState(
    '«Заново» в кампании (фаза boss)',
    (state) =>
      state.phase === 'game' &&
      !state.pauseOpen &&
      state.mode === 'campaign' &&
      state.campaign.phase === 'collect' &&
      state.campaign.level === 1 &&
      state.runId !== null &&
      state.runId !== campBossRunId &&
      state.save.lastRunId === campBossRunId,
    7000,
  );
  const campRewardRestart = (campRestartBoss.coins - campPausedBoss.coins) - (campRestartBoss.coinsCollected - campPausedBoss.coinsCollected);
  t.check(
    'Campaign: рестарт в бою не удваивает награды и статистику',
    campRestartBoss.campaign.phase === 'collect' &&
      campRestartBoss.campaign.level === 1 &&
      campRestartBoss.campaign.boss === null &&
      campRestartBoss.save.stats.runs === campPausedBoss.save.stats.runs + 1 &&
      campRestartBoss.save.lastRunId === campBossRunId &&
      campRewardRestart === 0,
    {
      oldRunId: campBossRunId,
      newRunId: campRestartBoss.runId,
      runsBefore: campPausedBoss.save.stats.runs,
      runsAfter: campRestartBoss.save.stats.runs,
      lastRunId: campRestartBoss.save.lastRunId,
      extraCoinsWithoutSignal: campRewardRestart,
      campaign: { phase: campRestartBoss.campaign.phase, level: campRestartBoss.campaign.level, boss: campRestartBoss.campaign.boss },
    },
    { phase: 'collect', level: 1, boss: null, runsDelta: 1, extraCoinsWithoutSignal: 0 },
  );

  const campAgain = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const before = d.state(); const spawned = d.spawnCrystalsAhead(10); ` +
      `let steps = 0; for (let i = 0; i < 200; i++) { steps += d.advance(0.1); let s = d.state(); ` +
      `if (s.perkOpen) { d.choosePerk(0); s = d.state(); } ` +
      `if (s.campaign.phase === 'boss') break; } const s = d.state(); ` +
      `return { spawned, steps, phase: s.campaign.phase, level: s.campaign.level, lives: s.campaign.lives, ` +
      `boss: s.campaign.boss, runId: s.runId, runs: s.save.stats.runs, coins: s.coins, collected: s.coinsCollected, ` +
      `mass: s.campaign.mass, before: { phase: before.campaign.phase, runId: before.runId, runs: before.save.stats.runs } }; })()`,
  );
  t.check(
    'Campaign: повторный заход снова доходит до фазы boss',
    campAgain.phase === 'boss' &&
      campAgain.level === 1 &&
      campAgain.lives === 3 &&
      campAgain.boss !== null &&
      campAgain.boss.kind === 'iron-ram' &&
      campAgain.spawned === 10,
    { phase: campAgain.phase, level: campAgain.level, lives: campAgain.lives, boss: campAgain.boss, spawned: campAgain.spawned, steps: campAgain.steps },
    { phase: 'boss', level: 1, lives: 3, bossKind: 'iron-ram' },
  );

  const death = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const before = d.state(); let killed = 0; ` +
      `for (let i = 0; i < 3; i++) { if (d.killPlayer()) killed++; d.advance(0.1); } ` +
      `const s = d.state(); ` +
      `return { killed, steps: 18, chunks: 3, before: { runId: before.runId, runs: before.save.stats.runs, coins: before.coins, ` +
      `collected: before.coinsCollected, lives: before.campaign.lives, phase: before.campaign.phase, ` +
      `boss: before.campaign.boss, lastRunId: before.save.lastRunId }, after: { runId: s.runId, ` +
      `lastRunId: s.save.lastRunId, runs: s.save.stats.runs, coins: s.coins, collected: s.coinsCollected, ` +
      `lives: s.campaign.lives, phase: s.campaign.phase, level: s.campaign.level, boss: s.campaign.boss, ` +
      `worldTime: s.worldTime, activePointers: s.activePointers } }; })()`,
  );
  const deathReward = (death.after.coins - death.before.coins) - (death.after.collected - death.before.collected);
  t.check(
    'Campaign: смерть в бою → defeat, награды не начисляются/не удваиваются',
    death.before.phase === 'boss' &&
      death.after.phase === 'defeat' &&
      death.after.lives === 0 &&
      death.after.level === 1 &&
      death.before.runId !== null &&
      death.after.runId === null &&
      death.after.lastRunId === death.before.runId &&
      death.after.runs === death.before.runs + 1 &&
      deathReward === 0 &&
      death.after.activePointers === 0,
    {
      steps: death.steps,
      chunks: death.chunks,
      before: { phase: death.before.phase, lives: death.before.lives, runId: death.before.runId, runs: death.before.runs },
      after: { phase: death.after.phase, lives: death.after.lives, level: death.after.level, runId: death.after.runId, lastRunId: death.after.lastRunId, runs: death.after.runs, activePointers: death.after.activePointers },
      coinsBefore: death.before.coins,
      coinsAfter: death.after.coins,
      collectedBefore: death.before.collected,
      collectedAfter: death.after.collected,
      extraCoinsWithoutSignal: deathReward,
    },
    { phase: 'defeat', lives: 0, runId: null, runsDelta: 1, extraCoinsWithoutSignal: 0 },
  );

  const defeatState = await r.waitState(
    'экран поражения Кампании',
    (state) =>
      state.phase === 'game' &&
      state.campaign.phase === 'defeat' &&
      state.campaign.lives === 0 &&
      state.defeatOpen === true &&
      state.resultsOpen === true &&
      state.pauseOpen === false,
    5000,
  );
  const defeatLastRunId = death.after.lastRunId;
  const deathRuns = death.after.runs;
  const defeatUi = await r.evaluate(
    `(() => { const overlay = document.querySelector('.campaign-defeat-overlay'); ` +
      `const visible = (el) => !!el && !el.hidden && el.getClientRects().length > 0; ` +
      `const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); ` +
      `return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom, ` +
      `text: (el.textContent || '').trim() }; }; ` +
      `const title = document.querySelector('.campaign-defeat-title'); ` +
      `const summary = document.querySelector('.campaign-defeat-summary'); ` +
      `const pauseBtn = document.querySelector('.pause-hud-button'); ` +
      `const boostBtn = document.querySelector('.boost-button'); ` +
      `const restart = document.querySelector('.campaign-defeat-button[data-action="restart"]'); ` +
      `const garage = document.querySelector('.campaign-defeat-button[data-action="garage"]'); ` +
      `const menu = document.querySelector('.campaign-defeat-button[data-action="menu"]'); ` +
      `const actions = document.querySelector('.campaign-defeat-actions'); ` +
      `const gridColumns = actions ? getComputedStyle(actions).gridTemplateColumns : ''; ` +
      `const root = document.getElementById('app'); ` +
      `const st = window.__snakeArenaDebug.state(); ` +
      `return { overlayVisible: visible(overlay), title: title ? (title.textContent || '').trim() : '', ` +
      `summary: summary ? (summary.textContent || '').trim() : '', ` +
      `pauseVisible: visible(pauseBtn), boostVisible: visible(boostBtn), ` +
      `rootResults: root ? root.dataset.results : '', ` +
      `defeatOpen: st.defeatOpen, resultsOpen: st.resultsOpen, pauseOpen: st.pauseOpen, phase: st.phase, ` +
      `campaignPhase: st.campaign.phase, lives: st.campaign.lives, ` +
      `restart: box(restart), garage: box(garage), menu: box(menu), ` +
      `buttonCount: document.querySelectorAll('.campaign-defeat-button').length, ` +
      `gridColumns, gridColumnCount: gridColumns ? gridColumns.trim().split(/\\s+/).length : 0, ` +
      `viewport: { width: window.innerWidth, height: window.innerHeight } }; })()`,
  );
  const defeatButtonsOk =
    defeatUi.buttonCount === 3 &&
    defeatUi.restart !== null &&
    defeatUi.garage !== null &&
    defeatUi.menu !== null &&
    defeatUi.restart.text === 'Ещё раз' &&
    defeatUi.garage.text === 'В Гараж' &&
    defeatUi.menu.text === 'В меню' &&
    Math.abs(defeatUi.restart.y - defeatUi.garage.y) <= 1 &&
    defeatUi.restart.right <= defeatUi.garage.x + 0.5 &&
    defeatUi.restart.height >= 44 &&
    defeatUi.garage.height >= 44 &&
    defeatUi.restart.width >= 120 &&
    defeatUi.garage.width >= 120 &&
    Math.abs(defeatUi.restart.width - defeatUi.garage.width) <= 1 &&
    defeatUi.restart.x >= 0 &&
    defeatUi.garage.right <= defeatUi.viewport.width &&
    defeatUi.menu.y >= defeatUi.restart.bottom - 0.5 &&
    defeatUi.menu.height >= 44 &&
    defeatUi.menu.width >= defeatUi.restart.width * 1.8 &&
    defeatUi.menu.x >= 0 &&
    defeatUi.menu.right <= defeatUi.viewport.width &&
    defeatUi.menu.bottom <= defeatUi.viewport.height &&
    defeatUi.gridColumnCount === 2;
  t.check(
    'Campaign: после поражения — экран «ПОРАЖЕНИЕ», HUD скрыт, 3 кнопки',
    defeatState.defeatOpen === true &&
      defeatState.resultsOpen === true &&
      defeatUi.overlayVisible === true &&
      defeatUi.title === 'ПОРАЖЕНИЕ' &&
      defeatUi.summary.includes('Уровень 1') &&
      defeatUi.summary.includes('Очки') &&
      defeatUi.summary.includes('Убийства') &&
      defeatUi.pauseVisible === false &&
      defeatUi.boostVisible === false &&
      defeatUi.pauseOpen === false &&
      defeatUi.phase === 'game' &&
      defeatUi.campaignPhase === 'defeat' &&
      defeatUi.lives === 0 &&
      defeatUi.rootResults === '1' &&
      defeatUi.defeatOpen === true &&
      defeatUi.resultsOpen === true &&
      defeatButtonsOk,
    {
      state: { phase: defeatUi.phase, campaignPhase: defeatUi.campaignPhase, lives: defeatUi.lives, defeatOpen: defeatUi.defeatOpen, resultsOpen: defeatUi.resultsOpen, pauseOpen: defeatUi.pauseOpen },
      overlayVisible: defeatUi.overlayVisible,
      title: defeatUi.title,
      summary: defeatUi.summary,
      pauseVisible: defeatUi.pauseVisible,
      boostVisible: defeatUi.boostVisible,
      rootResults: defeatUi.rootResults,
      buttons: { count: defeatUi.buttonCount, restart: defeatUi.restart, garage: defeatUi.garage, menu: defeatUi.menu },
      gridColumns: defeatUi.gridColumns,
      viewport: defeatUi.viewport,
    },
    { title: 'ПОРАЖЕНИЕ', overlayVisible: true, pauseVisible: false, rootResults: '1', buttons: 'Ещё раз + В Гараж в одной строке, В меню ниже, 2 колонки на 390' },
  );

  const defeatModalGuard = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; ` +
      `const fireKey = (code) => { const ev = new KeyboardEvent('keydown', { code, key: code === 'Escape' ? 'Escape' : 'p', bubbles: true, cancelable: true }); ` +
      `window.dispatchEvent(ev); return ev.defaultPrevented; }; ` +
      `const escPrevented = fireKey('Escape'); const pPrevented = fireKey('KeyP'); ` +
      `const afterKeys = d.state(); ` +
      `Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); ` +
      `document.dispatchEvent(new Event('visibilitychange')); const during = d.state(); ` +
      `delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); ` +
      `const afterVisible = d.state(); ` +
      `const pauseOverlay = document.querySelector('.pause-overlay'); ` +
      `const defeatOverlay = document.querySelector('.campaign-defeat-overlay'); ` +
      `return { escPrevented, pPrevented, afterKeys: { phase: afterKeys.phase, pauseOpen: afterKeys.pauseOpen, defeatOpen: afterKeys.defeatOpen, resultsOpen: afterKeys.resultsOpen }, ` +
      `during: { phase: during.phase, pauseOpen: during.pauseOpen, defeatOpen: during.defeatOpen, resultsOpen: during.resultsOpen }, ` +
      `afterVisible: { phase: afterVisible.phase, pauseOpen: afterVisible.pauseOpen, defeatOpen: afterVisible.defeatOpen, resultsOpen: afterVisible.resultsOpen }, ` +
      `pauseOverlayVisible: !!pauseOverlay && !pauseOverlay.hidden, defeatOverlayVisible: !!defeatOverlay && !defeatOverlay.hidden, ` +
      `visibilityAfter: document.visibilityState }; })()`,
  );
  t.check(
    'Campaign: Esc/P/visibility не открывают паузу поверх экрана поражения',
    defeatModalGuard.afterKeys.phase === 'game' &&
      defeatModalGuard.afterKeys.pauseOpen === false &&
      defeatModalGuard.afterKeys.defeatOpen === true &&
      defeatModalGuard.during.phase === 'game' &&
      defeatModalGuard.during.pauseOpen === false &&
      defeatModalGuard.during.defeatOpen === true &&
      defeatModalGuard.afterVisible.phase === 'game' &&
      defeatModalGuard.afterVisible.pauseOpen === false &&
      defeatModalGuard.afterVisible.defeatOpen === true &&
      defeatModalGuard.pauseOverlayVisible === false &&
      defeatModalGuard.defeatOverlayVisible === true &&
      defeatModalGuard.visibilityAfter === 'visible',
    defeatModalGuard,
    { phase: 'game', pauseOpen: false, defeatOpen: true, pauseOverlayVisible: false, visibilityAfter: 'visible' },
  );

  await r.tapSelector('.campaign-defeat-button[data-action="restart"]');
  const afterDefeatRestart = await r.waitState(
    '«Ещё раз» на экране поражения',
    (state) =>
      state.phase === 'game' &&
      !state.pauseOpen &&
      !state.defeatOpen &&
      !state.resultsOpen &&
      state.mode === 'campaign' &&
      state.campaign.phase === 'collect' &&
      state.campaign.level === 1 &&
      state.campaign.lives === 3 &&
      state.runId !== null &&
      state.runId !== death.before.runId &&
      state.save.lastRunId === defeatLastRunId,
    7000,
  );
  const afterDefeatRestartUi = await r.evaluate(
    `(() => { const overlay = document.querySelector('.campaign-defeat-overlay'); ` +
      `const pauseBtn = document.querySelector('.pause-hud-button'); ` +
      `const root = document.getElementById('app'); ` +
      `const visible = (el) => !!el && !el.hidden && el.getClientRects().length > 0; ` +
      `return { overlayHidden: !!overlay && overlay.hidden, overlayVisible: visible(overlay), ` +
      `pauseVisible: visible(pauseBtn), rootResults: root ? root.dataset.results : '' }; })()`,
  );
  const defeatRestartReward =
    (afterDefeatRestart.coins - death.after.coins) -
    (afterDefeatRestart.coinsCollected - death.after.collected);
  t.check(
    'Campaign: «Ещё раз» перезапускает кампанию без удвоения статистики/наград',
    afterDefeatRestart.campaign.phase === 'collect' &&
      afterDefeatRestart.campaign.level === 1 &&
      afterDefeatRestart.campaign.lives === 3 &&
      afterDefeatRestart.save.stats.runs === deathRuns &&
      afterDefeatRestart.save.lastRunId === defeatLastRunId &&
      afterDefeatRestart.runId !== death.before.runId &&
      defeatRestartReward === 0 &&
      afterDefeatRestartUi.overlayHidden === true &&
      afterDefeatRestartUi.overlayVisible === false &&
      afterDefeatRestartUi.rootResults === '0' &&
      afterDefeatRestartUi.pauseVisible === true,
    {
      newRunId: afterDefeatRestart.runId,
      previousDefeatRunId: death.before.runId,
      runsBefore: deathRuns,
      runsAfter: afterDefeatRestart.save.stats.runs,
      lastRunIdBefore: defeatLastRunId,
      lastRunIdAfter: afterDefeatRestart.save.lastRunId,
      campaign: { phase: afterDefeatRestart.campaign.phase, level: afterDefeatRestart.campaign.level, lives: afterDefeatRestart.campaign.lives },
      extraCoinsWithoutSignal: defeatRestartReward,
      ui: afterDefeatRestartUi,
    },
    { phase: 'collect', level: 1, lives: 3, runsUnchanged: true, extraCoinsWithoutSignal: 0, overlayHidden: true, rootResults: '0' },
  );

  const forceCampaignDefeat = () =>
    r.evaluate(
      `(() => { const d = window.__snakeArenaDebug; const before = d.state(); ` +
        `const spawned = d.spawnCrystalsAhead(10); let steps = 0; ` +
        `for (let i = 0; i < 200; i++) { steps += d.advance(0.1); let s = d.state(); ` +
        `if (s.perkOpen) { d.choosePerk(0); s = d.state(); } ` +
        `if (s.campaign.phase === 'boss') break; } ` +
        `const inBoss = d.state(); let killed = 0; ` +
        `if (inBoss.campaign.phase === 'boss') { for (let i = 0; i < 3; i++) { if (d.killPlayer()) killed++; d.advance(0.1); } } ` +
        `const after = d.state(); return { spawned, steps, killed, ` +
        `before: { phase: before.campaign.phase, runId: before.runId, runs: before.save.stats.runs, coins: before.coins, collected: before.coinsCollected }, ` +
        `boss: { phase: inBoss.campaign.phase, level: inBoss.campaign.level, lives: inBoss.campaign.lives }, ` +
        `after: { phase: after.campaign.phase, level: after.campaign.level, lives: after.campaign.lives, runId: after.runId, ` +
        `lastRunId: after.save.lastRunId, runs: after.save.stats.runs, defeatOpen: after.defeatOpen, resultsOpen: after.resultsOpen, ` +
        `pauseOpen: after.pauseOpen, coins: after.coins, collected: after.coinsCollected } }; })()`,
    );

  // --- Ветка «В меню» с экрана поражения ---
  const secondDefeatRun = await forceCampaignDefeat();
  const secondDefeatState = await r.waitState(
    'второе поражение Кампании',
    (state) => state.campaign.phase === 'defeat' && state.defeatOpen === true && state.resultsOpen === true,
    5000,
  );
  await r.tapSelector('.campaign-defeat-button[data-action="menu"]');
  const afterDefeatMenu = await r.waitState(
    '«В меню» с экрана поражения',
    (state) =>
      state.phase === 'menu' &&
      state.menuOpen &&
      !state.garageOpen &&
      !state.pauseOpen &&
      !state.defeatOpen &&
      !state.resultsOpen &&
      state.tab === 'game',
    7000,
  );
  const afterDefeatMenuUi = await r.evaluate(
    `(() => { const overlay = document.querySelector('.campaign-defeat-overlay'); ` +
      `const pauseOverlay = document.querySelector('.pause-overlay'); const root = document.getElementById('app'); ` +
      `return { overlayHidden: !!overlay && overlay.hidden, pauseHidden: !!pauseOverlay && pauseOverlay.hidden, ` +
      `rootResults: root ? root.dataset.results : '' }; })()`,
  );
  t.check(
    'Campaign: «В меню» с экрана поражения закрывает его и открывает меню (как Back с результатов)',
    secondDefeatRun.boss.phase === 'boss' &&
      secondDefeatRun.after.phase === 'defeat' &&
      secondDefeatRun.killed === 3 &&
      secondDefeatState.defeatOpen === true &&
      afterDefeatMenu.phase === 'menu' &&
      afterDefeatMenu.menuOpen === true &&
      afterDefeatMenu.garageOpen === false &&
      afterDefeatMenu.defeatOpen === false &&
      afterDefeatMenu.resultsOpen === false &&
      afterDefeatMenu.pauseOpen === false &&
      afterDefeatMenuUi.overlayHidden === true &&
      afterDefeatMenuUi.pauseHidden === true &&
      afterDefeatMenuUi.rootResults === '0',
    {
      secondDefeat: { boss: secondDefeatRun.boss, after: secondDefeatRun.after, killed: secondDefeatRun.killed },
      afterMenu: { phase: afterDefeatMenu.phase, menuOpen: afterDefeatMenu.menuOpen, tab: afterDefeatMenu.tab, defeatOpen: afterDefeatMenu.defeatOpen, resultsOpen: afterDefeatMenu.resultsOpen },
      ui: afterDefeatMenuUi,
    },
    { phase: 'menu', menuOpen: true, tab: 'game', defeatOpen: false, overlayHidden: true, rootResults: '0' },
  );

  // --- Ветка «В Гараж» с экрана поражения ---
  const thirdCampaign = await startModeFromMenu(r, 'campaign', 'campaign', { freeze: true });
  const thirdDefeatRun = await forceCampaignDefeat();
  const thirdDefeatState = await r.waitState(
    'третье поражение Кампании',
    (state) => state.campaign.phase === 'defeat' && state.defeatOpen === true && state.resultsOpen === true,
    5000,
  );
  const garageButtonRect = await r.tapSelector('.campaign-defeat-button[data-action="garage"]');
  const afterDefeatGarage = await r.waitState(
    '«В Гараж» с экрана поражения',
    (state) =>
      state.phase === 'menu' &&
      state.menuOpen &&
      state.garageOpen &&
      !state.pauseOpen &&
      !state.defeatOpen &&
      !state.resultsOpen &&
      state.tab === 'game',
    7000,
  );
  const afterDefeatGarageUi = await r.evaluate(
    `(() => { const overlay = document.querySelector('.campaign-defeat-overlay'); ` +
      `const garage = document.querySelector('.garage-overlay'); const root = document.getElementById('app'); ` +
      `const visible = (el) => !!el && !el.hidden && el.getClientRects().length > 0; ` +
      `return { overlayHidden: !!overlay && overlay.hidden, garageVisible: visible(garage), ` +
      `rootResults: root ? root.dataset.results : '' }; })()`,
  );
  t.check(
    'Campaign: «В Гараж» с экрана поражения закрывает его и открывает Гараж',
    thirdCampaign.campaign.phase === 'collect' &&
      thirdDefeatRun.boss.phase === 'boss' &&
      thirdDefeatRun.after.phase === 'defeat' &&
      thirdDefeatRun.killed === 3 &&
      thirdDefeatState.defeatOpen === true &&
      garageButtonRect.text === 'В Гараж' &&
      afterDefeatGarage.phase === 'menu' &&
      afterDefeatGarage.menuOpen === true &&
      afterDefeatGarage.garageOpen === true &&
      afterDefeatGarage.defeatOpen === false &&
      afterDefeatGarage.resultsOpen === false &&
      afterDefeatGarage.pauseOpen === false &&
      afterDefeatGarageUi.overlayHidden === true &&
      afterDefeatGarageUi.garageVisible === true &&
      afterDefeatGarageUi.rootResults === '0',
    {
      thirdStart: { phase: thirdCampaign.campaign.phase, level: thirdCampaign.campaign.level },
      thirdDefeat: { boss: thirdDefeatRun.boss, after: thirdDefeatRun.after, killed: thirdDefeatRun.killed },
      afterGarage: { phase: afterDefeatGarage.phase, menuOpen: afterDefeatGarage.menuOpen, garageOpen: afterDefeatGarage.garageOpen, defeatOpen: afterDefeatGarage.defeatOpen, resultsOpen: afterDefeatGarage.resultsOpen },
      ui: afterDefeatGarageUi,
      button: garageButtonRect.text,
    },
    { phase: 'menu', menuOpen: true, garageOpen: true, defeatOpen: false, overlayHidden: true, garageVisible: true },
  );
  await r.tapSelector('.garage-close');
  const afterDefeatGarageClose = await r.waitState(
    'закрытие гаража после «В Гараж»',
    (state) => state.phase === 'menu' && state.menuOpen && !state.garageOpen,
    6000,
  );
  t.check(
    'Campaign: после «В Гараж» гараж закрывается штатно, меню остаётся',
    afterDefeatGarageClose.phase === 'menu' &&
      afterDefeatGarageClose.menuOpen === true &&
      afterDefeatGarageClose.garageOpen === false &&
      afterDefeatGarageClose.defeatOpen === false,
    { phase: afterDefeatGarageClose.phase, menuOpen: afterDefeatGarageClose.menuOpen, garageOpen: afterDefeatGarageClose.garageOpen },
    { phase: 'menu', menuOpen: true, garageOpen: false },
  );

  // --- Classic ---
  await r.openApp('/?skipSplash=1&e2e=1', {
    clearStorage: true,
    width: VIEWPORT_PORTRAIT.width,
    height: VIEWPORT_PORTRAIT.height,
  });
  const classicStart = await startModeFromMenu(r, 'classic', 'classic', { freeze: true });
  t.check(
    'Classic стартует из меню',
    classicStart.phase === 'game' && classicStart.mode === 'classic' && classicStart.runId !== null,
    { phase: classicStart.phase, mode: classicStart.mode, runId: classicStart.runId },
    { phase: 'game', mode: 'classic', runId: 'string' },
  );
  const classicCollect = await r.evaluate(
    `(() => { const d = window.__snakeArenaDebug; const s0 = d.state(); const spawned = d.spawnCoinsAhead(10, 0.5); ` +
      `let steps = 0; for (let i = 0; i < 10; i++) { steps += d.advance(0.5); const s = d.state(); ` +
      `if (s.coinsCollected - s0.coinsCollected >= spawned) break; } d.openPause(); const s1 = d.state(); ` +
      `return { spawned, steps, s0: { coins: s0.coins, collected: s0.coinsCollected, runs: s0.save.stats.runs }, ` +
      `s1: { coins: s1.coins, collected: s1.coinsCollected, runs: s1.save.stats.runs, runId: s1.runId, ` +
      `phase: s1.phase, pauseOpen: s1.pauseOpen } }; })()`,
  );
  const classicCollected = classicCollect.s1.collected - classicCollect.s0.collected;
  const classicCoins = classicCollect.s1.coins - classicCollect.s0.coins;
  t.check(
    'Classic: сбор монет и постановка на паузу',
    classicCollect.spawned === 10 && classicCollected === 10 && classicCoins === 10 && classicCollect.s1.phase === 'pause',
    { spawned: classicCollect.spawned, collectedDelta: classicCollected, coinsDelta: classicCoins, phase: classicCollect.s1.phase },
    { spawned: 10, collectedDelta: 10, coinsDelta: 10, phase: 'pause' },
  );
  const classicOldRun = classicCollect.s1.runId;
  const classicRuns = classicCollect.s1.runs;
  await r.tapSelector('.pause-overlay button[data-action="restart"]');
  const classicRestart = await r.waitState(
    '«Заново» в Classic',
    (state) =>
      state.phase === 'game' &&
      !state.pauseOpen &&
      state.mode === 'classic' &&
      state.runId !== null &&
      state.runId !== classicOldRun &&
      state.save.lastRunId === classicOldRun,
  );
  const classicReward = (classicRestart.coins - classicCollect.s1.coins) - (classicRestart.coinsCollected - classicCollect.s1.collected);
  t.check(
    'Classic: рестарт создаёт новый забег без двойного начисления',
    classicRestart.mode === 'classic' &&
      classicRestart.save.stats.runs === classicRuns + 1 &&
      classicRestart.save.lastRunId === classicOldRun &&
      classicRestart.runId !== classicOldRun &&
      classicReward === 0,
    {
      oldRunId: classicOldRun,
      newRunId: classicRestart.runId,
      runsBefore: classicRuns,
      runsAfter: classicRestart.save.stats.runs,
      lastRunId: classicRestart.save.lastRunId,
      extraCoinsWithoutSignal: classicReward,
    },
    { runsDelta: 1, newRunId: '!= old', extraCoinsWithoutSignal: 0 },
  );

  t.metric('blitz', {
    timeLeftStart: round(blitzStart.timeLeft, 2),
    timerBefore: round(timerBefore.before, 2),
    timerAfterAdvance: round(timerBefore.after, 2),
    steps: blitz.steps,
    chunks: blitz.chunks,
    spawnedCoins: blitz.spawnedCoins,
    coinsCollected: blitzCollected,
    resultScore: blitz.end.result.score,
    resultMass: round(blitz.end.result.mass, 2),
    bestBlitzScore: blitz.end.best.blitzScore,
    runsBefore: blitz.start.runs,
    runsAfter: blitz.end.runs,
    lastRunId: blitz.end.lastRunId,
    extraAfterFinish: { runs: blitzExtra.after.runs, best: blitzExtra.after.best },
    restart: { newRunId: blitzRestart.runId, timeLeft: round(blitzRestart.timeLeft, 2), runsAfter: blitzRestart.save.stats.runs },
  });
  t.metric('campaign', {
    startLevel: campStart.campaign.level,
    startTargetMass: campStart.campaign.targetMass,
    collect: { spawned: campCollect.spawned, crystalsDelta: campCrystalDelta, mass: round(campCollect.after.mass, 2), phase: campCollect.after.phase },
    boss: { phase: campBoss.phase, kind: campBoss.boss ? campBoss.boss.kind : null, armor: campBoss.boss ? campBoss.boss.armor : null, steps: campBoss.steps },
    restartInBoss: { newRunId: campRestartBoss.runId, runsDelta: campRestartBoss.save.stats.runs - campPausedBoss.save.stats.runs, extraCoinsWithoutSignal: campRewardRestart },
    death: {
      steps: death.steps,
      chunks: death.chunks,
      phase: death.after.phase,
      lives: death.after.lives,
      runsDelta: death.after.runs - death.before.runs,
      extraCoinsWithoutSignal: deathReward,
      runId: death.after.runId,
    },
    restartAfterDefeat: {
      newRunId: afterDefeatRestart.runId,
      level: afterDefeatRestart.campaign.level,
      phase: afterDefeatRestart.campaign.phase,
      runsDelta: afterDefeatRestart.save.stats.runs - deathRuns,
      extraCoinsWithoutSignal: defeatRestartReward,
    },
    defeatUi: {
      title: defeatUi.title,
      pauseVisible: defeatUi.pauseVisible,
      boostVisible: defeatUi.boostVisible,
      gridColumns: defeatUi.gridColumns,
      restart: defeatUi.restart,
      garage: defeatUi.garage,
      menu: defeatUi.menu,
      modalGuard: defeatModalGuard,
    },
    defeatMenu: {
      phase: afterDefeatMenu.phase,
      menuOpen: afterDefeatMenu.menuOpen,
      defeatOpen: afterDefeatMenu.defeatOpen,
      ui: afterDefeatMenuUi,
    },
    defeatGarage: {
      phase: afterDefeatGarage.phase,
      menuOpen: afterDefeatGarage.menuOpen,
      garageOpen: afterDefeatGarage.garageOpen,
      defeatOpen: afterDefeatGarage.defeatOpen,
      ui: afterDefeatGarageUi,
    },
  });
  t.metric('classic', {
    startRunId: classicStart.runId,
    coinsCollected: classicCollected,
    oldRunId: classicOldRun,
    newRunId: classicRestart.runId,
    runsBefore: classicRuns,
    runsAfter: classicRestart.save.stats.runs,
    extraCoinsWithoutSignal: classicReward,
  });
}

function horizontalOk(layout) {
  return (
    layout.docScrollWidth <= layout.innerWidth &&
    layout.bodyScrollWidth <= layout.innerWidth &&
    layout.appScrollWidth <= layout.innerWidth
  );
}

async function scenarioLandscape(r, t) {
  await r.setViewport(VIEWPORT_PORTRAIT.width, VIEWPORT_PORTRAIT.height);
  const menuState = await r.openApp('/?skipSplash=1&e2e=1', {
    clearStorage: true,
    width: VIEWPORT_PORTRAIT.width,
    height: VIEWPORT_PORTRAIT.height,
  });
  t.check(
    'портрет 390×844: меню открыто на вкладке «Игра»',
    menuState.phase === 'menu' && menuState.menuOpen && menuState.tab === 'game',
    { phase: menuState.phase, menuOpen: menuState.menuOpen, tab: menuState.tab },
    { phase: 'menu', tab: 'game' },
  );
  const portraitLayout = await r.layoutInfo();
  t.check(
    'портрет 390×844: нет горизонтального скролла',
    portraitLayout.innerWidth === 390 &&
      portraitLayout.innerHeight === 844 &&
      portraitLayout.dpr === 2 &&
      horizontalOk(portraitLayout),
    portraitLayout,
    { innerWidth: 390, innerHeight: 844, dpr: 2, horizontalScroll: false },
  );
  const menuShot = await r.screenshot('menu-portrait.png', VIEWPORT_PORTRAIT.width, VIEWPORT_PORTRAIT.height);
  t.check(
    'скриншот menu-portrait.png снят 390×844',
    menuShot.width === 390 && menuShot.height === 844 && menuShot.bytes > 10000,
    menuShot,
    { width: 390, height: 844, bytes: '>10000' },
  );

  await r.setViewport(VIEWPORT_LANDSCAPE.width, VIEWPORT_LANDSCAPE.height);
  await r.waitFor(
    'ландшафт 844×390 применён',
    `window.innerWidth === 844 && window.innerHeight === 390`,
    (value) => value === true,
    4000,
    40,
  );
  await sleep(200);
  const landscapeMenuLayout = await r.layoutInfo();
  t.check(
    'ландшафт 844×390: меню без горизонтального скролла',
    landscapeMenuLayout.innerWidth === 844 &&
      landscapeMenuLayout.innerHeight === 390 &&
      landscapeMenuLayout.dpr === 2 &&
      horizontalOk(landscapeMenuLayout),
    landscapeMenuLayout,
    { innerWidth: 844, innerHeight: 390, dpr: 2, horizontalScroll: false },
  );

  await startModeFromMenu(r, 'classic', 'classic');
  const gameLayout = await r.layoutInfo();
  t.check(
    'ландшафт 844×390: игровое поле без горизонтального скролла',
    gameLayout.innerWidth === 844 &&
      gameLayout.innerHeight === 390 &&
      gameLayout.dpr === 2 &&
      horizontalOk(gameLayout),
    gameLayout,
    { innerWidth: 844, innerHeight: 390, dpr: 2, horizontalScroll: false },
  );
  const boostRect = await r.waitRect('.boost-button');
  const pauseRect = await r.waitRect('.pause-hud-button');
  const buttonsDom = await r.evaluate(
    `(() => { const boost = document.querySelector('.boost-button'); const pause = document.querySelector('.pause-hud-button'); ` +
      `return { boostHidden: boost ? boost.hidden : null, pauseHidden: pause ? pause.hidden : null, ` +
      `boostLabel: boost ? boost.textContent.trim() : null }; })()`,
  );
  t.check(
    'ландшафт: кнопки BOOST и паузы видимы и в пределах экрана',
    buttonsDom.boostHidden === false &&
      buttonsDom.pauseHidden === false &&
      boostRect.width >= 44 &&
      boostRect.height >= 44 &&
      boostRect.cx > 0 &&
      boostRect.cx < VIEWPORT_LANDSCAPE.width &&
      boostRect.cy > 0 &&
      boostRect.cy < VIEWPORT_LANDSCAPE.height &&
      pauseRect.width >= 44 &&
      pauseRect.height >= 44 &&
      pauseRect.cx > 0 &&
      pauseRect.cx < VIEWPORT_LANDSCAPE.width &&
      pauseRect.cy > 0 &&
      pauseRect.cy < VIEWPORT_LANDSCAPE.height &&
      buttonsDom.boostLabel.includes('BOOST'),
    { boost: boostRect, pause: pauseRect, dom: buttonsDom },
    { boostVisible: true, pauseVisible: true, insideViewport: true },
  );

  const joyId = r.touchSeq++;
  await r.touchStart(joyId, 220, 230);
  await r.touchMove(joyId, 260, 210);
  const expectedAngle = Math.atan2(210 - 230, 260 - 220);
  const joyState = await r.state();
  t.check(
    'ландшафт: джойстик активен в игровом поле',
    joyState.phase === 'game' &&
      joyState.joystick.active === true &&
      joyState.steer === true &&
      joyState.steerAngle !== null &&
      Math.abs(angleDiff(joyState.steerAngle, expectedAngle)) < 1e-6 &&
      joyState.activePointers === 1,
    { phase: joyState.phase, joystick: joyState.joystick, steer: joyState.steer, steerAngle: joyState.steerAngle, expectedAngle },
    { joystickActive: true, steerAngle: round(expectedAngle, 6), activePointers: 1 },
  );
  const landscapeShot = await r.screenshot('game-landscape-touch.png', VIEWPORT_LANDSCAPE.width, VIEWPORT_LANDSCAPE.height);
  t.check(
    'скриншот game-landscape-touch.png снят 844×390 с активным джойстиком',
    landscapeShot.width === 844 &&
      landscapeShot.height === 390 &&
      landscapeShot.bytes > 10000 &&
      joyState.joystick.active === true,
    landscapeShot,
    { width: 844, height: 390, bytes: '>10000', joystickActive: true },
  );
  const afterShotState = await r.state();
  t.check(
    'во время скриншота джойстик остаётся активным',
    afterShotState.joystick.active === true && afterShotState.steer === true && afterShotState.boostInput === false,
    { joystick: afterShotState.joystick.active, steer: afterShotState.steer, boost: afterShotState.boostInput },
    { joystick: true, steer: true, boost: false },
  );
  await r.touchEnd(joyId, 260, 210);
  const released = await r.state();
  t.check(
    'после отпускания джойстика в ландшафте управление снято',
    released.steer === false && released.steerAngle === null && released.activePointers === 0 && released.joystick.active === false,
    { steer: released.steer, steerAngle: released.steerAngle, activePointers: released.activePointers, joystick: released.joystick.active },
    { steer: false, steerAngle: null, activePointers: 0 },
  );

  t.metric('landscape', {
    portrait: {
      inner: `${portraitLayout.innerWidth}x${portraitLayout.innerHeight}`,
      dpr: portraitLayout.dpr,
      docScrollWidth: portraitLayout.docScrollWidth,
      bodyScrollWidth: portraitLayout.bodyScrollWidth,
      appScrollWidth: portraitLayout.appScrollWidth,
    },
    landscapeMenu: {
      inner: `${landscapeMenuLayout.innerWidth}x${landscapeMenuLayout.innerHeight}`,
      docScrollWidth: landscapeMenuLayout.docScrollWidth,
      bodyScrollWidth: landscapeMenuLayout.bodyScrollWidth,
      appScrollWidth: landscapeMenuLayout.appScrollWidth,
    },
    landscapeGame: {
      inner: `${gameLayout.innerWidth}x${gameLayout.innerHeight}`,
      docScrollWidth: gameLayout.docScrollWidth,
      bodyScrollWidth: gameLayout.bodyScrollWidth,
      appScrollWidth: gameLayout.appScrollWidth,
      boostRect: { x: Math.round(boostRect.x), y: Math.round(boostRect.y), w: boostRect.width, h: boostRect.height },
      pauseRect: { x: Math.round(pauseRect.x), y: Math.round(pauseRect.y), w: pauseRect.width, h: pauseRect.height },
      joystickAngle: round(joyState.steerAngle, 4),
      expectedAngle: round(expectedAngle, 4),
    },
    screenshots: {
      menuPortrait: `${menuShot.width}x${menuShot.height}, ${menuShot.bytes} Б`,
      gameLandscape: `${landscapeShot.width}x${landscapeShot.height}, ${landscapeShot.bytes} Б`,
    },
  });
}

async function scenarioUpdates(r, t) {
  await r.setViewport(VIEWPORT_PORTRAIT.width, VIEWPORT_PORTRAIT.height);
  await r.cdp.send('Network.enable');
  await r.cdp.send('Network.setBlockedURLs', { urls: ['*lbb4000-dotcom.github.io*'] });
  const MANIFEST_URL = 'https://lbb4000-dotcom.github.io/snake-arena/manifest.json';
  const remoteRequests = [];
  const offNetwork = r.cdp.on('Network.requestWillBeSent', (params) => {
    const url = params && params.request && typeof params.request.url === 'string' ? params.request.url : '';
    if (/^https?:\/\//.test(url) && !url.startsWith(r.baseUrl)) remoteRequests.push(url);
  });
  const readSlot = (selector) =>
    `(() => { const slot = document.querySelector(${JSON.stringify(selector)}); if (!slot) return null; ` +
    `const rect = slot.getBoundingClientRect(); ` +
    `const q = (cls) => slot.querySelector('.' + cls); ` +
    `const info = (el) => el ? { hidden: el.hidden === true, disabled: el.disabled === true, ` +
    `text: (el.textContent || '').trim(), visible: el.offsetParent !== null && ` +
    `el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0, ` +
    `rect: (() => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }; })() } : null; ` +
    `const banner = q('updates-banner'); const progress = q('updates-progress'); const fill = q('updates-progress-fill'); ` +
    `const bannerTextEl = q('updates-banner-text'); const progressLabelEl = q('updates-progress-label'); ` +
    `const statusEl = q('updates-slot-status'); const versionEl = q('updates-slot-version'); ` +
    `const titleEl = q('updates-bundles-title'); const actionEl = q('updates-action-status'); ` +
    `return { slotVisible: slot.offsetParent !== null && rect.width > 0 && rect.height > 0, ` +
    `slotRect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) }, ` +
    `status: statusEl ? statusEl.textContent.trim() : '', version: versionEl ? versionEl.textContent.trim() : '', ` +
    `banner: info(banner), bannerText: bannerTextEl ? bannerTextEl.textContent.trim() : '', ` +
    `progress: info(progress), progressLabel: progressLabelEl ? progressLabelEl.textContent.trim() : '', ` +
    `fillWidth: fill ? fill.style.width : null, update: info(q('updates-update-button')), ` +
    `later: info(q('updates-later-button')), check: info(q('updates-slot-button')), ` +
    `note: info(q('updates-native-note')), rollback: info(q('updates-rollback-button')), ` +
    `reset: info(q('updates-reset-button')), action: info(actionEl), ` +
    `bundlesTitle: titleEl ? titleEl.textContent.trim() : '', bundlesEmpty: info(q('updates-bundles-empty')), ` +
    `bundles: [...slot.querySelectorAll('.updates-bundle')].map((el) => ({ ` +
    `version: ((el.querySelector('.updates-bundle-version') || {}).textContent || '').trim(), ` +
    `status: ((el.querySelector('.updates-bundle-status') || {}).textContent || '').trim() })) }; })()`;

  try {
    const initial = await r.openApp('/?skipSplash=1&e2e=1', {
      clearStorage: true,
      width: VIEWPORT_PORTRAIT.width,
      height: VIEWPORT_PORTRAIT.height,
    });
    t.check(
      '09: меню открыто на вкладке «Игра»',
      initial.phase === 'menu' && initial.menuOpen && initial.tab === 'game',
      { phase: initial.phase, menuOpen: initial.menuOpen, tab: initial.tab },
      { phase: 'menu', menuOpen: true, tab: 'game' },
    );

    const api = await r.evaluate(
      `(() => { const d = window.__snakeArenaDebug; if (!d || !d.updates) return null; ` +
        `const u = d.updates; return { methods: ['simulate', 'setStatus', 'status', 'check'].filter((m) => typeof u[m] === 'function'), ` +
        `snapshot: u.status() }; })()`,
    );
    t.check(
      '09: debug-хук updates доступен (simulate/setStatus/status/check)',
      api !== null && api.methods.length === 4 && api.snapshot !== null,
      api,
      { methods: ['simulate', 'setStatus', 'status', 'check'] },
    );

    const startupStart = Date.now();
    const startup = await r.waitFor(
      'тихая стартовая проверка завершилась тихим offline',
      `window.__snakeArenaDebug.updates.status()`,
      (value) => value !== null && value.kind === 'offline',
      4000,
      40,
    );
    const startupMs = Date.now() - startupStart;
    t.check(
      '09: тихая проверка на старте при заблокированном github.io → offline без ошибок',
      startup.kind === 'offline' && startupMs <= 4000,
      { kind: startup.kind, startupMs },
      { kind: 'offline', startupMs: '<=4000' },
    );

    const startupErrors = await r.evaluate(
      'Array.isArray(window.__e2eErrors) ? window.__e2eErrors.slice() : []',
    );
    t.check(
      '09: после стартовой проверки нет uncaught/unhandledrejection',
      Array.isArray(startupErrors) && startupErrors.length === 0,
      startupErrors,
      [],
    );

    const fetchesAfterStartup = await r.evaluate('window.__e2eFetches.slice()');
    t.check(
      '09: стартовая проверка сделала ровно один fetch manifest.json (блокируется сетью)',
      fetchesAfterStartup.length === 1 && fetchesAfterStartup[0] === MANIFEST_URL,
      fetchesAfterStartup,
      [MANIFEST_URL],
    );

    const menuSlot = await r.evaluate(readSlot('.menu-overlay .updates-slot'));
    const menuFooterVersion = await r.evaluate(
      `(() => { const el = document.querySelector('.menu-version'); return el ? el.textContent.trim() : null; })()`,
    );
    t.check(
      '09: слот в меню виден, показывает версию 1.0.1 (и футер тоже)',
      menuSlot !== null &&
        menuSlot.slotVisible === true &&
        menuSlot.version === 'Версия 1.0.1' &&
        menuFooterVersion === 'Версия 1.0.1',
      { slot: menuSlot, footer: menuFooterVersion },
      { visible: true, version: 'Версия 1.0.1', footer: 'Версия 1.0.1' },
    );
    t.check(
      '09: меню после старта — тихий offline-статус и кнопка «Проверить обновления»',
      menuSlot !== null &&
        menuSlot.status === 'Нет сети — обновления недоступны' &&
        menuSlot.check !== null &&
        menuSlot.check.text === 'Проверить обновления' &&
        menuSlot.check.disabled === false &&
        menuSlot.check.visible === true,
      menuSlot && { status: menuSlot.status, check: menuSlot.check },
      { status: 'Нет сети — обновления недоступны', check: 'Проверить обновления (enabled)' },
    );
    t.check(
      '09: плашка обновления в меню скрыта в offline-состоянии',
      menuSlot !== null &&
        menuSlot.banner !== null &&
        menuSlot.banner.hidden === true &&
        menuSlot.banner.visible === false &&
        menuSlot.update !== null &&
        menuSlot.update.hidden === true &&
        menuSlot.later !== null &&
        menuSlot.later.hidden === true,
      menuSlot && { banner: menuSlot.banner, update: menuSlot.update, later: menuSlot.later },
      { bannerHidden: true, updateHidden: true, laterHidden: true },
    );

    const menuCheckStart = Date.now();
    await r.tapSelector('.menu-overlay .updates-slot-button');
    const menuCheck = await r.waitFor(
      'ручная проверка из меню завершилась offline и сделала fetch',
      `(() => { const s = window.__snakeArenaDebug.updates.status(); return { kind: s.kind, fetches: window.__e2eFetches.length }; })()`,
      (value) => value !== null && value.kind === 'offline' && value.fetches >= 2,
      4000,
      25,
    );
    const menuCheckMs = Date.now() - menuCheckStart;
    t.check(
      '09: клик «Проверить обновления» в меню → offline за ≤4 с',
      menuCheck.kind === 'offline' && menuCheckMs <= 4000,
      { ...menuCheck, menuCheckMs },
      { kind: 'offline', menuCheckMs: '<=4000' },
    );
    const fetchesAfterMenu = await r.evaluate('window.__e2eFetches.slice()');
    t.check(
      '09: ручная проверка из меню запросила manifest.json (второй fetch)',
      fetchesAfterMenu.length === 2 && fetchesAfterMenu[1] === MANIFEST_URL,
      fetchesAfterMenu,
      [MANIFEST_URL, MANIFEST_URL],
    );
    const menuAfterCheck = await r.evaluate(readSlot('.menu-overlay .updates-slot'));
    t.check(
      '09: после клика статус тихий, кнопка снова активна, плашка скрыта',
      menuAfterCheck !== null &&
        menuAfterCheck.status === 'Нет сети — обновления недоступны' &&
        menuAfterCheck.check !== null &&
        menuAfterCheck.check.disabled === false &&
        menuAfterCheck.banner !== null &&
        menuAfterCheck.banner.hidden === true,
      menuAfterCheck && { status: menuAfterCheck.status, check: menuAfterCheck.check, banner: menuAfterCheck.banner },
      { status: 'Нет сети — обновления недоступны', checkEnabled: true, bannerHidden: true },
    );
    const errorsAfterMenuCheck = await r.evaluate(
      'Array.isArray(window.__e2eErrors) ? window.__e2eErrors.slice() : []',
    );
    t.check(
      '09: после ручной проверки нет uncaught-ошибок и unhandledrejection',
      errorsAfterMenuCheck.length === 0,
      errorsAfterMenuCheck,
      [],
    );

    const debugStates = await r.evaluate(
      `(() => { const u = window.__snakeArenaDebug.updates; const slot = document.querySelector('.menu-overlay .updates-slot'); ` +
        `const read = () => ({ status: ((slot.querySelector('.updates-slot-status') || {}).textContent || '').trim(), ` +
        `bannerHidden: slot.querySelector('.updates-banner').hidden, ` +
        `checkDisabled: slot.querySelector('.updates-slot-button').disabled }); ` +
        `const noneOk = u.setStatus('none'); const none = read(); const noneKind = u.status().kind; ` +
        `const blockedOk = u.setStatus('blocked', { version: '1.2.0', minNativeVersion: '2.0.0' }); const blocked = read(); const blockedKind = u.status().kind; ` +
        `const errorOk = u.setStatus('error', 'сбой сети'); const error = read(); const errorKind = u.status().kind; ` +
        `const offlineOk = u.setStatus('offline'); const offline = read(); const offlineKind = u.status().kind; ` +
        `return { noneOk, none, noneKind, blockedOk, blocked, blockedKind, errorOk, error, errorKind, offlineOk, offline, offlineKind }; })()`,
    );
    t.check(
      '09: состояние none отображается тихо',
      debugStates.noneOk === true &&
        debugStates.noneKind === 'none' &&
        debugStates.none.status === 'Обновлений нет — установлена последняя версия' &&
        debugStates.none.bannerHidden === true,
      debugStates.none,
      { kind: 'none', status: 'Обновлений нет — установлена последняя версия' },
    );
    t.check(
      '09: состояние blocked показывает требуемую версию приложения',
      debugStates.blockedOk === true &&
        debugStates.blockedKind === 'blocked' &&
        debugStates.blocked.status === 'Требуется версия приложения 2.0.0 или новее' &&
        debugStates.blocked.bannerHidden === true,
      debugStates.blocked,
      { kind: 'blocked', status: 'Требуется версия приложения 2.0.0 или новее' },
    );
    t.check(
      '09: состояние error показывает причину без баннера',
      debugStates.errorOk === true &&
        debugStates.errorKind === 'error' &&
        debugStates.error.status === 'Не удалось обновить: сбой сети' &&
        debugStates.error.bannerHidden === true,
      debugStates.error,
      { kind: 'error', status: 'Не удалось обновить: сбой сети' },
    );
    t.check(
      '09: возврат в offline восстанавливает тихий статус',
      debugStates.offlineOk === true &&
        debugStates.offlineKind === 'offline' &&
        debugStates.offline.status === 'Нет сети — обновления недоступны' &&
        debugStates.offline.checkDisabled === false,
      debugStates.offline,
      { kind: 'offline', status: 'Нет сети — обновления недоступны' },
    );

    const simulated = await r.evaluate(
      `(() => { const u = window.__snakeArenaDebug.updates; const ok = u.simulate({ version: '1.1.0', changelog: 'Новые бонусы и оптимизация' }); return { ok, snapshot: u.status() }; })()`,
    );
    const bannerSlot = await r.evaluate(readSlot('.menu-overlay .updates-slot'));
    t.check(
      '09: debug simulate показывает available 1.1.0 без сети',
      simulated.ok === true &&
        simulated.snapshot.kind === 'available' &&
        simulated.snapshot.version === '1.1.0' &&
        simulated.snapshot.changelog === 'Новые бонусы и оптимизация',
      simulated,
      { ok: true, kind: 'available', version: '1.1.0', changelog: 'Новые бонусы и оптимизация' },
    );
    t.check(
      '09: плашка «Доступна версия 1.1.0 — changelog» видна в меню',
      bannerSlot !== null &&
        bannerSlot.slotVisible === true &&
        bannerSlot.banner !== null &&
        bannerSlot.banner.hidden === false &&
        bannerSlot.banner.visible === true &&
        bannerSlot.bannerText === 'Доступна версия 1.1.0 — Новые бонусы и оптимизация' &&
        bannerSlot.status === 'Доступна версия 1.1.0 — Новые бонусы и оптимизация',
      bannerSlot && { banner: bannerSlot.banner, bannerText: bannerSlot.bannerText, status: bannerSlot.status },
      { bannerVisible: true, text: 'Доступна версия 1.1.0 — Новые бонусы и оптимизация' },
    );
    t.check(
      '09: на плашке кнопки «Обновить» и «Позже»',
      bannerSlot !== null &&
        bannerSlot.update !== null &&
        bannerSlot.update.visible === true &&
        bannerSlot.update.disabled === false &&
        bannerSlot.update.text === 'Обновить' &&
        bannerSlot.later !== null &&
        bannerSlot.later.visible === true &&
        bannerSlot.later.disabled === false &&
        bannerSlot.later.text === 'Позже',
      bannerSlot && { update: bannerSlot.update, later: bannerSlot.later },
      { update: 'Обновить', later: 'Позже' },
    );
    t.check(
      '09: плашка в пределах экрана 390×844',
      bannerSlot !== null &&
        bannerSlot.slotVisible === true &&
        bannerSlot.banner !== null &&
        bannerSlot.banner.visible === true &&
        bannerSlot.banner.rect.width > 100 &&
        bannerSlot.banner.rect.height > 40 &&
        bannerSlot.banner.rect.x >= 0 &&
        bannerSlot.banner.rect.y >= 0 &&
        bannerSlot.banner.rect.x + bannerSlot.banner.rect.width <= VIEWPORT_PORTRAIT.width,
      bannerSlot && { slotRect: bannerSlot.slotRect, bannerRect: bannerSlot.banner && bannerSlot.banner.rect },
      { insideViewport: '390x844', minBanner: '100x40' },
    );

    const bannerShot = await r.screenshot(
      'update-banner.png',
      VIEWPORT_PORTRAIT.width,
      VIEWPORT_PORTRAIT.height,
      STAGE6B_REPORTS_DIR,
    );
    t.check(
      '09: скриншот update-banner.png снят 390×844',
      bannerShot.width === 390 && bannerShot.height === 844 && bannerShot.bytes > 15000,
      bannerShot,
      { width: 390, height: 844, bytes: '>15000' },
    );

    await r.tapSelector('.menu-overlay .updates-later-button');
    const afterLater = await r.waitFor(
      '«Позже» скрывает плашку',
      `window.__snakeArenaDebug.updates.status()`,
      (value) => value !== null && value.kind === 'idle',
      3000,
      30,
    );
    const laterSlot = await r.evaluate(readSlot('.menu-overlay .updates-slot'));
    t.check(
      '09: «Позже» скрывает плашку, состояние idle',
      afterLater.kind === 'idle' &&
        laterSlot !== null &&
        laterSlot.banner.hidden === true &&
        laterSlot.update.hidden === true &&
        laterSlot.later.hidden === true &&
        laterSlot.status === 'Обновления не проверялись' &&
        laterSlot.check.disabled === false,
      { afterLater, slot: laterSlot },
      { kind: 'idle', bannerHidden: true, updateHidden: true, laterHidden: true },
    );
    const fetchesAfterLater = await r.evaluate('window.__e2eFetches.slice()');
    const errorsAfterLater = await r.evaluate(
      'Array.isArray(window.__e2eErrors) ? window.__e2eErrors.slice() : []',
    );
    t.check(
      '09: «Позже» не делает сетевых запросов и не оставляет ошибок',
      fetchesAfterLater.length === 2 && errorsAfterLater.length === 0,
      { fetches: fetchesAfterLater.length, errors: errorsAfterLater },
      { fetches: 2, errors: 0 },
    );
    await r.tapSelector('button[data-menu-tab="creator"]');
    await r.waitState('переход на вкладку Создателя', (state) => state.tab === 'creator');
    await r.tapSelector('button[data-menu-tab="game"]');
    const backOnGame = await r.waitState('возврат на вкладку Игра', (state) => state.tab === 'game');
    const afterTabsSlot = await r.evaluate(readSlot('.menu-overlay .updates-slot'));
    t.check(
      '09: после смены вкладок плашка остаётся скрытой',
      backOnGame.tab === 'game' &&
        afterTabsSlot.banner.hidden === true &&
        afterTabsSlot.status === 'Обновления не проверялись',
      { status: afterTabsSlot.status, bannerHidden: afterTabsSlot.banner.hidden },
      { tab: 'game', bannerHidden: true, status: 'Обновления не проверялись' },
    );

    await r.tapSelector('button[data-menu-tab="settings"]');
    const settingsState = await r.waitState('открытие настроек из меню', (state) => state.settingsOpen);
    t.check(
      '09: настройки открылись',
      settingsState.settingsOpen === true,
      settingsState.settingsOpen,
      true,
    );

    const settingsInfo = await r.waitFor(
      'раздел «Обновления / Версия»: браузерная пометка и список пакетов загружены',
      readSlot('.settings-overlay .updates-slot'),
      (value) =>
        value !== null &&
        value.slotVisible === true &&
        value.note !== null &&
        value.note.visible === true &&
        value.bundlesEmpty !== null &&
        value.bundlesEmpty.visible === true,
      4000,
      50,
    );
    const settingsTitle = await r.evaluate(
      `(() => { const h = document.querySelector('.settings-overlay .settings-section-updates h3'); return h ? h.textContent.trim() : null; })()`,
    );
    t.check(
      '09: раздел настроек называется «Обновления / Версия»',
      settingsTitle === 'Обновления / Версия',
      settingsTitle,
      'Обновления / Версия',
    );
    t.check(
      '09: в настройках видны версия 1.0.1 и кнопка «Проверить обновления»',
      settingsInfo.version === 'Версия 1.0.1' &&
        settingsInfo.check !== null &&
        settingsInfo.check.text === 'Проверить обновления' &&
        settingsInfo.check.disabled === false,
      { version: settingsInfo.version, check: settingsInfo.check },
      { version: 'Версия 1.0.1', check: 'Проверить обновления' },
    );
    t.check(
      '09: в браузере показана пометка «Доступно в приложении»',
      settingsInfo.note !== null &&
        settingsInfo.note.visible === true &&
        settingsInfo.note.text === 'Доступно в приложении',
      settingsInfo.note,
      { visible: true, text: 'Доступно в приложении' },
    );
    t.check(
      '09: кнопки отката и сброса в браузере disabled с понятными подписями',
      settingsInfo.rollback !== null &&
        settingsInfo.rollback.text === 'Откатиться на предыдущую версию' &&
        settingsInfo.rollback.disabled === true &&
        settingsInfo.reset !== null &&
        settingsInfo.reset.text === 'Сбросить к базовой версии из APK' &&
        settingsInfo.reset.disabled === true,
      { rollback: settingsInfo.rollback, reset: settingsInfo.reset },
      { rollbackDisabled: true, resetDisabled: true },
    );
    t.check(
      '09: блок сохранённых пакетов содержит заголовок и браузерную заглушку',
      settingsInfo.bundlesTitle === 'Сохранённые пакеты' &&
        settingsInfo.bundlesEmpty !== null &&
        settingsInfo.bundlesEmpty.visible === true &&
        settingsInfo.bundlesEmpty.text === 'Список пакетов доступен в приложении' &&
        settingsInfo.bundles.length === 0,
      { title: settingsInfo.bundlesTitle, empty: settingsInfo.bundlesEmpty, bundles: settingsInfo.bundles },
      { title: 'Сохранённые пакеты', empty: 'Список пакетов доступен в приложении' },
    );

    const settingsCheckStart = Date.now();
    await r.tapSelector('.settings-overlay .updates-slot-button');
    const settingsCheck = await r.waitFor(
      'ручная проверка из настроек завершилась offline',
      `(() => { const s = window.__snakeArenaDebug.updates.status(); return { kind: s.kind, fetches: window.__e2eFetches.length }; })()`,
      (value) => value !== null && value.kind === 'offline' && value.fetches >= 3,
      4000,
      25,
    );
    const settingsCheckMs = Date.now() - settingsCheckStart;
    const settingsAfterCheck = await r.evaluate(readSlot('.settings-overlay .updates-slot'));
    t.check(
      '09: клик проверки в настройках → offline за ≤4 с, статус тихий',
      settingsCheck.kind === 'offline' &&
        settingsCheckMs <= 4000 &&
        settingsAfterCheck.status === 'Нет сети — обновления недоступны' &&
        settingsAfterCheck.check.disabled === false,
      { ...settingsCheck, settingsCheckMs, status: settingsAfterCheck.status },
      { kind: 'offline', settingsCheckMs: '<=4000', status: 'Нет сети — обновления недоступны' },
    );
    const fetchesAfterSettings = await r.evaluate('window.__e2eFetches.slice()');
    t.check(
      '09: проверка из настроек запросила manifest.json (третий fetch)',
      fetchesAfterSettings.length === 3 && fetchesAfterSettings[2] === MANIFEST_URL,
      fetchesAfterSettings,
      [MANIFEST_URL, MANIFEST_URL, MANIFEST_URL],
    );

    const disabledClick = await r.evaluate(
      `(() => { const overlay = document.querySelector('.settings-overlay'); const rollback = overlay.querySelector('.updates-rollback-button'); ` +
        `const reset = overlay.querySelector('.updates-reset-button'); rollback.click(); reset.click(); ` +
        `return { rollbackDisabled: rollback.disabled, resetDisabled: reset.disabled, ` +
        `status: ((overlay.querySelector('.updates-slot-status') || {}).textContent || '').trim(), ` +
        `actionHidden: overlay.querySelector('.updates-action-status').hidden }; })()`,
    );
    const errorsAfterDisabled = await r.evaluate(
      'Array.isArray(window.__e2eErrors) ? window.__e2eErrors.slice() : []',
    );
    t.check(
      '09: действия отката/сброса в браузере ничего не ломают',
      disabledClick.rollbackDisabled === true &&
        disabledClick.resetDisabled === true &&
        disabledClick.status === 'Нет сети — обновления недоступны' &&
        disabledClick.actionHidden === true &&
        errorsAfterDisabled.length === 0,
      disabledClick,
      { disabled: true, statusUnchanged: true, errors: 0 },
    );

    const settingsSim = await r.evaluate(
      `(() => { const u = window.__snakeArenaDebug.updates; const ok = u.simulate({ version: '1.1.0', changelog: 'Новые бонусы и оптимизация' }); return { ok, kind: u.status().kind }; })()`,
    );
    const settingsBanner = await r.evaluate(readSlot('.settings-overlay .updates-slot'));
    t.check(
      '09: в настройках тоже показывается плашка available с «Обновить»/«Позже»',
      settingsSim.ok === true &&
        settingsSim.kind === 'available' &&
        settingsBanner.banner.hidden === false &&
        settingsBanner.banner.visible === true &&
        settingsBanner.bannerText === 'Доступна версия 1.1.0 — Новые бонусы и оптимизация' &&
        settingsBanner.update.visible === true &&
        settingsBanner.update.text === 'Обновить' &&
        settingsBanner.later.visible === true &&
        settingsBanner.later.text === 'Позже',
      { sim: settingsSim, banner: settingsBanner.banner, text: settingsBanner.bannerText, update: settingsBanner.update, later: settingsBanner.later },
      { kind: 'available', bannerVisible: true, buttons: ['Обновить', 'Позже'] },
    );
    await r.tapSelector('.settings-overlay .updates-later-button');
    await r.waitFor(
      '«Позже» в настройках скрывает плашку',
      `window.__snakeArenaDebug.updates.status().kind`,
      (value) => value === 'idle',
      3000,
      30,
    );
    const bothHidden = await r.evaluate(
      `(() => { const s = document.querySelector('.settings-overlay .updates-banner'); const m = document.querySelector('.menu-overlay .updates-banner'); ` +
        `return { settingsHidden: s ? s.hidden : null, menuHidden: m ? m.hidden : null }; })()`,
    );
    t.check(
      '09: «Позже» скрывает плашку в обоих слотах (общий контроллер)',
      bothHidden.settingsHidden === true && bothHidden.menuHidden === true,
      bothHidden,
      { settingsHidden: true, menuHidden: true },
    );
    await r.tapSelector('.settings-close');
    await r.waitState('закрытие настроек', (state) => !state.settingsOpen);

    const progressState = await r.evaluate(
      `(() => { const u = window.__snakeArenaDebug.updates; return { ok: u.setStatus('downloading', { version: '1.1.0', changelog: 'Загрузка', percent: 42 }), snap: u.status() }; })()`,
    );
    const progressSlot = await r.evaluate(readSlot('.menu-overlay .updates-slot'));
    t.check(
      '09: прогресс скачивания 42% отображается в статусе и плашке',
      progressState.ok === true &&
        progressState.snap.kind === 'downloading' &&
        progressState.snap.percent === 42 &&
        progressSlot.status === 'Скачивание обновления… 42%' &&
        progressSlot.banner.hidden === false &&
        progressSlot.bannerText === 'Скачивание версии 1.1.0… 42%',
      { state: progressState, status: progressSlot.status, bannerText: progressSlot.bannerText },
      { kind: 'downloading', percent: 42, status: 'Скачивание обновления… 42%' },
    );
    t.check(
      '09: полоса прогресса 42%, кнопки обновления скрыты, проверка disabled',
      progressSlot.progress !== null &&
        progressSlot.progress.hidden === false &&
        progressSlot.progress.visible === true &&
        progressSlot.fillWidth === '42%' &&
        progressSlot.progressLabel === '42%' &&
        progressSlot.update.hidden === true &&
        progressSlot.later.hidden === true &&
        progressSlot.check.disabled === true,
      { progress: progressSlot.progress, fillWidth: progressSlot.fillWidth, label: progressSlot.progressLabel, update: progressSlot.update, check: progressSlot.check },
      { fillWidth: '42%', label: '42%', checkDisabled: true },
    );

    const applyingState = await r.evaluate(
      `(() => { const u = window.__snakeArenaDebug.updates; return { ok: u.setStatus('applying', { version: '1.1.0' }), snap: u.status() }; })()`,
    );
    const applyingSlot = await r.evaluate(readSlot('.menu-overlay .updates-slot'));
    t.check(
      '09: состояние applying показывает 100% и блокирует повторные действия',
      applyingState.ok === true &&
        applyingState.snap.kind === 'applying' &&
        applyingSlot.status === 'Применение обновления 1.1.0…' &&
        applyingSlot.progressLabel === '100%' &&
        applyingSlot.fillWidth === '100%' &&
        applyingSlot.check.disabled === true,
      { state: applyingState, status: applyingSlot.status, label: applyingSlot.progressLabel, check: applyingSlot.check },
      { kind: 'applying', label: '100%', checkDisabled: true },
    );

    const idleState = await r.evaluate(
      `(() => { const u = window.__snakeArenaDebug.updates; const ok = u.setStatus('idle'); return { ok, snap: u.status() }; })()`,
    );
    const idleSlot = await r.evaluate(readSlot('.menu-overlay .updates-slot'));
    t.check(
      '09: idle скрывает прогресс/плашку и возвращает кнопку проверки',
      idleState.ok === true &&
        idleState.snap.kind === 'idle' &&
        idleSlot.banner.hidden === true &&
        idleSlot.progress.hidden === true &&
        idleSlot.status === 'Обновления не проверялись' &&
        idleSlot.check.disabled === false,
      { state: idleState, banner: idleSlot.banner, progress: idleSlot.progress, status: idleSlot.status },
      { kind: 'idle', bannerHidden: true, progressHidden: true },
    );

    const beforeUpdateFetchCount = (await r.evaluate('window.__e2eFetches.slice()')).length;
    const updateSim = await r.evaluate(
      `(() => { const u = window.__snakeArenaDebug.updates; const ok = u.simulate({ version: '1.1.0', changelog: 'Новые бонусы' }); return { ok, kind: u.status().kind }; })()`,
    );
    await r.tapSelector('.menu-overlay .updates-update-button');
    const afterUpdateClick = await r.waitFor(
      'в браузере «Обновить» → unsupported без ошибок',
      `window.__snakeArenaDebug.updates.status()`,
      (value) => value !== null && value.kind === 'unsupported',
      4000,
      30,
    );
    const unsupportedSlot = await r.evaluate(readSlot('.menu-overlay .updates-slot'));
    t.check(
      '09: в браузере «Обновить» даёт тихий unsupported и пометку «Доступно в приложении»',
      updateSim.ok === true &&
        updateSim.kind === 'available' &&
        afterUpdateClick.kind === 'unsupported' &&
        afterUpdateClick.support === 'unsupported' &&
        unsupportedSlot.status === 'Доступно в приложении' &&
        unsupportedSlot.banner.hidden === true &&
        unsupportedSlot.check.disabled === false,
      { sim: updateSim, afterUpdateClick, status: unsupportedSlot.status, banner: unsupportedSlot.banner },
      { kind: 'unsupported', support: 'unsupported', status: 'Доступно в приложении' },
    );
    const fetchesAfterUpdate = await r.evaluate('window.__e2eFetches.slice()');
    t.check(
      '09: браузерное «Обновить» не делает сетевых запросов (download не вызывается)',
      fetchesAfterUpdate.length === beforeUpdateFetchCount,
      { before: beforeUpdateFetchCount, after: fetchesAfterUpdate.length },
      { equal: true },
    );

    const finalErrors = await r.evaluate(
      'Array.isArray(window.__e2eErrors) ? window.__e2eErrors.slice() : []',
    );
    const finalFetches = await r.evaluate('window.__e2eFetches.slice()');
    const finalSnapshot = await r.evaluate('window.__snakeArenaDebug.updates.status()');
    t.check(
      '09: за весь сценарий нет uncaught-ошибок/консольных ошибок страницы',
      finalErrors.length === 0,
      finalErrors,
      [],
    );
    t.check(
      '09: единственный внешний запрос — manifest.json (3 fetch, блокировка сети)',
      finalFetches.length === 3 && finalFetches.every((url) => url === MANIFEST_URL),
      finalFetches,
      [MANIFEST_URL, MANIFEST_URL, MANIFEST_URL],
    );
    t.check(
      '09: итоговый debug-снимок обновлений корректен',
      finalSnapshot !== null &&
        finalSnapshot.kind === 'unsupported' &&
        finalSnapshot.support === 'unsupported' &&
        Array.isArray(finalSnapshot.bundles),
      finalSnapshot,
      { kind: 'unsupported', support: 'unsupported', bundles: [] },
    );

    const remoteSnapshot = [...remoteRequests];
    t.note(
      `CDP Network.setBlockedURLs: *lbb4000-dotcom.github.io*; внешних запросов через Network-события: ${remoteSnapshot.length}`,
    );
    t.metric('updates', {
      startupMs,
      startupKind: startup.kind,
      menuCheckMs,
      settingsCheckMs,
      finalFetches,
      remoteRequests: remoteSnapshot,
      version: menuSlot.version,
      bannerText: bannerSlot.bannerText,
      progress: progressSlot.status,
      unsupported: unsupportedSlot.status,
      screenshot: `${bannerShot.width}x${bannerShot.height}, ${bannerShot.bytes} Б`,
      checks: t.passedCount(),
    });
  } finally {
    offNetwork();
  }
}

const SCENARIOS = [
  { id: '01-loading', title: 'Загрузка: меню без splash и обычный splash ≤ 3 с', run: scenarioLoading },
  { id: '02-creator', title: 'Вкладка «Создатель проекта» (портрет 390×844)', run: scenarioCreator },
  { id: '03-multitouch-joystick', title: 'Мультитач: джойстик + BOOST + кнопки паузы/HUD', run: scenarioMultitouchJoystick },
  { id: '04-follow', title: '«Тык и полёт»: курс от центра, BOOST, индикатор, cancel по pointerId', run: scenarioFollow },
  { id: '05-pause-restart', title: 'Пауза, «Продолжить», «Заново», автопауза visibilitychange', run: scenarioPauseRestart },
  { id: '06-economy', title: 'Экономика: 700 монет, покупки, reload, повторный «Заново»', run: scenarioEconomy },
  { id: '07-modes', title: 'Режимы: Blitz, Campaign (siren/boss/экран поражения: Ещё раз/В меню/В Гараж), Classic', run: scenarioModes },
  { id: '08-landscape', title: 'Ландшафт 844×390, скриншоты меню/игры, отсутствие скролла', run: scenarioLandscape },
  { id: '09-updates', title: 'OTA-UI: тихая проверка/оффлайн, плашка, настройки, откат, debug-хуки', run: scenarioUpdates },
];

function formatCompact(value, maxLength = 400) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (text === undefined) return '';
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

function escapeCell(value) {
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function buildReport(data) {
  const lines = [];
  lines.push('# E2E-отчёт — CDP/Chrome (сценарии 5В-1 и 6Б OTA-UI)');
  lines.push('');
  lines.push(`- Дата запуска: ${data.startedAt}`);
  lines.push(`- Дата завершения: ${data.finishedAt}`);
  lines.push(`- Длительность: ${(data.durationMs / 1000).toFixed(1)} с`);
  lines.push(`- Окружение: Node ${data.environment.node}, ${data.environment.chrome}`);
  lines.push(`- Preview: ${data.environment.baseUrl} (порт ${data.environment.previewPort}), CDP-порт ${data.environment.debugPort}`);
  lines.push(`- Итог: сценариев ${data.summary.total}, пройдено ${data.summary.passed}, провалено ${data.summary.failed}; проверок ${data.summary.checksPassed}/${data.summary.checksTotal}`);
  lines.push('');
  if (data.fatalError) {
    lines.push('## Фатальная ошибка');
    lines.push('');
    lines.push('```');
    lines.push(String(data.fatalError));
    lines.push('```');
    lines.push('');
  }
  lines.push('## Таблица сценариев');
  lines.push('');
  lines.push('| № | Сценарий | Результат | Время, мс | Проверки | Фактические значения |');
  lines.push('| --- | --- | --- | ---: | --- | --- |');
  for (const scenario of data.scenarios) {
    const checks = `${scenario.checks.filter((c) => c.ok).length}/${scenario.checks.length}`;
    lines.push(
      `| ${escapeCell(scenario.id)} | ${escapeCell(scenario.title)} | ${scenario.status === 'passed' ? 'PASS' : 'FAIL'} | ${scenario.durationMs} | ${checks} | ${escapeCell(formatCompact(scenario.metrics, 520))} |`,
    );
  }
  lines.push('');
  lines.push('## Фактические значения и проверки по сценариям');
  lines.push('');
  for (const scenario of data.scenarios) {
    lines.push(`### ${scenario.id} — ${scenario.title}`);
    lines.push('');
    lines.push(`- Статус: **${scenario.status === 'passed' ? 'PASS' : 'FAIL'}**, время: ${scenario.durationMs} мс`);
    if (scenario.error) {
      lines.push('- Ошибка:');
      lines.push('');
      lines.push('```');
      lines.push(String(scenario.error));
      lines.push('```');
    }
    lines.push('- Фактические значения:');
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(scenario.metrics, null, 2));
    lines.push('```');
    if (scenario.notes && scenario.notes.length > 0) {
      lines.push('- Примечания:');
      for (const note of scenario.notes) lines.push(`  - ${note}`);
    }
    lines.push('');
    lines.push('| Проверка | OK | Факт | Ожидалось |');
    lines.push('| --- | --- | --- | --- |');
    for (const check of scenario.checks) {
      lines.push(
        `| ${escapeCell(check.name)} | ${check.ok ? 'да' : 'НЕТ'} | ${escapeCell(formatCompact(check.actual, 260))} | ${escapeCell(formatCompact(check.expected, 200))} |`,
      );
    }
    lines.push('');
  }
  lines.push('## Скриншоты');
  lines.push('');
  lines.push('| Файл | Размер, px | Байт | CSS-область |');
  lines.push('| --- | --- | ---: | --- |');
  for (const shot of data.screenshots) {
    lines.push(`| ${escapeCell(shot.file)} | ${shot.width}×${shot.height} | ${shot.bytes} | ${shot.cssWidth}×${shot.cssHeight} @ DPR2, clip scale ${SCREENSHOT_SCALE} |`);
  }
  if (data.screenshots.length === 0) lines.push('| — | — | — | — |');
  lines.push('');
  lines.push('## Ошибки страницы и консоли');
  lines.push('');
  if (data.cdpErrors.length === 0) {
    lines.push('Не обнаружено (Runtime.exceptionThrown, Log.entryAdded level=error, console.error — пусто).');
  } else {
    lines.push('```json');
    lines.push(JSON.stringify(data.cdpErrors, null, 2));
    lines.push('```');
  }
  lines.push('');
  lines.push('## Ограничения');
  lines.push('');
  lines.push('- CDP `Input.dispatchTouchEvent` с `touchCancel` не принимает touchPoints и отменяет все активные касания; отмена только одного pointerId проверяется синтетическим `PointerEvent("pointercancel")` на кнопке BOOST при живом реальном указателе джойстика (сценарий 04).');
  lines.push('- `visibilitychange` эмулируется подменой `document.visibilityState` и dispatch события (в текущем CDP нет отдельной команды видимости); GameLoop и приложение respondят на событие штатно.');
  lines.push('- Скриншоты снимаются `Page.captureScreenshot` с `clip.scale = 0.5` при `deviceScaleFactor = 2`, поэтому PNG получаются в CSS-пикселях (390×844 / 844×390).');
  lines.push('- Стресс CPU 4x, замеры p95 кадра и утечки памяти — отдельный харнесс 5В-2 (`npm run e2e:stress`).');
  lines.push('- Сценарий 09 блокирует `*lbb4000-dotcom.github.io*` через CDP `Network.setBlockedURLs`; единственный внешний сетевой вызов приложения — `fetch` manifest.json с таймаутом 3.5 с (в браузере нативные download/set/reload недоступны).');
  lines.push('');
  return lines.join('\n');
}

async function main() {
  mkdirSync(REPORTS_DIR, { recursive: true });
  const startedAt = new Date();
  const startedPerf = Date.now();
  let previewChild = null;
  let chromeChild = null;
  let profileDir = null;
  let client = null;
  let fatalError = null;
  let results = [];
  let runner = null;
  let previewPort = null;
  let debugPort = null;
  let chromeVersion = 'unknown';
  let baseUrl = '';
  const meta = { node: process.version };

  try {
    ensureBuild();
    const distIndex = readFileSync(join(DIST_DIR, 'index.html'), 'utf8');
    const assetMatch = distIndex.match(/assets\/index-[^"']+\.js/);
    const assetMarker = assetMatch ? assetMatch[0] : '<script';
    const envPort = process.env.E2E_PORT ? Number(process.env.E2E_PORT) : null;
    const portCandidates = envPort
      ? [envPort]
      : [4173, 4174, 4175, 4176, 4177, 4178, 4179, 4180, 4181, 4182];
    for (const candidate of portCandidates) {
      if (!Number.isInteger(candidate) || candidate <= 0) continue;
      if (await isPortOpen(candidate)) {
        log(`порт ${candidate} занят другим процессом — пробую следующий`);
        continue;
      }
      const child = spawn(
        process.execPath,
        [VITE_BIN, 'preview', '--port', String(candidate), '--strictPort', '--host', '127.0.0.1'],
        { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
      );
      if (child.stdout) child.stdout.resume();
      const ready = await waitForPreview(child, candidate, assetMarker);
      if (ready.ok) {
        previewChild = child;
        previewPort = candidate;
        break;
      }
      log(`preview на порту ${candidate} не поднялся: ${ready.reason}`);
      await stopPid(child.pid);
    }
    if (!previewChild || previewPort === null) throw new Error('Не удалось запустить vite preview');
    baseUrl = `http://127.0.0.1:${previewPort}/`;
    log(`preview готов: ${baseUrl}`);

    debugPort = await findFreePort(9222, new Set());
    profileDir = mkdtempSync(join(tmpdir(), 'snake-arena-e2e-'));
    chromeChild = spawn(
      CHROME_BIN,
      [
        '--headless=new',
        '--disable-gpu',
        `--remote-debugging-port=${debugPort}`,
        `--user-data-dir=${profileDir}`,
        '--hide-scrollbars',
        '--window-size=390,844',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-component-update',
        '--disable-sync',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--mute-audio',
        '--disable-dev-shm-usage',
        '--remote-allow-origins=*',
        'about:blank',
      ],
      { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'], detached: true },
    );
    if (chromeChild.stderr) chromeChild.stderr.resume();
    log(`Chrome запущен (PID ${chromeChild.pid}), CDP-порт ${debugPort}, профиль ${profileDir}`);

    let versionInfo = null;
    let targets = null;
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        const versionResponse = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
        if (versionResponse.ok) {
          versionInfo = await versionResponse.json();
          const listResponse = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
          if (listResponse.ok) {
            targets = await listResponse.json();
            if (Array.isArray(targets) && targets.some((target) => target.type === 'page')) break;
          }
        }
      } catch {
        // Chrome ещё поднимается
      }
      await sleep(150);
    }
    if (!versionInfo || !Array.isArray(targets)) throw new Error('Chrome не ответил на /json/version и /json/list');
    chromeVersion = versionInfo.Browser || 'unknown';
    const pageTarget = targets.find((target) => target.type === 'page');
    if (!pageTarget || !pageTarget.webSocketDebuggerUrl) throw new Error('В /json/list нет page-цели с webSocketDebuggerUrl');
    log(`Chrome: ${chromeVersion}; цель ${pageTarget.id || pageTarget.url}`);

    client = await CdpClient.connect(pageTarget.webSocketDebuggerUrl);
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Log.enable');
    await client.send('Network.enable');
    await client.send('Network.setBlockedURLs', { urls: ['*lbb4000-dotcom.github.io*'] });
    await client.send('Page.addScriptToEvaluateOnNewDocument', {
      source:
        `if (location.search.indexOf('e2eClear=1') !== -1) { try { localStorage.clear(); sessionStorage.clear(); } catch (error) {} } ` +
        `window.__e2eErrors = []; ` +
        `window.__e2eFetches = []; ` +
        `if (typeof window.fetch === 'function') { const __e2eOrigFetch = window.fetch.bind(window); ` +
        `window.fetch = function (input, init) { try { const __e2eUrl = typeof input === 'string' ? input : ` +
        `(input && input.url) ? input.url : String(input); window.__e2eFetches.push(__e2eUrl); } catch (error) {} ` +
        `return __e2eOrigFetch(input, init); }; } ` +
        `window.addEventListener('error', function (event) { window.__e2eErrors.push({ type: 'error', ` +
        `message: String((event && (event.message || event.error)) || 'error'), ` +
        `filename: (event && event.filename) || '', lineno: (event && event.lineno) || 0 }); }); ` +
        `window.addEventListener('unhandledrejection', function (event) { window.__e2eErrors.push({ type: 'unhandledrejection', ` +
        `message: String((event && event.reason) || 'rejection') }); });`,
    });
    runner = new Runner(client, baseUrl, meta);

    const only = process.env.E2E_ONLY
      ? new Set(process.env.E2E_ONLY.split(',').map((item) => item.trim()).filter(Boolean))
      : null;
    for (const definition of SCENARIOS) {
      if (only && !only.has(definition.id)) continue;
      log(`сценарий ${definition.id}: ${definition.title}`);
      const t = new ScenarioContext(definition.id, definition.title);
      const errorStart = runner.cdpErrors.length;
      const start = Date.now();
      let status = 'passed';
      let error = null;
      try {
        await runner.touchCancelAll().catch(() => {});
        await definition.run(runner, t);
      } catch (caught) {
        status = 'failed';
        error = caught && caught.stack ? caught.stack : String(caught);
        try {
          const failShot = await runner.screenshot(
            `fail-${definition.id}.png`,
            runner.currentViewport.width,
            runner.currentViewport.height,
          );
          t.note(`Скриншот падения: ${failShot.file} (${failShot.width}×${failShot.height}, ${failShot.bytes} Б)`);
        } catch (shotError) {
          t.note(`Не удалось снять fail-скриншот: ${String(shotError)}`);
        }
      } finally {
        await runner.touchCancelAll().catch(() => {});
      }
      const cdpPart = runner.cdpErrors.slice(errorStart);
      let pagePart = [];
      try {
        pagePart = await runner.pageErrors();
      } catch {
        pagePart = [];
      }
      const runtimeErrors = [...cdpPart, ...pagePart];
      if (runtimeErrors.length > 0) {
        t.checks.push({
          name: 'нет uncaught-ошибок и ошибок консоли',
          ok: false,
          actual: runtimeErrors,
          expected: [],
        });
        if (status === 'passed') {
          status = 'failed';
          error = error || 'Обнаружены ошибки страницы/консоли';
        }
      } else {
        t.checks.push({ name: 'нет uncaught-ошибок и ошибок консоли', ok: true, actual: 0, expected: 0 });
      }
      const durationMs = Date.now() - start;
      const checksPassed = t.checks.filter((check) => check.ok).length;
      const checksTotal = t.checks.length;
      if (status === 'passed' && checksPassed !== checksTotal) status = 'failed';
      results.push({
        id: definition.id,
        title: definition.title,
        status,
        durationMs,
        checks: t.checks,
        metrics: t.metrics,
        notes: t.notes,
        error: error ? String(error) : null,
      });
      log(`  → ${status} (${checksPassed}/${checksTotal} проверок, ${durationMs} мс)`);
    }
  } catch (error) {
    fatalError = error && error.stack ? error.stack : String(error);
    log(`фатальная ошибка: ${fatalError}`);
  } finally {
    if (client) client.close();
    await stopPid(chromeChild && chromeChild.pid);
    await stopPid(previewChild && previewChild.pid);
    if (profileDir) {
      try {
        rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        // профиль мог остаться заблокированным процессом Chrome
      }
    }
  }

  const finishedAt = new Date();
  const allChecks = results.flatMap((scenario) => scenario.checks);
  const summary = {
    total: results.length,
    passed: results.filter((scenario) => scenario.status === 'passed').length,
    failed: results.filter((scenario) => scenario.status === 'failed').length,
    checksTotal: allChecks.length,
    checksPassed: allChecks.filter((check) => check.ok).length,
  };
  const data = {
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: Date.now() - startedPerf,
    environment: {
      node: process.version,
      chrome: chromeVersion,
      previewPort,
      debugPort,
      baseUrl,
      platform: process.platform,
    },
    summary,
    scenarios: results,
    screenshots: runner ? runner.screenshots : [],
    cdpErrors: runner ? runner.cdpErrors : [],
    fatalError,
  };
  writeFileSync(join(REPORTS_DIR, 'e2e.json'), `${JSON.stringify(data, null, 2)}\n`);
  writeFileSync(join(REPORTS_DIR, 'E2E-REPORT.md'), buildReport(data));

  const failed = Boolean(fatalError) || summary.failed > 0 || summary.total === 0;
  if (failed) {
    console.error(`[e2e] ПРОВАЛ: сценариев ${summary.total}, пройдено ${summary.passed}, провалено ${summary.failed}`);
    process.exitCode = 1;
  } else {
    console.log(`[e2e] УСПЕХ: все ${summary.total} сценариев пройдены (${summary.checksPassed}/${summary.checksTotal} проверок, ${(data.durationMs / 1000).toFixed(1)} с)`);
    console.log(`[e2e] отчёты: ${relative(ROOT, join(REPORTS_DIR, 'e2e.json'))}, ${relative(ROOT, join(REPORTS_DIR, 'E2E-REPORT.md'))}`);
  }
}

main().catch((error) => {
  console.error('[e2e] необработанная ошибка:', error);
  process.exit(1);
});
