import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      usePolling: true,
      interval: 500
    },
    proxy: {
      '/api': 'http://localhost:3001'
    }
  }
});
