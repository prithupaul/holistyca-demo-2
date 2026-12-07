import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Keep built asset URLs portable across domain roots and hosted subfolders.
  base: './',
  server: {
    proxy: {
      '/backend': {
        target: 'https://k42eygupge.execute-api.us-east-1.amazonaws.com',
        changeOrigin: true,
        rewrite: path => path.replace(/^\/backend/, '/beta'),
      },
    },
  },
});
