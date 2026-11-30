import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts'],
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  sourcemap: true,
  clean: true,
  // keep node_modules external; bundle only our own source (resolves @/ aliases)
  skipNodeModulesBundle: true,
});
