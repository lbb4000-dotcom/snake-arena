import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const RES = join(ROOT, 'android/app/src/main/res');

const DENSITIES = [
  ['mdpi', 48, 108],
  ['hdpi', 72, 162],
  ['xhdpi', 96, 216],
  ['xxhdpi', 144, 324],
  ['xxxhdpi', 192, 432],
] as const;

function parsePng(buffer: Buffer): { width: number; height: number } {
  expect(buffer.toString('ascii', 1, 4)).toBe('PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

describe('Android-иконки (этап 6А)', () => {
  for (const [density, legacy, adaptive] of DENSITIES) {
    it(`${density}: ic_launcher/round ${legacy}px и foreground ${adaptive}px`, () => {
      const folder = join(RES, `mipmap-${density}`);
      const expected = [
        ['ic_launcher.png', legacy],
        ['ic_launcher_round.png', legacy],
        ['ic_launcher_foreground.png', adaptive],
      ] as const;
      for (const [name, size] of expected) {
        const path = join(folder, name);
        expect(existsSync(path), `отсутствует ${name} в ${density}`).toBe(true);
        expect(parsePng(readFileSync(path))).toEqual({
          width: size,
          height: size,
        });
      }
    });
  }

  it('адаптивные XML ссылаются на цвет фона и foreground, фон #050816', () => {
    for (const file of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
      const xml = readFileSync(join(RES, `mipmap-anydpi-v26/${file}`), 'utf8');
      expect(xml).toContain('<adaptive-icon');
      expect(xml).toContain('@color/ic_launcher_background');
      expect(xml).toContain('@mipmap/ic_launcher_foreground');
    }
    const bg = readFileSync(join(RES, 'values/ic_launcher_background.xml'), 'utf8');
    expect(bg).toContain('ic_launcher_background');
    expect(bg).toContain('#050816');
  });
});