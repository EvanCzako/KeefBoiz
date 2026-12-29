import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the build also works from a subfolder (e.g. itch.io).
  base: './',
  // Phaser alone is over the default 500 kB warning threshold.
  build: { chunkSizeWarningLimit: 2000 },
});
