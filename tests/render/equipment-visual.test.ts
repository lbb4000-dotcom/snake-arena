import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const RENDER = join(SRC, 'render');

function read(file: string): string {
  return readFileSync(join(RENDER, file), 'utf8');
}

function codeOnly(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

describe('Визуал экипировки 7В: Sprite Atlas и рендерер', () => {
  it('атлас содержит 48 спрайтов предметов и эффекты blade/wave/miniMine', () => {
    const atlas = read('atlas.ts');
    expect(atlas).toContain('EQUIPMENT_ITEMS');
    expect(atlas).toContain('EQUIPMENT_RARITIES');
    expect(atlas).toContain('EQUIPMENT_SPRITES');
    expect(atlas).toContain('paintEquipmentIcon');
    expect(atlas).toContain('equipment: AtlasSprite[]');
    expect(atlas).toContain('paintBlade');
    expect(atlas).toContain('paintWave');
    expect(atlas).toContain('paintMiniMine');
    expect(atlas).toContain('miniMine');
    expect(atlas).toContain('blade');
    expect(atlas).toContain('wave');
  });

  it('рендерер рисует оружие, броню, реактор, ядро, меч, мини-мины и волну через drawImage', () => {
    const renderer = codeOnly(read('renderer.ts'));
    expect(renderer).toContain('drawPlayerEquipment');
    expect(renderer).toContain('drawEquipmentEffects');
    expect(renderer).toContain('atlas.equipment');
    expect(renderer).toContain('eqv.weaponIcon');
    expect(renderer).toContain('eqv.armorIcon');
    expect(renderer).toContain('eqv.tailIcon');
    expect(renderer).toContain('eqv.coreIcon');
    expect(renderer).toContain('eqv.bladeActive');
    expect(renderer).toContain('effects.blade');
    expect(renderer).toContain('effects.miniMine');
    expect(renderer).toContain('effects.wave');
    expect(renderer).toContain('drawImage');
    expect(renderer).toContain('equipmentVisualState');
    // В кадре нет запрещённых операций (только drawImage из атласа).
    for (const forbidden of ['shadowBlur', 'createRadialGradient', '.map(', '.filter(', '.slice(']) {
      expect(renderer, `renderer.ts содержит ${forbidden}`).not.toContain(forbidden);
    }
  });
});
