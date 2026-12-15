#!/usr/bin/env node
// Стресс-харнесс этапа 5В-2: слабый смартфон (CPU 4x) + проверка утечек.
// Автономный Node 22-скрипт без внешних зависимостей: только встроенные модули
// (fetch/WebSocket/node:http/child_process/fs). Последовательность:
// npm run build → vite preview :4176 → headless Chrome → CDP → мобильная
// эмуляция 390×844 DPR 2 touch → ?skipSplash=1&e2e=1&stress=1 → Classic →
// прогрев 2 с → сброс governor → Emulation.setCPUThrottlingRate(4) → замер
// rAF-кадров, renderScale-траектории, памяти и сущностей → отчёты
// reports/stage5c2/.
//
// Особенность headless-среды: под CPU 4x CDP-задачи рендерера могут
// «залипать» на десятки секунд. Поэтому кадры, renderScale и счётчики
// сущностей собирает сам сборщик в странице (rAF), а результаты отправляет
// через navigator.sendBeacon на локальный HTTP-сервер харнесса. CDP
// используется до замера (базовая память) и после него (финальная память,
// скриншот, ошибки); в конце замера сборщик останавливает игровой rAF-цикл
// через отладочный API, чтобы финальные CDP-команды выполнились без гонки
// с рендером. Игровая логика вне ?e2e=1&stress=1 не изменяется.
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const REPORTS_DIR = join(ROOT, 'reports', 'stage5c2');
const DIST_DIR = join(ROOT, 'dist');
const VITE_BIN = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const CHROME_BIN = process.env.CHROME_PATH || 'google-chrome';
const PREVIEW_PORT = 4176;
const PREFERRED_DEBUG_PORT = 9223;
const VIEWPORT = { width: 390, height: 844 };
const DPR = 2;
const CPU_THROTTLE_RATE = 4;
const WARMUP_MS = 2000;
const SAMPLE_INTERVAL_MS = 5000;
const SCREENSHOT_SCALE = 0.5;
const STRESS_PATH = '/?skipSplash=1&e2e=1&stress=1';
const MEASURE_MS = (() => {
  const raw = Number(process.env.STRESS_DURATION_MS);
  return Number.isFinite(raw) && raw >= 30000 && raw <= 60000 ? Math.round(raw) : 30000;
})();
const TELEMETRY_TIMEOUT_MS = MEASURE_MS + 180000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function log(message) {
  console.log(`[stress] ${message}`);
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

function toMb(bytes) {
  return round(bytes / (1024 * 1024), 3);
}

function escapeCell(value) {
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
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

async function findFreePort(start, attempts = 40) {
  for (let port = start; port < start + attempts; port++) {
    if (!(await isPortOpen(port))) return port;
  }
  throw new Error(`Не найден свободный TCP-порт начиная с ${start}`);
}

function ensureBuild() {
  log('сборка production-бандла (npm run build)…');
  const result = spawnSync('npm', ['run', 'build'], { cwd: ROOT, encoding: 'utf8' });
  if (result.status !== 0) {
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    throw new Error(`npm run build завершился с кодом ${result.status}`);
  }
  log('сборка завершена');
  if (!existsSync(join(DIST_DIR, 'index.html'))) {
    throw new Error('dist/index.html отсутствует после сборки');
  }
}

async function waitForPreview(child, port, expectedHtml, timeoutMs = 15000) {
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
        if (text.includes(expectedHtml)) return { ok: true };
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

  send(method, params = {}, timeoutMs = 180000) {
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

class Session {
  constructor(cdp) {
    this.cdp = cdp;
    this.errors = [];
    this.touchSeq = 1;
    cdp.on('Runtime.exceptionThrown', (params) => {
      const details = params.exceptionDetails || {};
      const exception = details.exception || {};
      this.errors.push({
        kind: 'exception',
        text: exception.description || details.text || 'exception',
        url: details.url || '',
        line: details.lineNumber,
      });
    });
    cdp.on('Log.entryAdded', (params) => {
      const entry = params.entry || {};
      if (entry.level === 'error') {
        this.errors.push({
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
      this.errors.push({ kind: 'console', text, url: '', line: 0 });
    });
  }

  async evaluate(expression, timeoutMs = 180000) {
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

  async waitFor(description, expression, predicate = Boolean, timeoutMs = 10000, intervalMs = 50) {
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

  async navigate(url, timeoutMs = 30000) {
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

  async setViewport() {
    await this.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      deviceScaleFactor: DPR,
      mobile: true,
      screenWidth: VIEWPORT.width,
      screenHeight: VIEWPORT.height,
      screenOrientation: { type: 'portraitPrimary', angle: 0 },
    });
    await this.cdp.send('Emulation.setTouchEmulationEnabled', {
      enabled: true,
      maxTouchPoints: 5,
    });
  }

  async waitAppReady(timeoutMs = 15000) {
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

  async tapSelector(selector) {
    const rect = await this.waitFor(
      `кнопка ${selector}`,
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); ` +
        `if (!el) return null; el.scrollIntoView({ block: 'center', inline: 'center' }); ` +
        `const r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return null; ` +
        `return { x: r.x + r.width / 2, y: r.y + r.height / 2, width: r.width, height: r.height }; })()`,
      (value) => value !== null,
      8000,
      50,
    );
    const id = this.touchSeq++;
    const point = { id, x: round(rect.x, 2), y: round(rect.y, 2), radiusX: 4, radiusY: 4, force: 1 };
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await sleep(30);
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [point] });
    await sleep(60);
    return rect;
  }

  async pageErrors() {
    try {
      const value = await this.evaluate(
        'Array.isArray(window.__stressRejectionErrors) ? window.__stressRejectionErrors.slice() : []',
        60000,
      );
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  }

  async memorySample() {
    const started = Date.now();
    await this.cdp.send('HeapProfiler.collectGarbage', {}, 120000);
    const heap = await this.cdp.send('Runtime.getHeapUsage', {}, 60000);
    const perf = await this.cdp.send('Performance.getMetrics', {}, 60000);
    const metrics = {};
    for (const metric of perf.metrics || []) metrics[metric.name] = metric.value;
    return {
      usedSize: heap.usedSize,
      totalSize: heap.totalSize,
      jsHeapUsedSize: metrics.JSHeapUsedSize,
      jsHeapTotalSize: metrics.JSHeapTotalSize,
      nodes: metrics.Nodes,
      documents: metrics.Documents,
      jsEventListeners: metrics.JSEventListeners,
      layoutCount: metrics.LayoutCount,
      taskDuration: metrics.TaskDuration,
      scriptDuration: metrics.ScriptDuration,
      gcMs: Date.now() - started,
    };
  }

  async screenshot(fileName) {
    await sleep(200);
    const response = await this.cdp.send(
      'Page.captureScreenshot',
      {
        format: 'png',
        fromSurface: true,
        clip: { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height, scale: SCREENSHOT_SCALE },
      },
      120000,
    );
    const buffer = Buffer.from(response.data, 'base64');
    const filePath = join(REPORTS_DIR, fileName);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, buffer);
    return {
      file: relative(ROOT, filePath),
      absoluteFile: filePath,
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
      bytes: buffer.length,
      cssWidth: VIEWPORT.width,
      cssHeight: VIEWPORT.height,
      scale: SCREENSHOT_SCALE,
    };
  }
}

function pillowColors(filePath) {
  const script =
    `import sys\n` +
    `from PIL import Image\n` +
    `im = Image.open(sys.argv[1]).convert('RGB')\n` +
    `colors = im.getcolors(maxcolors=10000000)\n` +
    `print(im.width, im.height, len(colors) if colors is not None else -1)\n`;
  const result = spawnSync('python3', ['-c', script, filePath], { encoding: 'utf8' });
  if (result.status !== 0) {
    return { available: false, error: (result.stderr || '').trim() || `python3 exit ${result.status}` };
  }
  const parts = result.stdout.trim().split(/\s+/).map(Number);
  return {
    available: true,
    width: parts[0],
    height: parts[1],
    colors: parts[2],
  };
}

// Сборщик выполняется в странице. Не должен ссылаться на внешние замыкания:
// функция сериализуется через toString() и вызывается в window.
// eslint-disable-next-line no-unused-vars
function runStressCollector(config) {
  const debug = window.__snakeArenaDebug;
  if (!debug) return { started: false, reason: 'no-debug-api' };
  if (config.resetQuality && typeof debug.resetQuality === 'function') {
    debug.resetQuality();
  }
  const start = performance.now();
  const state = {
    running: true,
    rafId: 0,
    times: [],
    lastScale: 1,
    transitions: [],
    samples: [],
    nextSampleAt: config.sampleIntervalMs,
    playerStart: null,
    playerPrev: null,
    playerPathLength: 0,
    maxRadius: 0,
  };
  window.__stressCollector = state;
  const send = (payload) => {
    try {
      const body = JSON.stringify(payload);
      if (typeof navigator.sendBeacon === 'function') {
        navigator.sendBeacon(config.endpoint, body);
      } else {
        fetch(config.endpoint, { method: 'POST', body, keepalive: true }).catch(function () {});
      }
    } catch (error) {
      // телеметрия не должна ломать замер
    }
  };
  const memorySnapshot = (target) => {
    try {
      if (typeof gc === 'function') gc();
    } catch (error) {
      // gc недоступен — сэмпл будет без принудительного GC
    }
    try {
      const memory = performance.memory;
      if (memory) {
        target.jsHeapUsed = memory.usedJSHeapSize;
        target.jsHeapTotal = memory.totalJSHeapSize;
        target.jsHeapLimit = memory.jsHeapSizeLimit;
      }
    } catch (error) {
      // performance.memory недоступен
    }
    try {
      target.domElements = document.getElementsByTagName('*').length;
    } catch (error) {
      // DOM недоступен
    }
  };
  const takeSample = (elapsed, stress) => {
    const sample = {
      tMs: Math.round(elapsed),
      worldTime: stress.worldTime,
      renderScale: stress.renderScale,
      averageFrameMs: stress.averageFrameMs,
      sampleElapsedMs: stress.sampleElapsedMs,
      actors: stress.actors,
      aliveActors: stress.aliveActors,
      loot: stress.loot,
      lootCapacity: stress.lootCapacity,
      lootTarget: stress.lootTarget,
      bossKind: stress.bossKind,
      bossActive: stress.bossActive,
      bossArmor: stress.bossArmor,
      bossLength: stress.bossLength,
      playerLength: stress.playerLength,
      playerX: stress.playerX,
      playerY: stress.playerY,
      playerAlive: stress.playerAlive,
      playerShield: stress.playerShield,
      magnetActive: stress.magnetActive,
      frenzyActive: stress.frenzyActive,
      boostActive: stress.boostActive,
    };
    memorySnapshot(sample);
    state.samples.push(sample);
    send({ type: 'sample', sample });
    return sample;
  };
  const finish = () => {
    state.running = false;
    if (state.rafId) cancelAnimationFrame(state.rafId);
    const times = state.times;
    const frameCount = Math.max(0, times.length - 1);
    const deltas = [];
    let sum = 0;
    for (let i = 1; i < times.length; i++) {
      const delta = times[i] - times[i - 1];
      deltas.push(delta);
      sum += delta;
    }
    const sorted = deltas.slice().sort(function (a, b) {
      return a - b;
    });
    const quantile = function (p) {
      if (sorted.length === 0) return 0;
      const index = Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)));
      return sorted[index];
    };
    const first = times.length > 0 ? times[0] : 0;
    const last = times.length > 0 ? times[times.length - 1] : 0;
    const durationMs = last - first;
    const avg = frameCount > 0 ? sum / frameCount : 0;
    let stress = null;
    try {
      stress = debug.stress();
    } catch (error) {
      // состояние недоступно
    }
    let dstate = null;
    try {
      dstate = debug.state();
    } catch (error) {
      // состояние недоступно
    }
    const frames = {
      frames: frameCount,
      durationMs: durationMs,
      avgMs: avg,
      minMs: sorted.length > 0 ? sorted[0] : 0,
      maxMs: sorted.length > 0 ? sorted[sorted.length - 1] : 0,
      p50Ms: quantile(0.5),
      p95Ms: quantile(0.95),
      p99Ms: quantile(0.99),
      fpsByAvg: avg > 0 ? 1000 / avg : 0,
      fpsByDuration: durationMs > 0 ? (frameCount / durationMs) * 1000 : 0,
      over50Ms: sorted.filter(function (value) {
        return value > 50;
      }).length,
      over100Ms: sorted.filter(function (value) {
        return value > 100;
      }).length,
    };
    // Финальный пост-GC сэмпл уже вне окна кадров.
    if (stress) takeSample(performance.now() - start, stress);
    const result = {
      type: 'final',
      frames: frames,
      transitions: state.transitions,
      samples: state.samples,
      finalSample: state.samples.length > 0 ? state.samples[state.samples.length - 1] : null,
      player: {
        start: state.playerStart,
        end: stress ? { x: stress.playerX, y: stress.playerY } : null,
        pathLengthPx: state.playerPathLength,
        maxRadiusPx: state.maxRadius,
      },
      finalStress: stress,
      finalState: dstate
        ? {
            phase: dstate.phase,
            mode: dstate.mode,
            renderScale: dstate.renderScale,
            autoFps: dstate.autoFps,
            frameStats: dstate.frameStats,
            worldTime: dstate.worldTime,
            player: dstate.player,
            runId: dstate.runId,
            coins: dstate.coins,
          }
        : null,
      endElapsedMs: performance.now() - start,
      gcAvailable: typeof gc === 'function',
      stopped: false,
    };
    // Останавливаем игровой rAF-цикл, чтобы CDP-команды харнесса выполнились
    // без конкуренции с рендером; факт остановки фиксируем в отчёте.
    try {
      if (config.stopLoop && typeof debug.stopLoop === 'function') {
        debug.stopLoop();
        result.stopped = true;
      }
    } catch (error) {
      // остановка не критична для данных замера
    }
    send(result);
    window.__stressFinal = result;
    return result;
  };
  const tick = function (now) {
    if (!state.running) return;
    state.times.push(now);
    const elapsed = Math.max(0, now - start);
    let stress = null;
    try {
      stress = debug.stress();
    } catch (error) {
      // состояние недоступно
    }
    if (stress) {
      if (stress.renderScale !== state.lastScale) {
        state.transitions.push({
          tMs: Math.round(elapsed),
          from: state.lastScale,
          to: stress.renderScale,
          averageFrameMs: stress.averageFrameMs,
          sampleElapsedMs: stress.sampleElapsedMs,
        });
        state.lastScale = stress.renderScale;
      }
      if (state.playerStart === null) {
        state.playerStart = { x: stress.playerX, y: stress.playerY };
        state.playerPrev = { x: stress.playerX, y: stress.playerY };
      } else if (state.playerPrev) {
        state.playerPathLength += Math.hypot(
          stress.playerX - state.playerPrev.x,
          stress.playerY - state.playerPrev.y,
        );
        state.playerPrev.x = stress.playerX;
        state.playerPrev.y = stress.playerY;
        const radius = Math.hypot(stress.playerX, stress.playerY);
        if (radius > state.maxRadius) state.maxRadius = radius;
      }
      if (elapsed >= state.nextSampleAt) {
        takeSample(elapsed, stress);
        state.nextSampleAt += config.sampleIntervalMs;
      }
    }
    if (elapsed >= config.durationMs) {
      finish();
      return;
    }
    state.rafId = requestAnimationFrame(tick);
  };
  state.rafId = requestAnimationFrame(tick);
  return {
    started: true,
    endpoint: config.endpoint,
    durationMs: config.durationMs,
    sampleIntervalMs: config.sampleIntervalMs,
    startAt: start,
  };
}

const POLL_STATE = `(() => {
  const d = window.__snakeArenaDebug;
  const s = d.state();
  const st = d.stress();
  return {
    phase: s.phase,
    mode: s.mode,
    renderScale: s.renderScale,
    autoFps: s.autoFps,
    frameStats: s.frameStats,
    worldTime: s.worldTime,
    player: s.player,
    saveSettingsQuality: s.save && s.save.settings ? s.save.settings.quality : null,
    stress: st,
  };
})()`;

function normalizeFrames(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const keys = [
    'durationMs',
    'avgMs',
    'minMs',
    'maxMs',
    'p50Ms',
    'p95Ms',
    'p99Ms',
    'fpsByAvg',
    'fpsByDuration',
  ];
  const out = { frames: raw.frames, samples: raw.samples ?? null };
  for (const key of keys) out[key] = round(raw[key], 3);
  out.over50Ms = raw.over50Ms ?? null;
  out.over100Ms = raw.over100Ms ?? null;
  return out;
}

function memoryPointCdp(sample) {
  return {
    usedSizeMb: toMb(sample.usedSize),
    totalSizeMb: toMb(sample.totalSize),
    jsHeapUsedSizeMb: toMb(sample.jsHeapUsedSize),
    jsHeapTotalSizeMb: toMb(sample.jsHeapTotalSize),
    nodes: sample.nodes,
    documents: sample.documents,
    jsEventListeners: sample.jsEventListeners,
    layoutCount: sample.layoutCount,
  };
}

function memoryPointPage(sample) {
  return {
    tMs: sample.tMs,
    jsHeapUsedMb: typeof sample.jsHeapUsed === 'number' ? toMb(sample.jsHeapUsed) : null,
    jsHeapUsed: sample.jsHeapUsed ?? null,
    jsHeapTotalMb: typeof sample.jsHeapTotal === 'number' ? toMb(sample.jsHeapTotal) : null,
    jsHeapLimitMb: typeof sample.jsHeapLimit === 'number' ? toMb(sample.jsHeapLimit) : null,
    domElements: sample.domElements ?? null,
  };
}

function addCheck(checks, name, condition, actual, expected) {
  checks.push({ name, ok: Boolean(condition), actual, expected });
}

function buildReport(data) {
  const lines = [];
  lines.push('# Стресс-отчёт этапа 5В-2 — слабый смартфон (CPU 4x)');
  lines.push('');
  lines.push(`- Дата запуска: ${data.startedAt}`);
  lines.push(`- Дата завершения: ${data.finishedAt}`);
  lines.push(`- Длительность прогона: ${(data.durationMs / 1000).toFixed(1)} с`);
  lines.push(
    `- Окружение: Node ${data.environment.node}, ${data.environment.chrome}, платформа ${data.environment.platform}`,
  );
  lines.push(
    `- Chrome: \`--headless=new --disable-gpu\` (программный рендеринг), ` +
      `\`Emulation.setCPUThrottlingRate(${data.environment.cpuThrottleRate})\``,
  );
  lines.push(
    `- Эмуляция: ${data.environment.viewport.width}×${data.environment.viewport.height}, ` +
      `DPR ${data.environment.viewport.dpr}, touch; URL: \`${data.environment.url}\``,
  );
  lines.push(
    `- Preview: \`${data.environment.baseUrl}\` (порт ${data.environment.previewPort}); ` +
      `CDP-порт ${data.environment.debugPort}` +
      (data.environment.debugPortFallback
        ? ` (порт ${data.environment.debugPortRequested} был занят другим процессом — использован свободный)`
        : ''),
  );
  lines.push(
    `- Замер: целевое окно ${data.environment.measureTargetMs} мс, фактически собрано ` +
      `${data.frames ? data.frames.durationMs : 'n/a'} мс кадров; прогрев ${data.environment.warmupMs} мс; ` +
      `сэмплы памяти/сущностей каждые ~${data.environment.sampleIntervalMs} мс`,
  );
  lines.push(
    `- Итог: **${data.passed ? 'PASS' : 'FAIL'}**; проверок ${data.summary.checksPassed}/${data.summary.checksTotal}` +
      (data.summary.checksFailed ? `, провалено ${data.summary.checksFailed}` : '') +
      (data.summary.checksSkipped ? `, пропущено ${data.summary.checksSkipped}` : ''),
  );
  lines.push('');
  if (data.fatalError) {
    lines.push('## Фатальная ошибка');
    lines.push('');
    lines.push('```');
    lines.push(String(data.fatalError));
    lines.push('```');
    lines.push('');
  }
  lines.push('## Сцена стресса');
  lines.push('');
  if (data.setup) {
    lines.push('```json');
    lines.push(JSON.stringify(data.setup, null, 2));
    lines.push('```');
  } else {
    lines.push('Сцена не запущена.');
  }
  lines.push('');
  lines.push(
    'Сцена `?skipSplash=1&e2e=1&stress=1` создаёт реальный `World` Classic ' +
      '(15 ботов + игрок, `lootTarget = 700`), спавнит босса `neon-titan` через ' +
      '`World.spawnBoss`, включает лихорадку (`startEvent("frenzy")`), магнит/щит ' +
      'игрока и бесплатный буст; автопилот ведёт игрока по кругу вокруг центра. ' +
      'Сущности не заглушаются, рендер штатный; вне `stress=1` баланс и логика не меняются. ' +
      'Перед включением CPU-троттлинга governor сбрасывается в 1.0 (как старт с Auto), ' +
      'чтобы траектория 1.0 → 0.85 → 0.72 фиксировала реакцию именно на 4x, а не деградацию от меню/прогрева.',
  );
  lines.push('');
  lines.push('## Времена кадров (rAF-сборщик в странице)');
  lines.push('');
  if (data.frames && data.frames.frames > 0) {
    lines.push('| Показатель | Значение |');
    lines.push('| --- | ---: |');
    lines.push(`| Кадров | ${data.frames.frames} |`);
    lines.push(`| Длительность окна, мс | ${data.frames.durationMs} |`);
    lines.push(`| FPS по среднему | ${data.frames.fpsByAvg} |`);
    lines.push(`| FPS по длительности | ${data.frames.fpsByDuration} |`);
    lines.push(`| Среднее, мс | ${data.frames.avgMs} |`);
    lines.push(`| p50, мс | ${data.frames.p50Ms} |`);
    lines.push(`| p95, мс | ${data.frames.p95Ms} |`);
    lines.push(`| p99, мс | ${data.frames.p99Ms} |`);
    lines.push(`| max, мс | ${data.frames.maxMs} |`);
    lines.push(`| min, мс | ${data.frames.minMs} |`);
    lines.push(`| Кадров > 50 мс | ${data.frames.over50Ms} |`);
    lines.push(`| Кадров > 100 мс | ${data.frames.over100Ms} |`);
  } else {
    lines.push('Данные rAF отсутствуют (сборщик не набрал кадров).');
  }
  lines.push('');
  lines.push(
    'Примечание: замер идёт в headless Chrome с программным рендерингом под ' +
      'CPU-троттлингом 4x. Каждые ~5 с сборщик вызывает `gc()` (флаг `--js-flags=--expose-gc`), ' +
      'что может добавлять отдельные всплески времени кадра; значения не сглаживались.',
  );
  lines.push('');
  lines.push('## Auto-FPS governor (renderScale)');
  lines.push('');
  if (data.autoFps) {
    lines.push(`- Начальный renderScale: ${data.autoFps.initialRenderScale}`);
    lines.push(`- Итоговый renderScale: ${data.autoFps.finalRenderScale}`);
    lines.push(`- Сработал (снижение): ${data.autoFps.triggered ? 'да' : 'нет'}`);
    lines.push(
      `- Первое снижение: ${data.autoFps.firstChangeMs === null ? 'нет' : `${data.autoFps.firstChangeMs} мс после включения троттлинга`}`,
    );
    lines.push(`- Достигнут 0.85: ${data.autoFps.reached085 ? 'да' : 'нет'}`);
    lines.push(`- Достигнут 0.72: ${data.autoFps.reached072 ? 'да' : 'нет'}`);
    lines.push(`- Ожидалось по среднему кадру (>19 мс): ${data.autoFps.expectedByFrameTime ? 'да' : 'нет'}`);
    if (data.autoFps.appFrameStats) {
      lines.push(`- Штатный \`__snakeArenaStats\`: ${formatValue(data.autoFps.appFrameStats)}`);
    } else {
      lines.push('- Штатный `__snakeArenaStats`: не сформирован (180 измеренных кадров не набраны)');
    }
    lines.push('');
    lines.push('| t, мс | renderScale | averageFrameMs governor | sampleElapsedMs |');
    lines.push('| ---: | ---: | ---: | ---: |');
    for (const row of data.autoFps.timeline) {
      lines.push(
        `| ${row.tMs} | ${row.renderScale} | ${row.averageFrameMs} | ${row.sampleElapsedMs} |`,
      );
    }
    lines.push('');
    lines.push('Переходы ступени:');
    lines.push('');
    if (data.autoFps.transitions.length === 0) {
      lines.push('- переходов нет');
    } else {
      for (const transition of data.autoFps.transitions) {
        lines.push(
          `- ${transition.tMs} мс: ${transition.from} → ${transition.to} ` +
            `(средний кадр governor ${transition.averageFrameMs} мс, окно ${transition.sampleElapsedMs} мс)`,
        );
      }
    }
    lines.push('');
    lines.push(`Вывод: ${data.autoFps.conclusion}`);
  } else {
    lines.push('Данные Auto-FPS отсутствуют.');
  }
  lines.push('');
  lines.push('## Память и утечки');
  lines.push('');
  lines.push(
    'Методика: базовый и финальный замеры — CDP `HeapProfiler.collectGarbage` + ' +
      '`Runtime.getHeapUsage` + `Performance.getMetrics` (JSHeapUsedSize, Nodes, Documents). ' +
      'Внутри окна замера CDP-команды под CPU 4x могут блокироваться на десятки секунд, ' +
      'поэтому сэмплы каждые ~5 с снимаются в странице: `gc()` (флаг `--js-flags=--expose-gc`) + ' +
      '`performance.memory` (JS heap после GC) и число DOM-элементов.',
  );
  lines.push('');
  if (data.memory) {
    lines.push('### CDP: до и после замера');
    lines.push('');
    lines.push('| Точка | t, мс | usedSize, МБ | JSHeapUsedSize, МБ | Nodes | Documents | GC, мс |');
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    if (data.memory.baseline) {
      const point = memoryPointCdp(data.memory.baseline);
      lines.push(
        `| Базовая (до троттлинга, после GC) | 0 | ${point.usedSizeMb} | ${point.jsHeapUsedSizeMb} | ` +
          `${point.nodes} | ${point.documents} | ${data.memory.baseline.gcMs ?? 'n/a'} |`,
      );
    }
    if (data.memory.finalCdp) {
      const point = memoryPointCdp(data.memory.finalCdp);
      lines.push(
        `| Финальная (после замера, после GC) | ${data.memory.finalCdpTMs ?? 'n/a'} | ${point.usedSizeMb} | ` +
          `${point.jsHeapUsedSizeMb} | ${point.nodes} | ${point.documents} | ${data.memory.finalCdp.gcMs ?? 'n/a'} |`,
      );
    }
    lines.push('');
    lines.push('### Сэмплы в процессе замера (страница, после `gc()`)');
    lines.push('');
    lines.push('| t, мс | JS heap, МБ | DOM-элементов | Лут | Акторы | Живые | Boss armor | renderScale |');
    lines.push('| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const sample of data.memory.pageSamples) {
      const point = memoryPointPage(sample);
      lines.push(
        `| ${sample.tMs} | ${point.jsHeapUsedMb ?? 'n/a'} | ${point.domElements ?? 'n/a'} | ${sample.loot} | ` +
          `${sample.actors} | ${sample.aliveActors} | ${sample.bossArmor} | ${sample.renderScale} |`,
      );
    }
    lines.push('');
    lines.push('Тренд за финальные 20 с (page-side heap после `gc()`):');
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(data.memory.final20s, null, 2));
    lines.push('```');
    lines.push('');
    lines.push(`Вывод: ${data.memory.conclusion}`);
  } else {
    lines.push('Данные памяти отсутствуют.');
  }
  lines.push('');
  lines.push('## Сущности и игрок');
  lines.push('');
  if (data.entities) {
    lines.push('| t, мс | Акторы | Живые | Лут | Босс | Броня | Магнит | Щит | Лихорадка | Буст |');
    lines.push('| ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | --- |');
    for (const sample of data.entities.samples) {
      const st = sample;
      lines.push(
        `| ${st.tMs} | ${st.actors} | ${st.aliveActors} | ${st.loot} | ` +
          `${st.bossKind || '—'}${st.bossActive ? ' (активен)' : ' (не активен)'} | ${st.bossArmor} | ` +
          `${st.magnetActive ? 'да' : 'нет'} | ${st.playerShield} | ${st.frenzyActive ? 'да' : 'нет'} | ${st.boostActive ? 'да' : 'нет'} |`,
      );
    }
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(data.entities.summary, null, 2));
    lines.push('```');
    lines.push('');
    lines.push(`Игрок: ${formatValue(data.playerMovement)}`);
    lines.push('');
    lines.push(`Вывод: ${data.entities.conclusion}`);
  } else {
    lines.push('Данные сущностей отсутствуют.');
  }
  lines.push('');
  lines.push('## Проверки');
  lines.push('');
  lines.push('| Проверка | OK | Факт | Ожидалось |');
  lines.push('| --- | --- | --- | --- |');
  for (const check of data.checks) {
    const mark = check.skipped ? 'пропуск' : check.ok ? 'да' : 'НЕТ';
    lines.push(
      `| ${escapeCell(check.name)} | ${mark} | ${escapeCell(formatValue(check.actual))} | ${escapeCell(formatValue(check.expected))} |`,
    );
  }
  lines.push('');
  lines.push('## Ошибки страницы и консоли');
  lines.push('');
  if (data.cdpErrors.length === 0 && data.pageErrors.length === 0) {
    lines.push(
      'Не обнаружено (Runtime.exceptionThrown, Log.entryAdded level=error, console.error, ' +
        'window error/unhandledrejection — пусто).',
    );
  } else {
    lines.push('CDP:');
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(data.cdpErrors, null, 2));
    lines.push('```');
    lines.push('');
    lines.push('Страница:');
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(data.pageErrors, null, 2));
    lines.push('```');
  }
  lines.push('');
  lines.push('## Скриншот');
  lines.push('');
  if (data.screenshot) {
    lines.push(
      `- Файл: \`${data.screenshot.file}\` (${data.screenshot.width}×${data.screenshot.height}, ${data.screenshot.bytes} Б)`,
    );
    if (data.screenshot.pillow && data.screenshot.pillow.available) {
      lines.push(
        `- Pillow: ${data.screenshot.pillow.width}×${data.screenshot.pillow.height}, уникальных цветов: ${data.screenshot.pillow.colors}`,
      );
    } else {
      lines.push(
        `- Pillow: недоступен (${data.screenshot.pillow ? data.screenshot.pillow.error : 'нет данных'})`,
      );
    }
    lines.push(
      '- Скриншот снят после остановки игрового rAF-цикла (отладочный `stopLoop()`): ' +
        'canvas сохраняет последний отрисованный стресс-кадр.',
    );
  } else {
    lines.push('Скриншот не снят.');
  }
  lines.push('');
  lines.push('## Ограничения');
  lines.push('');
  lines.push(
    '- Headless Chrome с `--disable-gpu` рисует Canvas 2D программно; абсолютные времена кадров ' +
      'не равны реальному смартфону, но показывают относительную нагрузку и работу авто-деградации.',
  );
  lines.push(
    '- `Emulation.setCPUThrottlingRate(4)` троттлит CPU рендерера, но не эмулирует слабый GPU, ' +
      'память и троттлинг реального Android-устройства. На загруженной машине под 4x возможны ' +
      'длительные паузы главного потока (десятки секунд), что отражается в max/p99 и может растянуть окно.',
  );
  lines.push(
    '- Во время замера CDP-задачи рендерера могут не выполняться под CPU 4x, поэтому кадры, ' +
      'renderScale и сэмплы сущностей/памяти собираются в странице и передаются через sendBeacon. ' +
      'CDP-метрики памяти снимаются до и после замера.',
  );
  lines.push(
    '- В сэмплах памяти внутри замера используется `performance.memory` (после `gc()`), а не ' +
      '`Runtime.getHeapUsage`: значения могут отличаться от CDP-метрик на величину служебного оверхеда.',
  );
  lines.push(
    '- Временные метки renderScale-траектории привязаны к rAF-кадру; при паузах главного потока ' +
      'точность падает до размера паузы. Governor сброшен в 1.0 в начале окна замера.',
  );
  lines.push(
    '- Сцена `stress=1` — тестовый хук: `lootTarget=700`, босс, лихорадка/буст, магнит/щит и ' +
      'автопилот включаются только при `?e2e=1&stress=1`; игровой баланс вне этого режима не изменён.',
  );
  if (data.notes && data.notes.length > 0) {
    lines.push('');
    lines.push('Дополнительные примечания:');
    for (const note of data.notes) lines.push(`- ${note}`);
  }
  lines.push('');
  lines.push('## Файлы отчёта');
  lines.push('');
  lines.push('- `reports/stage5c2/stress.json` — машиночитаемые данные');
  lines.push('- `reports/stage5c2/STRESS-REPORT.md` — этот отчёт');
  lines.push('- `reports/stage5c2/stress.png` — скриншот сцены');
  lines.push('');
  return lines.join('\n');
}

async function startTelemetryServer() {
  const telemetry = { samples: [], final: null, errors: 0 };
  const server = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/telemetry') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 4_000_000) req.destroy();
      });
      req.on('end', () => {
        try {
          const message = JSON.parse(body);
          if (message && message.type === 'final') telemetry.final = message;
          else if (message && message.type === 'sample') telemetry.samples.push(message.sample);
        } catch {
          telemetry.errors++;
        }
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': '*',
        });
        res.end();
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  return {
    server,
    telemetry,
    endpoint: `http://127.0.0.1:${address.port}/telemetry`,
  };
}

async function main() {
  mkdirSync(REPORTS_DIR, { recursive: true });
  const startedAt = new Date();
  const startedPerf = Date.now();
  let previewChild = null;
  let chromeChild = null;
  let profileDir = null;
  let client = null;
  let session = null;
  let telemetryServer = null;
  let telemetryEndpoint = '';
  let telemetry = null;
  let fatalError = null;
  let previewPort = null;
  let debugPort = null;
  let chromeVersion = 'unknown';
  let baseUrl = '';
  const notes = [];
  const checks = [];
  const setup = {};
  const data = {
    startedAt: null,
    finishedAt: null,
    durationMs: 0,
    environment: {
      node: process.version,
      chrome: 'unknown',
      platform: process.platform,
      previewPort: null,
      debugPort: null,
      debugPortRequested: PREFERRED_DEBUG_PORT,
      debugPortFallback: false,
      baseUrl: '',
      url: '',
      viewport: { width: VIEWPORT.width, height: VIEWPORT.height, dpr: DPR },
      cpuThrottleRate: CPU_THROTTLE_RATE,
      warmupMs: WARMUP_MS,
      measureTargetMs: MEASURE_MS,
      sampleIntervalMs: SAMPLE_INTERVAL_MS,
      telemetryTransport: 'navigator.sendBeacon → локальный HTTP-сервер харнесса',
    },
    setup: null,
    frames: null,
    autoFps: null,
    memory: null,
    entities: null,
    playerMovement: null,
    checks: [],
    cdpErrors: [],
    pageErrors: [],
    screenshot: null,
    notes,
    summary: { checksTotal: 0, checksPassed: 0, checksFailed: 0, checksSkipped: 0 },
    passed: false,
    fatalError: null,
  };

  try {
    ensureBuild();
    const distIndex = readFileSync(join(DIST_DIR, 'index.html'), 'utf8');
    const assetMatch = distIndex.match(/assets\/index-[^"']+\.js/);
    const assetMarker = assetMatch ? assetMatch[0] : '<script';

    if (await isPortOpen(PREVIEW_PORT)) {
      throw new Error(
        `порт ${PREVIEW_PORT} занят другим процессом; стресс-харнесс не трогает чужие процессы. ` +
          'Освободите порт и повторите запуск.',
      );
    }
    const child = spawn(
      process.execPath,
      [VITE_BIN, 'preview', '--port', String(PREVIEW_PORT), '--strictPort', '--host', '127.0.0.1'],
      { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
    );
    if (child.stdout) child.stdout.resume();
    const ready = await waitForPreview(child, PREVIEW_PORT, assetMarker);
    if (!ready.ok) {
      await stopPid(child.pid);
      throw new Error(`vite preview на порту ${PREVIEW_PORT} не поднялся: ${ready.reason}`);
    }
    previewChild = child;
    previewPort = PREVIEW_PORT;
    baseUrl = `http://127.0.0.1:${previewPort}/`;
    data.environment.previewPort = previewPort;
    data.environment.baseUrl = baseUrl;
    data.environment.url = `${baseUrl}${STRESS_PATH.slice(1)}`;
    log(`preview готов: ${baseUrl}`);

    const telemetrySetup = await startTelemetryServer();
    telemetryServer = telemetrySetup.server;
    telemetry = telemetrySetup.telemetry;
    telemetryEndpoint = telemetrySetup.endpoint;

    debugPort = await findFreePort(PREFERRED_DEBUG_PORT);
    data.environment.debugPort = debugPort;
    data.environment.debugPortFallback = debugPort !== PREFERRED_DEBUG_PORT;
    if (data.environment.debugPortFallback) {
      notes.push(
        `CDP-порт ${PREFERRED_DEBUG_PORT} был занят другим процессом; использован свободный порт ${debugPort}.`,
      );
      log(`CDP-порт ${PREFERRED_DEBUG_PORT} занят — использую ${debugPort}`);
    }
    profileDir = mkdtempSync(join(tmpdir(), 'snake-arena-stress-'));
    chromeChild = spawn(
      CHROME_BIN,
      [
        '--headless=new',
        '--disable-gpu',
        `--remote-debugging-port=${debugPort}`,
        `--user-data-dir=${profileDir}`,
        '--hide-scrollbars',
        `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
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
        '--js-flags=--expose-gc',
        '--remote-allow-origins=*',
        'about:blank',
      ],
      { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'], detached: true },
    );
    if (chromeChild.stderr) chromeChild.stderr.resume();
    log(`Chrome запущен (PID ${chromeChild.pid}), CDP-порт ${debugPort}, профиль ${profileDir}`);

    let versionInfo = null;
    let targets = null;
    for (let attempt = 0; attempt < 120; attempt++) {
      try {
        const versionResponse = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
        if (versionResponse.ok) {
          versionInfo = await versionResponse.json();
          const listResponse = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
          if (listResponse.ok) {
            targets = await listResponse.json();
            if (
              Array.isArray(targets) &&
              targets.some((target) => target.type === 'page' && !String(target.url || '').startsWith('devtools://'))
            ) {
              break;
            }
          }
        }
      } catch {
        // Chrome ещё поднимается
      }
      await sleep(150);
    }
    if (!versionInfo || !Array.isArray(targets)) {
      throw new Error('Chrome не ответил на /json/version и /json/list');
    }
    chromeVersion = versionInfo.Browser || 'unknown';
    data.environment.chrome = chromeVersion;
    const pageTarget = targets.find(
      (target) => target.type === 'page' && !String(target.url || '').startsWith('devtools://'),
    );
    if (!pageTarget || !pageTarget.webSocketDebuggerUrl) {
      throw new Error('В /json/list нет page-цели с webSocketDebuggerUrl');
    }
    log(`Chrome: ${chromeVersion}; цель ${pageTarget.id || pageTarget.url}`);

    client = await CdpClient.connect(pageTarget.webSocketDebuggerUrl);
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Log.enable');
    // Изоляция от внешней сети: OTA-манифест на github.io блокируется, как в e2e-cdp.mjs,
    // чтобы стресс-замер не зависел от CORS/доступности внешнего хоста и не писал ошибок в консоль.
    await client.send('Network.enable');
    await client.send('Network.setBlockedURLs', { urls: ['*lbb4000-dotcom.github.io*'] });
    await client.send('Performance.enable');
    await client.send('HeapProfiler.enable');
    await client.send('Page.addScriptToEvaluateOnNewDocument', {
      source:
        `window.__stressRejectionErrors = []; ` +
        `window.addEventListener('error', function (event) { ` +
        `window.__stressRejectionErrors.push({ type: 'error', ` +
        `message: String((event && (event.message || event.error)) || 'error'), ` +
        `filename: (event && event.filename) || '', lineno: (event && event.lineno) || 0 }); }); ` +
        `window.addEventListener('unhandledrejection', function (event) { ` +
        `window.__stressRejectionErrors.push({ type: 'unhandledrejection', ` +
        `message: String((event && event.reason) || 'rejection') }); });`,
    });
    session = new Session(client);
    await session.setViewport();

    // Чистое сохранение (дефолтный пресет Auto), затем точный URL стресса.
    await client.send('Storage.clearDataForOrigin', {
      origin: new URL(baseUrl).origin,
      storageTypes: 'local_storage,session_storage',
    });
    await session.navigate(data.environment.url);
    await session.waitAppReady();
    const menuState = await session.evaluate(
      '(() => { const s = window.__snakeArenaDebug.state(); return { phase: s.phase, menuOpen: s.menuOpen, quality: s.save.settings.quality }; })()',
    );
    log(`меню: ${formatValue(menuState)}`);

    // Запуск Classic реальным касанием (даёт user gesture для audio/vibrate).
    const cardRect = await session.tapSelector('button[data-play-mode="classic"]');
    log(`Classic нажат: (${round(cardRect.x)}, ${round(cardRect.y)})`);
    const playState = await session.waitFor(
      'старт Classic',
      '(() => { const s = window.__snakeArenaDebug.state(); return { phase: s.phase, mode: s.mode, runId: s.runId }; })()',
      (value) => value && value.phase === 'game' && value.mode === 'classic' && value.runId !== null,
      12000,
      60,
    );

    log(`прогрев ${WARMUP_MS} мс…`);
    await sleep(WARMUP_MS);

    // Для чистого старта траектории 1.0 → 0.85 → 0.72 сбрасываем ступень
    // governor перед включением троттлинга; повторный сброс выполняется
    // сборщиком в первом же кадре окна замера.
    await session.evaluate('window.__snakeArenaDebug.resetQuality(); true');
    const initial = await session.evaluate(POLL_STATE);
    const initialStress = initial.stress;
    setup.mode = 'classic';
    setup.query = STRESS_PATH;
    setup.quality = initial.saveSettingsQuality;
    setup.menu = menuState;
    setup.play = playState;
    setup.warmupMs = WARMUP_MS;
    setup.governorResetAtMeasureStart = true;
    setup.initialRenderScale = initial.renderScale;
    setup.lootTarget = initialStress.lootTarget;
    setup.actors = initialStress.actors;
    setup.loot = initialStress.loot;
    setup.bossKind = initialStress.bossKind;
    setup.bossActive = initialStress.bossActive;
    setup.bossArmor = initialStress.bossArmor;
    setup.magnetActive = initialStress.magnetActive;
    setup.playerShield = initialStress.playerShield;
    setup.frenzyActive = initialStress.frenzyActive;
    setup.boostActive = initialStress.boostActive;
    setup.initialWorldTime = round(initial.worldTime, 3);
    data.setup = setup;
    data.environment.initialQuality = initial.saveSettingsQuality;

    const baselineMemory = await session.memorySample();

    addCheck(
      checks,
      'Classic запущен, stress-режим активен, отладочный API доступен',
      playState.phase === 'game' && playState.mode === 'classic' && initialStress.enabled === true,
      { phase: playState.phase, mode: playState.mode, stressEnabled: initialStress.enabled },
      { phase: 'game', mode: 'classic', stressEnabled: true },
    );
    addCheck(
      checks,
      '16 акторов (15 ботов + игрок) и цель лута 700',
      initialStress.actors === 16 && initialStress.lootTarget === 700,
      { actors: initialStress.actors, lootTarget: initialStress.lootTarget },
      { actors: 16, lootTarget: 700 },
    );
    addCheck(
      checks,
      'стартовый лут ≥ 500 и в пределах ёмкости пула',
      initialStress.loot >= 500 && initialStress.loot <= initialStress.lootCapacity,
      { loot: initialStress.loot, capacity: initialStress.lootCapacity },
      { loot: '>= 500 и <= 900', capacity: 900 },
    );
    addCheck(
      checks,
      'босс neon-titan активен',
      initialStress.bossKind === 'neon-titan' && initialStress.bossActive === true,
      { bossKind: initialStress.bossKind, bossActive: initialStress.bossActive, armor: initialStress.bossArmor },
      { bossKind: 'neon-titan', bossActive: true },
    );
    addCheck(
      checks,
      'активны лихорадка, буст, магнит и щит игрока',
      initialStress.frenzyActive === true &&
        initialStress.boostActive === true &&
        initialStress.magnetActive === true &&
        initialStress.playerShield >= 1,
      {
        frenzyActive: initialStress.frenzyActive,
        boostActive: initialStress.boostActive,
        magnetActive: initialStress.magnetActive,
        playerShield: initialStress.playerShield,
      },
      { frenzyActive: true, boostActive: true, magnetActive: true, playerShield: 1 },
    );
    addCheck(
      checks,
      'пресет качества Auto и старт governor с renderScale 1.0',
      initial.saveSettingsQuality === 'auto' && initial.renderScale === 1,
      { quality: initial.saveSettingsQuality, renderScale: initial.renderScale },
      { quality: 'auto', renderScale: 1 },
    );

    const collectorConfig = {
      durationMs: MEASURE_MS,
      sampleIntervalMs: SAMPLE_INTERVAL_MS,
      endpoint: telemetryEndpoint,
      resetQuality: true,
      stopLoop: true,
    };
    log(`включаю CPU throttling ${CPU_THROTTLE_RATE}x и запускаю in-page сборщик на ${MEASURE_MS} мс…`);
    await client.send('Emulation.setCPUThrottlingRate', { rate: CPU_THROTTLE_RATE });
    const collectorStart = await session.evaluate(
      `(${runStressCollector.toString()})(${JSON.stringify(collectorConfig)})`,
      180000,
    );
    log(`сборщик запущен: ${formatValue(collectorStart)}`);

    // Ждём финальную телеметрию через HTTP, не занимая CDP.
    const deadline = Date.now() + TELEMETRY_TIMEOUT_MS;
    while (!telemetry.final && Date.now() < deadline) {
      await sleep(250);
    }
    if (!telemetry.final) {
      throw new Error(
        `телеметрия замера не получена за ${Math.round(TELEMETRY_TIMEOUT_MS / 1000)} с ` +
          `(сэмплов получено: ${telemetry.samples.length})`,
      );
    }
    const final = telemetry.final;
    log(
      `телеметрия получена: кадров ${final.frames ? final.frames.frames : 'n/a'}, ` +
        `длительность ${final.frames ? Math.round(final.frames.durationMs) : 'n/a'} мс, ` +
        `сэмплов ${final.samples ? final.samples.length : 0}, loop stopped=${final.stopped}`,
    );

    // Даём браузеру обработать остановку rAF-цикла.
    await sleep(500);

    // После остановки игрового цикла CDP снова доступен; снимаем финальные метрики.
    try {
      await client.send('Emulation.setCPUThrottlingRate', { rate: 1 }, 60000);
    } catch (error) {
      notes.push(`Не удалось снять CPU-троттлинг после замера: ${String((error && error.message) || error)}`);
    }
    let finalCdpMemory = null;
    let finalCdpError = null;
    try {
      finalCdpMemory = await session.memorySample();
    } catch (error) {
      finalCdpError = String((error && error.message) || error);
      notes.push(`Финальные CDP-метрики памяти не получены: ${finalCdpError}`);
    }
    const finalStateAfter = await (async () => {
      try {
        return await session.evaluate(POLL_STATE, 60000);
      } catch (error) {
        notes.push(`Финальный state() не получен: ${String((error && error.message) || error)}`);
        return null;
      }
    })();

    const frames = normalizeFrames(final.frames);
    const pageSamples = Array.isArray(final.samples) ? final.samples : telemetry.samples;
    const initialEntitySample = {
      tMs: 0,
      worldTime: initialStress.worldTime,
      renderScale: initial.renderScale,
      averageFrameMs: 0,
      sampleElapsedMs: 0,
      actors: initialStress.actors,
      aliveActors: initialStress.aliveActors,
      loot: initialStress.loot,
      lootCapacity: initialStress.lootCapacity,
      lootTarget: initialStress.lootTarget,
      bossKind: initialStress.bossKind,
      bossActive: initialStress.bossActive,
      bossArmor: initialStress.bossArmor,
      bossLength: initialStress.bossLength,
      playerLength: initialStress.playerLength,
      playerX: initialStress.playerX,
      playerY: initialStress.playerY,
      playerAlive: initialStress.playerAlive,
      playerShield: initialStress.playerShield,
      magnetActive: initialStress.magnetActive,
      frenzyActive: initialStress.frenzyActive,
      boostActive: initialStress.boostActive,
    };
    const entitySamples = [initialEntitySample, ...pageSamples.filter((sample) => sample.tMs > 0)];

    // ---- Auto-FPS ----
    const transitions = Array.isArray(final.transitions) ? final.transitions : [];
    const finalRenderScale =
      final.finalStress && typeof final.finalStress.renderScale === 'number'
        ? final.finalStress.renderScale
        : final.finalState
          ? final.finalState.renderScale
          : finalRenderScaleFromSamples(pageSamples);
    const firstChange = transitions.length > 0 ? transitions[0].tMs : null;
    const expectedByFrameTime = frames !== null && frames.avgMs > 19;
    const triggered = transitions.some((transition) => transition.to < transition.from) || finalRenderScale < 1;
    const timeline = [
      {
        tMs: 0,
        renderScale: 1,
        averageFrameMs: 0,
        sampleElapsedMs: 0,
      },
      ...transitions.map((transition) => ({
        tMs: transition.tMs,
        renderScale: transition.to,
        averageFrameMs: transition.averageFrameMs,
        sampleElapsedMs: transition.sampleElapsedMs,
      })),
      ...pageSamples
        .filter((sample) => sample.tMs > 0)
        .map((sample) => ({
          tMs: sample.tMs,
          renderScale: sample.renderScale,
          averageFrameMs: sample.averageFrameMs,
          sampleElapsedMs: sample.sampleElapsedMs,
        })),
    ].filter((row, index, array) => index === 0 || row.renderScale !== array[index - 1].renderScale || index === array.length - 1);
    const scalesSeen = new Set(timeline.map((row) => row.renderScale));
    const reached085 = [...scalesSeen].some((scale) => scale <= 0.85);
    const reached072 = [...scalesSeen].some((scale) => scale <= 0.72);
    let autoFpsConclusion;
    if (triggered) {
      autoFpsConclusion =
        `Auto-FPS сработал: renderScale ${inlineTrajectory(1, transitions, finalRenderScale)}; ` +
        `итоговый renderScale ${finalRenderScale}. ` +
        'В headless/soft-render при CPU 4x средний кадр превышает порог 19 мс, governor снижает ступень.';
    } else if (expectedByFrameTime) {
      autoFpsConclusion =
        `Auto-FPS НЕ сработал, хотя средний кадр rAF (${frames ? frames.avgMs : 'n/a'} мс) выше 19 мс — ` +
        'это расхождение зафиксировано как провал проверки (возможна среда/троттлинг).';
    } else {
      autoFpsConclusion =
        `Auto-FPS не снижал ступень: средний кадр rAF (${frames ? frames.avgMs : 'n/a'} мс) не превысил 19 мс, ` +
        'то есть в этой headless-среде снижение не требовалось.';
    }
    data.autoFps = {
      initialRenderScale: 1,
      finalRenderScale,
      triggered,
      firstChangeMs: firstChange,
      reached085,
      reached072,
      expectedByFrameTime,
      appFrameStats: final.finalState ? final.finalState.frameStats : null,
      finalAutoFps: final.finalState ? final.finalState.autoFps : null,
      timeline,
      transitions,
      conclusion: autoFpsConclusion,
    };
    data.frames = frames;

    addCheck(
      checks,
      'rAF-кадры собраны за окно замера',
      frames !== null && frames.frames > 0 && Number.isFinite(frames.avgMs),
      frames,
      'frames > 0 и конечные значения',
    );
    addCheck(
      checks,
      'Auto-FPS снижает renderScale при устойчивом среднем кадре > 19 мс',
      triggered || !expectedByFrameTime,
      {
        initialRenderScale: 1,
        finalRenderScale,
        transitions,
        avgFrameMs: frames ? frames.avgMs : null,
        expectedByFrameTime,
      },
      'renderScale < 1 при avgFrameMs > 19 (иначе снижение не требовалось)',
    );

    // ---- Память ----
    const endSample =
      final.finalSample && typeof final.finalSample.tMs === 'number'
        ? final.finalSample
        : pageSamples[pageSamples.length - 1] ?? null;
    const start20Target = endSample ? endSample.tMs - 20000 : 0;
    let start20Sample = pageSamples[0] ?? null;
    let bestStart20Distance = Number.POSITIVE_INFINITY;
    for (const sample of pageSamples) {
      if (!endSample || sample.tMs >= endSample.tMs) continue;
      const distance = Math.abs(sample.tMs - start20Target);
      if (distance < bestStart20Distance) {
        bestStart20Distance = distance;
        start20Sample = sample;
      }
    }
    if (!start20Sample || (endSample && start20Sample.tMs >= endSample.tMs)) {
      start20Sample = pageSamples[pageSamples.length - 2] ?? pageSamples[0] ?? null;
    }
    let final20s = null;
    let heapLimitOk = false;
    if (
      start20Sample &&
      endSample &&
      typeof start20Sample.jsHeapUsed === 'number' &&
      typeof endSample.jsHeapUsed === 'number'
    ) {
      const growthBytes = endSample.jsHeapUsed - start20Sample.jsHeapUsed;
      const growthPct = start20Sample.jsHeapUsed > 0 ? (growthBytes / start20Sample.jsHeapUsed) * 100 : 0;
      heapLimitOk = growthPct <= 10 || growthBytes < 5 * 1024 * 1024;
      final20s = {
        fromMs: start20Sample.tMs,
        toMs: endSample.tMs,
        jsHeapUsedFrom: start20Sample.jsHeapUsed,
        jsHeapUsedTo: endSample.jsHeapUsed,
        growthBytes,
        growthMb: toMb(growthBytes),
        growthPct: round(growthPct, 2),
        limit: '<= 10% или < 5 МБ',
        limitOk: heapLimitOk,
        domElementsFrom: start20Sample.domElements ?? null,
        domElementsTo: endSample.domElements ?? null,
      };
    }
    const endDom = endSample ? endSample.domElements : null;
    const startDom = start20Sample ? start20Sample.domElements : null;
    const domStable =
      typeof startDom === 'number' && typeof endDom === 'number' && endDom <= startDom * 1.1 + 50;
    const nodesFrom = baselineMemory.nodes;
    const nodesTo = finalCdpMemory ? finalCdpMemory.nodes : null;
    const docsFrom = baselineMemory.documents;
    const docsTo = finalCdpMemory ? finalCdpMemory.documents : null;
    const cdpObjectsStable =
      nodesTo !== null &&
      docsTo !== null &&
      nodesTo <= nodesFrom * 1.1 + 50 &&
      docsTo <= docsFrom + 2;
    const cdpFinalAvailable = finalCdpMemory !== null;
    const memoryConclusion =
      (final20s
        ? `Page-side heap после gc() за финальные 20 с (${final20s.fromMs}→${final20s.toMs} мс): ` +
          `${final20s.growthMb} МБ (${final20s.growthPct}%); DOM-элементы ${startDom}→${endDom}. `
        : 'Page-side сэмплы памяти после gc() отсутствуют. ') +
      (cdpFinalAvailable
        ? `CDP (после остановки цикла): heap ${toMb(baselineMemory.usedSize)}→${toMb(finalCdpMemory.usedSize)} МБ, ` +
          `Nodes ${nodesFrom}→${nodesTo}, Documents ${docsFrom}→${docsTo}. `
        : 'Финальные CDP-метрики не получены. ') +
      (heapLimitOk && domStable && cdpObjectsStable
        ? 'Критерий стабильности выполнен.'
        : 'Критерий стабильности НЕ выполнен.');
    data.memory = {
      baseline: baselineMemory,
      pageSamples,
      finalSample: endSample,
      finalCdp: finalCdpMemory,
      finalCdpTMs: endSample ? endSample.tMs : null,
      finalCdpError,
      final20s,
      conclusion: memoryConclusion,
      methods: {
        baselineAndFinalCdp:
          'HeapProfiler.collectGarbage + Runtime.getHeapUsage + Performance.getMetrics (JSHeapUsedSize, Nodes, Documents)',
        measurementSamples: 'gc() в странице (--js-flags=--expose-gc) + performance.memory + DOM-элементы',
      },
    };
    addCheck(
      checks,
      'рост heap после GC за финальные 20 с не более 10% (или < 5 МБ)',
      heapLimitOk,
      final20s,
      '<= 10% или < 5 МБ',
    );
    addCheck(
      checks,
      'число объектов стабильно: DOM-элементы страницы и CDP Nodes/Documents',
      domStable && cdpObjectsStable,
      {
        domElements: `${startDom}→${endDom}`,
        cdpNodes: `${nodesFrom}→${nodesTo}`,
        cdpDocuments: `${docsFrom}→${docsTo}`,
      },
      'DOM-элементы и Nodes без значительного роста, Documents без роста',
    );
    addCheck(
      checks,
      'финальные CDP-метрики памяти получены после замера',
      cdpFinalAvailable,
      finalCdpError,
      'HeapProfiler.collectGarbage + Runtime.getHeapUsage + Performance.getMetrics',
    );
    addCheck(
      checks,
      'gc() доступен в странице для пост-GC сэмплов',
      final.gcAvailable === true,
      final.gcAvailable,
      true,
    );

    // ---- Сущности ----
    const lootValues = entitySamples.map((sample) => sample.loot);
    const actorValues = entitySamples.map((sample) => sample.actors);
    const aliveValues = entitySamples.map((sample) => sample.aliveActors);
    const lootMin = Math.min(...lootValues);
    const lootMax = Math.max(...lootValues);
    const finalStress = final.finalStress ?? initialStress;
    const lootFinal = finalStress.loot;
    const actorsStable = actorValues.every((value) => value === 16);
    const aliveStable = aliveValues.every((value) => value >= 1 && value <= 16);
    const lootSpread = lootMax - lootMin;
    const lootSpreadLimit = Math.max(50, Math.round(initialStress.lootTarget * 0.2));
    const lootStable =
      lootMin >= 500 &&
      lootMax <= finalStress.lootCapacity &&
      lootFinal >= 500 &&
      lootSpread <= lootSpreadLimit;
    const bossActiveSamples = entitySamples.filter((sample) => sample.bossActive).length;
    const entitiesConclusion =
      `Акторы: ${actorsStable ? '16 на всех сэмплах' : `нестабильны (${formatValue(actorValues)})`}; ` +
      `живые: ${Math.min(...aliveValues)}–${Math.max(...aliveValues)}; ` +
      `лут: ${lootMin}–${lootMax} (финал ${lootFinal}) при цели ${initialStress.lootTarget} и ёмкости ${finalStress.lootCapacity}; ` +
      `босс активен в ${bossActiveSamples} из ${entitySamples.length} сэмплов, на финале: ${finalStress.bossKind}${finalStress.bossActive ? ' (активен)' : ' (не активен)'}. ` +
      (actorsStable && aliveStable && lootStable ? 'Пулы стабильны, утечки сущностей не обнаружено.' : 'Стабильность пулов НЕ подтверждена.');
    data.entities = {
      samples: entitySamples,
      summary: {
        actors: { values: actorValues, stable: actorsStable },
        aliveActors: { min: Math.min(...aliveValues), max: Math.max(...aliveValues), values: aliveValues },
        loot: { min: lootMin, max: lootMax, final: lootFinal, target: initialStress.lootTarget, capacity: finalStress.lootCapacity },
        boss: {
          initialKind: initialStress.bossKind,
          finalKind: finalStress.bossKind,
          finalActive: finalStress.bossActive,
          finalArmor: finalStress.bossArmor,
          activeSamples: bossActiveSamples,
          totalSamples: entitySamples.length,
        },
        effects: {
          magnetActive: finalStress.magnetActive,
          playerShield: finalStress.playerShield,
          frenzyActive: finalStress.frenzyActive,
          boostActive: finalStress.boostActive,
        },
      },
      conclusion: entitiesConclusion,
    };
    const playerMovement = {
      start: final.player ? final.player.start : null,
      end: final.player ? final.player.end : null,
      pathLengthPx: final.player ? round(final.player.pathLengthPx, 1) : 0,
      maxRadiusPx: final.player ? round(final.player.maxRadiusPx, 1) : 0,
      worldTimeStart: setup.initialWorldTime,
      worldTimeEnd: final.finalState ? round(final.finalState.worldTime, 3) : null,
    };
    data.playerMovement = playerMovement;
    addCheck(
      checks,
      'число акторов стабильно: 16 (15 ботов + игрок), живые в 1..16',
      actorsStable && aliveStable,
      { actors: actorValues, aliveMin: Math.min(...aliveValues), aliveMax: Math.max(...aliveValues) },
      { actors: '16 на всех сэмплах', alive: '1..16' },
    );
    addCheck(
      checks,
      'пул лута стабилен: 500..900, финал ≥ 500, разброс ≤ 20% цели',
      lootStable,
      { min: lootMin, max: lootMax, final: lootFinal, spread: lootSpread, spreadLimit: lootSpreadLimit },
      { min: '>= 500', max: '<= 900', final: '>= 500', spread: `<= ${lootSpreadLimit}` },
    );
    addCheck(
      checks,
      'игрок движется по кругу (автопилот stress-режима)',
      playerMovement.pathLengthPx > 100,
      {
        pathLengthPx: playerMovement.pathLengthPx,
        start: playerMovement.start,
        end: playerMovement.end,
        maxRadiusPx: playerMovement.maxRadiusPx,
      },
      'пройденный путь > 100 px',
    );
    addCheck(
      checks,
      'босс neon-titan активен на старте',
      initialStress.bossKind === 'neon-titan' && initialStress.bossActive === true,
      { kind: initialStress.bossKind, active: initialStress.bossActive },
      { kind: 'neon-titan', active: true },
    );

    // ---- Финальная проверка состояния и скриншот ----
    const afterStopState = finalStateAfter;
    addCheck(
      checks,
      'игровой rAF-цикл остановлен после замера (для финальных CDP-команд)',
      final.stopped === true,
      { stopped: final.stopped, phase: afterStopState ? afterStopState.phase : null },
      { stopped: true },
    );

    log('снимаю скриншот stress.png…');
    let shot = null;
    try {
      shot = await session.screenshot('stress.png');
    } catch (error) {
      notes.push(`Скриншот не снят: ${String((error && error.message) || error)}`);
    }
    if (shot) {
      const pillow = pillowColors(shot.absoluteFile);
      data.screenshot = { ...shot, pillow };
      if (pillow.available) {
        notes.push(`Pillow: ${pillow.width}×${pillow.height}, уникальных цветов ${pillow.colors}.`);
      } else {
        notes.push(`Pillow недоступен: ${pillow.error}`);
      }
      addCheck(
        checks,
        'скриншот stress.png снят, PNG не пустой',
        shot.width > 0 && shot.height > 0 && shot.bytes > 0,
        shot,
        'PNG width/height/bytes > 0',
      );
      addCheck(
        checks,
        'скриншот содержит > 20 цветов (Pillow)',
        pillow.available ? pillow.colors > 20 : true,
        pillow,
        { pillowAvailable: true, colors: '> 20' },
      );
      if (!pillow.available) {
        checks[checks.length - 1].skipped = true;
      }
    } else {
      addCheck(checks, 'скриншот stress.png снят, PNG не пустой', false, null, 'PNG width/height/bytes > 0');
    }

    // ---- Ошибки ----
    const pageErrors = await session.pageErrors();
    data.cdpErrors = session.errors.slice();
    data.pageErrors = pageErrors;
    addCheck(
      checks,
      'нет ошибок страницы и консоли',
      data.cdpErrors.length === 0 && pageErrors.length === 0,
      { cdp: data.cdpErrors.length, page: pageErrors.length },
      { cdp: 0, page: 0 },
    );

    data.environment.measureDurationMs = final.endElapsedMs ? Math.round(final.endElapsedMs) : null;
    data.environment.chrome = chromeVersion;
    data.environment.previewPort = previewPort;
    data.environment.debugPort = debugPort;
    data.setup = setup;

    notes.push(
      `Средний кадр rAF ${frames ? frames.avgMs : 'n/a'} мс, p95 ${frames ? frames.p95Ms : 'n/a'} мс, ` +
        `p99 ${frames ? frames.p99Ms : 'n/a'} мс, max ${frames ? frames.maxMs : 'n/a'} мс; ` +
        `кадров ${frames ? frames.frames : 'n/a'} за ${frames ? frames.durationMs : 'n/a'} мс.`,
    );
    notes.push(
      `renderScale-траектория: ${inlineTrajectory(1, transitions, finalRenderScale)}; ` +
        `первое снижение: ${firstChange === null ? 'нет' : `${firstChange} мс`}.`,
    );
    notes.push(
      `Память (page-side, после gc): тренд финальных 20 с ` +
        `${final20s ? `${final20s.growthMb} МБ (${final20s.growthPct}%)` : 'n/a'}; ` +
        `CDP heap до/после: ${toMb(baselineMemory.usedSize)} / ` +
        `${finalCdpMemory ? toMb(finalCdpMemory.usedSize) : 'n/a'} МБ.`,
    );
    notes.push(
      `Лут: ${lootMin}–${lootMax} (финал ${lootFinal}, разброс ${lootSpread}); акторы: ${actorsStable ? '16 стабильно' : 'нестабильны'}; ` +
        `босс: ${finalStress.bossKind}${finalStress.bossActive ? ' активен' : ' не активен'}.`,
    );
    if (!data.autoFps.appFrameStats) {
      notes.push(
        'Штатный __snakeArenaStats не сформирован: за окно замера набрано меньше 180 измеренных кадров ' +
          '(низкий FPS под CPU 4x); траектория renderScale снята напрямую из governor через debug API.',
      );
    }
    if (final.finalState && typeof final.finalState.worldTime === 'number') {
      notes.push(
        `Игровое время: ${round(setup.initialWorldTime, 2)} → ${round(final.finalState.worldTime, 2)} с ` +
          `за ${round(final.endElapsedMs, 0)} мс реального замера (frame-шаги ограничены MAX_STEPS_PER_FRAME=5).`,
      );
    }
    if (telemetry.errors > 0) {
      notes.push(`Ошибок парсинга телеметрии: ${telemetry.errors}.`);
    }
  } catch (error) {
    fatalError = error && error.stack ? error.stack : String(error);
    log(`фатальная ошибка: ${fatalError}`);
  } finally {
    if (session) {
      data.pageErrors = await session.pageErrors().catch(() => []);
      data.cdpErrors = session.errors.slice();
    }
    if (client) client.close();
    await stopPid(chromeChild && chromeChild.pid);
    await stopPid(previewChild && previewChild.pid);
    if (telemetryServer) {
      await new Promise((resolve) => telemetryServer.close(() => resolve()));
    }
    if (profileDir) {
      try {
        rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        notes.push(`Не удалось удалить временный профиль ${profileDir}`);
      }
    }
  }

  const finishedAt = new Date();
  data.startedAt = startedAt.toISOString();
  data.finishedAt = finishedAt.toISOString();
  data.durationMs = Date.now() - startedPerf;
  data.checks = checks;
  data.fatalError = fatalError;
  data.notes = notes;
  data.summary.checksTotal = checks.length;
  data.summary.checksPassed = checks.filter((check) => check.ok === true && !check.skipped).length;
  data.summary.checksFailed = checks.filter((check) => check.ok === false && !check.skipped).length;
  data.summary.checksSkipped = checks.filter((check) => check.skipped === true).length;
  data.passed = !fatalError && data.summary.checksFailed === 0 && data.summary.checksTotal > 0;

  try {
    writeFileSync(join(REPORTS_DIR, 'stress.json'), `${JSON.stringify(data, null, 2)}\n`);
    writeFileSync(join(REPORTS_DIR, 'STRESS-REPORT.md'), buildReport(data));
  } catch (error) {
    console.error('[stress] не удалось записать отчёт:', error);
    process.exitCode = 1;
  }

  if (data.passed) {
    console.log(
      `[stress] УСПЕХ: проверок ${data.summary.checksPassed}/${data.summary.checksTotal}, ` +
        `avg ${data.frames ? data.frames.avgMs : 'n/a'} мс, p95 ${data.frames ? data.frames.p95Ms : 'n/a'} мс, ` +
        `renderScale ${data.autoFps ? data.autoFps.initialRenderScale : '?'}→${data.autoFps ? data.autoFps.finalRenderScale : '?'}, ` +
        `за ${(data.durationMs / 1000).toFixed(1)} с`,
    );
    console.log(
      `[stress] отчёты: ${relative(ROOT, join(REPORTS_DIR, 'stress.json'))}, ` +
        `${relative(ROOT, join(REPORTS_DIR, 'STRESS-REPORT.md'))}`,
    );
  } else {
    console.error(
      `[stress] ПРОВАЛ: проверок пройдено ${data.summary.checksPassed}/${data.summary.checksTotal}, ` +
        `провалено ${data.summary.checksFailed}` +
        (fatalError ? `, фатальная ошибка` : ''),
    );
    if (fatalError) console.error(fatalError);
    process.exitCode = 1;
  }
}

function inlineTrajectory(initialScale, transitions, finalScale) {
  if (!transitions || transitions.length === 0) return String(finalScale);
  return (
    `${initialScale} → ${transitions.map((transition) => transition.to).join(' → ')}` +
    (finalScale !== transitions[transitions.length - 1].to ? ` (итог ${finalScale})` : '')
  );
}

function finalRenderScaleFromSamples(samples) {
  for (let i = samples.length - 1; i >= 0; i--) {
    if (typeof samples[i].renderScale === 'number') return samples[i].renderScale;
  }
  return 1;
}

main().catch((error) => {
  console.error('[stress] необработанная ошибка:', error);
  process.exit(1);
});
