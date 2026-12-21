import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: '/',
  build: {
    target: ['es2020', 'chrome87', 'edge88', 'firefox78', 'safari14'],
    // Keep flag SVGs as separate, on-demand assets instead of inlining hundreds into CSS.
    assetsInlineLimit: 0
  },
  server: {
    port: 4178
  }
});
