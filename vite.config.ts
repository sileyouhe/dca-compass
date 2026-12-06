import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  fetchFundQuotes,
  fetchExchangeQuotes,
  fetchFundHistoryMetrics,
  fetchExchangeHistoryMetrics,
} from './electron/quotes';

function readQuery(req: IncomingMessage): URLSearchParams {
  const url = new URL(req.url ?? '', 'http://localhost');
  return url.searchParams;
}

function sendJson(res: ServerResponse, data: unknown, status = 200): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function quotesDevApi(): Plugin {
  return {
    name: 'dca-compass-quotes-api',
    configureServer(server) {
      server.middlewares.use('/api/quotes/funds', async (req, res) => {
        try {
          const codes = (readQuery(req).get('codes') ?? '')
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean);
          sendJson(res, await fetchFundQuotes(codes));
        } catch (err) {
          sendJson(res, { error: String(err) }, 500);
        }
      });
      server.middlewares.use('/api/quotes/exchange', async (req, res) => {
        try {
          const codes = (readQuery(req).get('codes') ?? '')
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean);
          sendJson(res, await fetchExchangeQuotes(codes));
        } catch (err) {
          sendJson(res, { error: String(err) }, 500);
        }
      });
      server.middlewares.use('/api/quotes/history/funds', async (req, res) => {
        try {
          const codes = (readQuery(req).get('codes') ?? '')
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean);
          sendJson(res, await fetchFundHistoryMetrics(codes));
        } catch (err) {
          sendJson(res, { error: String(err) }, 500);
        }
      });
      server.middlewares.use('/api/quotes/history/exchange', async (req, res) => {
        try {
          const codes = (readQuery(req).get('codes') ?? '')
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean);
          sendJson(res, await fetchExchangeHistoryMetrics(codes));
        } catch (err) {
          sendJson(res, { error: String(err) }, 500);
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), quotesDevApi()],
  base: './',
  server: {
    port: 5173,
    host: '127.0.0.1',
    strictPort: true,
  },
  build: {
    outDir: 'dist',
  },
});
