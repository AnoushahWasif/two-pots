import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vitest/config';

// GitHub Pages can't send security headers, so the policy goes in the page. Only the built page
// has it: the dev server needs inline scripts. Google redirects script answers to googleusercontent.com.
const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self'",
  "font-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "connect-src 'self' https://script.google.com https://script.googleusercontent.com",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const contentPolicy = (): Plugin => ({
  name: 'content-policy',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' },
  ],
});

export default defineConfig({
  base: '/two-pots/',
  plugins: [react(), contentPolicy()],
  test: {
    environment: 'jsdom',
    setupFiles: ['test/setup.ts'],
    // Dates are the phone's local day. In UTC a 2 am Pakistan bug would pass unnoticed.
    env: { TZ: 'Asia/Karachi' },
    unstubGlobals: true,
    restoreMocks: true,
  },
});
