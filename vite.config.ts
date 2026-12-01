import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    watch: {
      // Tauri's Rust build writes inside src-tauri/target; don't let Vite watch it.
      ignored: ['**/src-tauri/**'],
    },
  },
});
