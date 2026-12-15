import { describe, expect, it } from 'vitest';
import { UpdateUiMachine } from '../../src/updater/state';
import type { UpdateManifest } from '../../src/updater/manifest';

const manifest: UpdateManifest = {
  version: '1.1.0',
  currentVersion: '1.0.0',
  minNativeVersion: '1.0.0',
  date: '2026-12-15T12:00:00Z',
  changelog: 'Новые бонусы',
  url: 'https://lbb4000-dotcom.github.io/snake-arena/dist.zip',
  ios: '1.0.0',
  android: '1.0.0',
  assets: ['dist.zip'],
};

describe('Машина состояний UI обновлений', () => {
  it('начинает с idle и переходит в checking', () => {
    const machine = new UpdateUiMachine();
    expect(machine.current).toEqual({ kind: 'idle' });
    expect(machine.isBusy).toBe(false);
    expect(machine.startCheck()).toBe(true);
    expect(machine.current).toEqual({ kind: 'checking' });
    expect(machine.isBusy).toBe(true);
    expect(machine.startCheck()).toBe(false);
    expect(machine.current.kind).toBe('checking');
  });

  it('применяет результаты проверки none/offline/available/blocked/error', () => {
    const machine = new UpdateUiMachine();
    machine.startCheck();
    expect(machine.applyCheckResult({ status: 'none' })).toEqual({ kind: 'none' });
    machine.startCheck();
    expect(machine.applyCheckResult({ status: 'offline' })).toEqual({ kind: 'offline' });
    machine.startCheck();
    expect(machine.applyCheckResult({ status: 'available', manifest })).toEqual({
      kind: 'available',
      manifest,
    });
    machine.startCheck();
    expect(machine.applyCheckResult({ status: 'blocked', manifest })).toEqual({
      kind: 'blocked',
      manifest,
    });
    machine.startCheck();
    expect(machine.applyCheckResult({ status: 'invalid' })).toEqual({
      kind: 'error',
      reason: 'invalid-manifest',
    });
  });

  it('available → downloading(percent) → applying', () => {
    const machine = new UpdateUiMachine();
    machine.simulate(manifest);
    expect(machine.current).toEqual({ kind: 'available', manifest });
    expect(machine.startDownload(manifest)).toBe(true);
    expect(machine.current).toEqual({ kind: 'downloading', manifest, percent: 0 });
    expect(machine.setProgress(42.4)).toBe(true);
    expect(machine.current).toEqual({ kind: 'downloading', manifest, percent: 42 });
    expect(machine.setProgress(42)).toBe(false);
    expect(machine.setProgress(150)).toBe(true);
    expect(machine.current).toEqual({ kind: 'downloading', manifest, percent: 100 });
    expect(machine.setProgress(-5)).toBe(true);
    expect(machine.current).toEqual({ kind: 'downloading', manifest, percent: 0 });
    expect(machine.setProgress(Number.NaN)).toBe(false);
    expect(machine.current).toEqual({ kind: 'downloading', manifest, percent: 0 });
    expect(machine.setProgress(75)).toBe(true);
    expect(machine.setApplying()).toBe(true);
    expect(machine.current).toEqual({ kind: 'applying', manifest, percent: 75 });
    expect(machine.isBusy).toBe(true);
    expect(machine.startCheck()).toBe(false);
  });

  it('ошибки и unsupported завершают загрузку', () => {
    const machine = new UpdateUiMachine();
    machine.simulate(manifest);
    machine.startDownload(manifest);
    machine.setApplying();
    machine.setError('network down');
    expect(machine.current).toEqual({ kind: 'error', reason: 'network down' });
    machine.setError('   ');
    expect(machine.current).toEqual({ kind: 'error', reason: 'unknown' });
    machine.setUnsupported();
    expect(machine.current).toEqual({ kind: 'unsupported' });
    expect(machine.startCheck()).toBe(true);
  });

  it('«Позже» скрывает плашку до следующей проверки', () => {
    const machine = new UpdateUiMachine();
    machine.simulate(manifest);
    expect(machine.dismissAvailable()).toBe(true);
    expect(machine.current).toEqual({ kind: 'idle' });
    expect(machine.dismissed).toBe('1.1.0');
    expect(machine.applyCheckResult({ status: 'available', manifest })).toEqual({ kind: 'idle' });
    expect(machine.startCheck()).toBe(true);
    expect(machine.dismissed).toBeNull();
    expect(machine.applyCheckResult({ status: 'available', manifest })).toEqual({
      kind: 'available',
      manifest,
    });
  });

  it('игнорирует недопустимые переходы без исключений', () => {
    const machine = new UpdateUiMachine();
    expect(machine.setProgress(50)).toBe(false);
    expect(machine.setApplying()).toBe(false);
    expect(machine.dismissAvailable()).toBe(false);
    expect(machine.startDownload(manifest)).toBe(false);
    machine.applyCheckResult({ status: 'none' });
    expect(machine.startDownload(manifest)).toBe(false);
    expect(machine.dismissAvailable()).toBe(false);
    expect(machine.setProgress(10)).toBe(false);
    expect(machine.current).toEqual({ kind: 'none' });
  });

  it('reset возвращает idle и сбрасывает скрытие', () => {
    const machine = new UpdateUiMachine();
    machine.simulate(manifest);
    machine.dismissAvailable();
    expect(machine.dismissed).toBe('1.1.0');
    machine.reset();
    expect(machine.current).toEqual({ kind: 'idle' });
    expect(machine.dismissed).toBeNull();
  });
});
