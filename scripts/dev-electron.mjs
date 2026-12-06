import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { buildElectron } from './build-electron.mjs';

const require = createRequire(import.meta.url);
const VITE_PORT = 5173;

function waitForPort(port, host = '127.0.0.1', timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect(port, host);
      socket.once('connect', () => {
        socket.end();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() > deadline) {
          reject(new Error(`等待 Vite 开发服务器超时（端口 ${port}）`));
        } else {
          setTimeout(attempt, 300);
        }
      });
    };
    attempt();
  });
}

await buildElectron();

const viteBin = path.resolve('node_modules/vite/bin/vite.js');
const vite = spawn(process.execPath, [viteBin], { stdio: 'inherit' });

await waitForPort(VITE_PORT);

const electronExe = require('electron');
const electron = spawn(electronExe, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_START_URL: `http://127.0.0.1:${VITE_PORT}` },
});

const shutdown = () => {
  electron.kill();
  vite.kill();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
electron.on('exit', (code) => {
  vite.kill();
  process.exit(code ?? 0);
});
