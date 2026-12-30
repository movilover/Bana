// Same browser-like tests, but '@/src' points at the Admin Console sources (admin/src).
import { defineConfig } from 'vitest/config';
import path from 'node:path';
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: {
    // Admin has its own node_modules; force ONE copy of React/lucide/firebase (the root one) so hooks work in tests.
    dedupe: ['react', 'react-dom'],
    alias: [
      { find: /^@\/src/, replacement: path.resolve(__dirname, 'admin/src') },
      { find: /^react$/, replacement: path.resolve(__dirname, 'node_modules/react') },
      { find: /^react\/jsx-runtime$/, replacement: path.resolve(__dirname, 'node_modules/react/jsx-runtime') },
      { find: /^react\/jsx-dev-runtime$/, replacement: path.resolve(__dirname, 'node_modules/react/jsx-dev-runtime') },
      { find: /^react-dom$/, replacement: path.resolve(__dirname, 'node_modules/react-dom') },
      { find: /^react-dom\/(.*)$/, replacement: path.resolve(__dirname, 'node_modules/react-dom') + '/$1' },
      { find: /^lucide-react$/, replacement: path.resolve(__dirname, 'node_modules/lucide-react') },
      { find: /^firebase\/(.*)$/, replacement: path.resolve(__dirname, 'node_modules/firebase') + '/$1' },
    ],
  },
  test: {
    testTimeout: 60000,
    hookTimeout: 60000, environment: 'jsdom', include: ['tests/ui-dom-admin/**/*.test.tsx'] },
});
