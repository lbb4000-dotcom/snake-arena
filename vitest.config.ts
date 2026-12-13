import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/core/bench.perf.test.ts', 'tests/game/game.bench.ts'],
    benchmark: {
      include: ['tests/core/bench.perf.test.ts', 'tests/game/game.bench.ts'],
    },
  },
});
