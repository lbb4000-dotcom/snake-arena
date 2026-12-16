import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const RENDER = join(SRC, 'render');
const GAME = join(SRC, 'game');
const SEASONS = join(SRC, 'seasons');

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

describe('Изоляция рендер-слоя', () => {
  it('renderer.ts не содержит запрещённых операций кадра', () => {
    const text = read(join(RENDER, 'renderer.ts'))
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    for (const forbidden of ['shadowBlur', 'createRadialGradient', '.map(', '.filter(', '.slice(']) {
      expect(text, `renderer.ts содержит ${forbidden}`).not.toContain(forbidden);
    }
    const arcs = text.match(/\.arc\(/g) ?? [];
    expect(arcs.length).toBeLessThanOrEqual(2);
  });

  it('чистые модули качества/камеры/LOD импортируются в node без DOM', async () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe('undefined');
    const quality = await import('../../src/render/quality');
    const camera = await import('../../src/render/camera');
    const lod = await import('../../src/render/lod');
    const radar = await import('../../src/render/radar');
    const hud = await import('../../src/render/hud-format');
    const banner = await import('../../src/render/banner-layout');
    const descriptors = await import('../../src/render/visual-descriptors');
    const ambient = await import('../../src/seasons/ambient');
    const seasonalScene = await import('../../src/render/seasonal-scene');
    expect(typeof quality.AutoFpsGovernor).toBe('function');
    expect(typeof camera.Camera).toBe('function');
    expect(typeof lod.bodySegmentStep).toBe('function');
    expect(typeof radar.LootHeapScanner).toBe('function');
    expect(typeof hud.formatTimer).toBe('function');
    expect(typeof banner.layoutBanner).toBe('function');
    expect(typeof descriptors.bossVisual).toBe('function');
    expect(typeof ambient.seasonalParticleCount).toBe('function');
    expect(typeof seasonalScene.SeasonalScene).toBe('function');
    for (const file of [
      'quality.ts',
      'camera.ts',
      'lod.ts',
      'radar.ts',
      'hud-format.ts',
      'banner-layout.ts',
      'visual-descriptors.ts',
      'seasonal-scene.ts',
    ]) {
      const text = read(join(RENDER, file));
      for (const forbidden of ['window.', 'document.', 'requestAnimationFrame(', 'performance.now(']) {
        expect(text, `${file} содержит ${forbidden}`).not.toContain(forbidden);
      }
    }
    const ambientText = read(join(SEASONS, 'ambient.ts'));
    for (const forbidden of ['window.', 'document.', 'requestAnimationFrame(']) {
      expect(ambientText, `ambient.ts содержит ${forbidden}`).not.toContain(forbidden);
    }
  });

  it('скины и сезоны не обращаются к DOM', () => {
    for (const file of readdirSync(GAME).filter((name) => name.endsWith('.ts'))) {
      const text = read(join(GAME, file));
      for (const forbidden of ['window.', 'document.', 'requestAnimationFrame(']) {
        expect(text, `${file} содержит ${forbidden}`).not.toContain(forbidden);
      }
    }
    const season = read(join(SEASONS, 'config.ts'));
    for (const forbidden of ['window.', 'document.', 'requestAnimationFrame(']) {
      expect(season, `config.ts содержит ${forbidden}`).not.toContain(forbidden);
    }
  });

  it('атлас и фон строятся один раз: градиенты только в модулях построения', () => {
    const atlas = read(join(RENDER, 'atlas.ts'));
    expect(atlas).toContain('createRadialGradient');
    expect(atlas).toContain('shadowBlur');
    const background = read(join(RENDER, 'background.ts'));
    expect(background).toContain('createPattern');
    const renderer = read(join(RENDER, 'renderer.ts'));
    expect(renderer).toContain('drawImage');
  });
});
