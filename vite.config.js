import { defineConfig } from 'vite';
// Served from https://<user>.github.io/rig-dojo/ on GitHub Pages, so assets use relative paths.
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 1500 } });
