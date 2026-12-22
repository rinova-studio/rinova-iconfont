import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { createInterface } from 'node:readline';

const children = new Set();
let stopping = false;
let restartTimer;
let restarting = false;

function start(name, args) {
  const child = spawn(process.execPath, args, {
    cwd: `apps/${name}`,
    env: name === 'server' ? { ...process.env, TSX_TSCONFIG_PATH: 'tsconfig.dev.json' } : process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.add(child);
  for (const stream of ['stdout', 'stderr']) {
    createInterface({ input: child[stream] }).on('line', line => {
      process[stream].write(`[${name}] ${line}\n`);
    });
  }
  child.on('error', error => {
    console.error(`[${name}]`, error);
    stop(1);
  });
  child.once('exit', (code, signal) => {
    children.delete(child);
    if (stopping) return;
    if (child === server && restarting && (code === 0 || signal === 'SIGTERM')) {
      restarting = false;
      server = startServer();
      return;
    }
    console.error(`[${name}] 已退出 (${signal ?? code})`);
    stop(code || 1);
  });
  return child;
}

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const watcher of watchers) watcher.close();
  clearTimeout(restartTimer);
  for (const child of children) child.kill();
  setTimeout(() => {
    for (const child of children) child.kill('SIGKILL');
  }, 5000).unref();
}

function startServer() {
  return start('server', ['--import', 'tsx', 'src/index.ts']);
}

// 后端开发进程直接读取共享契约，快进更新后无需等待 dist 重建。
function restartServer() {
  clearTimeout(restartTimer);
  restartTimer = setTimeout(() => {
    if (stopping || restarting) return;
    restarting = true;
    server.kill();
  }, 150);
}
const watchers = ['apps/server/src', 'packages/shared/src'].map(dir =>
  watch(dir, { recursive: true }, restartServer),
);
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

let server = startServer();
start('web', ['node_modules/vite/bin/vite.js', '--strictPort', '--clearScreen', 'false']);
