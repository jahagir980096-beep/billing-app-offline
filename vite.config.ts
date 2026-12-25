import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const rootDir = import.meta.dirname;

const stripConflictingRedirectsPlugin = () => ({
  name: 'strip-conflicting-redirects',
  closeBundle() {
    const staleRedirects = path.resolve(rootDir, 'dist', '_redirects');
    if (fs.existsSync(staleRedirects)) {
      fs.unlinkSync(staleRedirects);
    }
  },
});

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), stripConflictingRedirectsPlugin()],
    build: {
      emptyOutDir: true,
    },
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
        stream: path.resolve(rootDir, 'src/utils/streamShim.ts'),
        'readable-stream': path.resolve(rootDir, 'src/utils/streamShim.ts'),
      },
    },
    server: {
      allowedHosts: [
        '.run.app',
        '.aistudio.google.com',
        '.googleusercontent.com',
        '.workers.dev',
        'localhost',
        '127.0.0.1',
      ],
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
