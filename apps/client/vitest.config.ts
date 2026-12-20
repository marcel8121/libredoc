import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import * as path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: '@docmost/editor-ext',
        replacement: path.resolve(
          __dirname,
          '../../packages/editor-ext/src/index.ts',
        ),
      },
      {
        find: /^@\/ee\//,
        replacement: path.resolve(__dirname, './src/libredoc') + '/',
      },
      { find: '@', replacement: path.resolve(__dirname, './src') },
    ],
  },
  test: {
    environment: 'jsdom',
    // node's own localStorage hides jsdom's
    execArgv: ['--no-webstorage'],
    globals: true,
    setupFiles: [],
    exclude: [
      '**/node_modules/**',
      // Docmost-ee-Code wird nicht gebaut und nicht getestet (proprietaer, siehe architecture.md).
      '**/src/ee/**',
      '**/template-placeholder.test.ts',
      '**/trashed-base.test.tsx',
      '**/base-embed-node-view.test.ts',
      '**/slash-menu/command-list.test.tsx',
    ],
  },
});
