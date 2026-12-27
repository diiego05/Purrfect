const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const backend = path.resolve(__dirname, '..');
const aiDir = path.resolve(backend, '../ai_service');
const env = { ...process.env };
require('dotenv').config({
  path: path.join(backend, '.env'),
  processEnv: env,
  quiet: true,
});

async function healthy(url) {
  try {
    const res = await fetch(new URL('/health', url), {
      signal: AbortSignal.timeout(1000),
    });
    const data = await res.json();
    return (
      res.ok &&
      data.status === 'healthy' &&
      data.service?.startsWith('Purrfect AI')
    );
  } catch {
    return false;
  }
}

async function startAI(signal) {
  if (env.NODE_ENV === 'production' || env.AI_AUTO_START === 'false') return;
  const url = new URL(env.AI_SERVICE_URL || 'http://127.0.0.1:8000');
  if (
    url.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(url.hostname)
  )
    return;
  if (await healthy(url)) {
    console.log('[AI] Reusing local service at', url.origin);
    return;
  }
  if (signal.aborted) return;
  const python = path.join(
    aiDir,
    'venv',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
  );
  if (!existsSync(python)) {
    console.warn(
      '[AI] Missing ai_service/venv. Install ai_service/requirements.txt in that environment.',
    );
    return;
  }
  const ai = spawn(python, ['run_local.py', url.port || '80'], {
    cwd: aiDir,
    windowsHide: true,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  // Closing this pipe also shuts down Python if the launcher exits unexpectedly.
  signal.addEventListener('abort', () => ai.stdin.end(), { once: true });
  ai.on('error', (error) => console.warn('[AI]', error.message));
  ai.on('exit', (code) => {
    if (!signal.aborted) console.warn('[AI] Service stopped, exit code', code);
  });
  for (let i = 0; i < 60 && ai.pid && ai.exitCode === null && !signal.aborted; i++) {
    await delay(500);
    if (await healthy(url)) {
      console.log('[AI] Ready at', url.origin);
      return;
    }
  }
  if (!signal.aborted)
    console.warn('[AI] Service not ready. Backend will continue.');
}

async function main() {
  const controller = new AbortController();
  let server;
  function stop() {
    controller.abort();
    server?.kill();
  }
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  void startAI(controller.signal).catch((error) =>
    console.warn('[AI]', error.message),
  );
  if (controller.signal.aborted) return;
  const args = process.argv.includes('--dev')
    // Không bật Node --watch ở wrapper này. Khi backend lỗi (MongoDB/port),
    // watch mode sẽ tự khởi động lại vô hạn và che mất nguyên nhân thật.
    ? ['-r', 'ts-node/register', 'src/index.ts']
    : ['dist/index.js'];
  server = spawn(process.execPath, args, { cwd: backend, stdio: 'inherit' });
  server.on('error', (error) => {
    console.error(error.message);
    process.exitCode = 1;
    controller.abort();
  });
  server.on('exit', (code) => {
    process.exitCode = code ?? 0;
    controller.abort();
  });
}

void main();
