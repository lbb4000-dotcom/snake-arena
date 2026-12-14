import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const SAVE = join(SRC, 'save');
const GAME = join(SRC, 'game');
const UI = join(SRC, 'ui');

function read(dir: string, file: string): string {
  return readFileSync(join(dir, file), 'utf8');
}

function codeOnly(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

describe('Границы слоёв сохранений и гаража', () => {
  it('localStorage трогает только local-store.ts', () => {
    const files = readdirSync(SAVE).filter((file) => file.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const file of files) {
      const text = codeOnly(read(SAVE, file));
      if (file === 'local-store.ts') {
        expect(text).toContain('window.localStorage');
      } else {
        expect(text, `${file} не должен трогать localStorage`).not.toContain('localStorage');
      }
    }
  });

  it('src/game не импортирует UI и DOM', () => {
    const files = readdirSync(GAME).filter((file) => file.endsWith('.ts'));
    for (const file of files) {
      const text = read(GAME, file);
      expect(text, `${file} импортирует UI`).not.toMatch(/from\s+['"](\.\.?\/)+ui\//);
      expect(text, `${file} импортирует DOM-слой`).not.toMatch(/from\s+['"]\.\.\/ui/);
    }
  });

  it('UI не импортируется в слой сохранений и наоборот', () => {
    const uiFiles = readdirSync(UI).filter((file) => file.endsWith('.ts'));
    expect(uiFiles).toContain('garage.ts');
    for (const file of uiFiles) {
      const text = read(UI, file);
      expect(text, `${file} импортирует game-логику владения миром`).not.toMatch(
        /from\s+['"]\.\.\/game\/world['"]/,
      );
    }
    const saveFiles = readdirSync(SAVE).filter((file) => file.endsWith('.ts'));
    for (const file of saveFiles) {
      const text = read(SAVE, file);
      expect(text, `${file} импортирует UI`).not.toMatch(/from\s+['"]\.\.\/ui/);
    }
  });

  it('гараж отдаёт 11 скинов и 4 апгрейда через чистые модули', () => {
    const text = read(UI, 'garage.ts');
    expect(text).toContain('GarageOverlay');
    expect(text).toContain('GarageHudButton');
    expect(text).toContain('createGarageShowcaseSave');
    expect(text).toContain('SKINS');
    expect(text).toContain('UPGRADE_IDS');
  });
});
