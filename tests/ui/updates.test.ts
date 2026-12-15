import { describe, expect, it } from 'vitest';
import {
  UPDATES_PLACEHOLDER_STATUS,
  updateStatusText,
} from '../../src/ui/updates';

describe('Слот OTA: статус-заглушка без сети (этап 5Б)', () => {
  it('без результата хука возвращает заглушку «Обновлений нет · проверка появится позже»', () => {
    expect(UPDATES_PLACEHOLDER_STATUS).toBe('Обновлений нет · проверка появится позже');
    expect(updateStatusText(null)).toBe(UPDATES_PLACEHOLDER_STATUS);
    expect(updateStatusText(undefined)).toBe(UPDATES_PLACEHOLDER_STATUS);
    expect(updateStatusText({ status: 'none', message: '   ' })).toBe(
      UPDATES_PLACEHOLDER_STATUS,
    );
  });

  it('готовая строка статуса из хука этапа 6 сохраняется', () => {
    expect(updateStatusText({ status: 'available', message: 'Доступна версия 0.6.0' })).toBe(
      'Доступна версия 0.6.0',
    );
    expect(updateStatusText({ status: 'none', message: 'Обновлений нет' })).toBe(
      'Обновлений нет',
    );
  });
});
