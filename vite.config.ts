import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  base: './', // relative links, so the site works from any address, including a GitHub Pages subfolder
  worker: { format: 'es' },
  build: { target: 'es2022' },
  test: { include: ['tests/unit/**/*.test.ts'], setupFiles: ['tests/unit/setup.ts'] },
});
