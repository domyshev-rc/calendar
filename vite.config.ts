import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// The local API and SQLite database stay on this Mac.
// @ts-expect-error The server plugin is a native Node ES module.
import { calendarApi } from './server/plugin.mjs';

export default defineConfig({
  plugins: [react(), calendarApi()],
  server: { host: '127.0.0.1', port: 4001, strictPort: true, allowedHosts: ['calendar.test'] },
  preview: { host: '127.0.0.1', port: 4002, strictPort: true },
});
