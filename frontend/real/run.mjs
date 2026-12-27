import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { preview } from 'vite';
import { setTimeout as pause } from 'node:timers/promises';

const db = createRequire(resolve('../backend/package.json'))('mongoose').mongo;
const temp = realpathSync(tmpdir());
const root = mkdtempSync(resolve(temp, 'purr-real-'));
const run = 'pw_' + randomUUID().replaceAll('-', '');
const uri = 'mongodb://127.0.0.1:27941';
const services = [],
  previews = [];
const env = {
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  TEMP: root,
  TMP: root,
};
const mongo = spawn(
  process.env.MONGOD_PATH ||
    (process.platform === 'win32'
      ? 'C:/Program Files/MongoDB/Server/8.2/bin/mongod.exe'
      : 'mongod'),
  [
    '--replSet', 'purrReal',
    '--dbpath',
    root,
    '--port',
    '27941',
    '--bind_ip',
    '127.0.0.1',
    '--wiredTigerCacheSizeGB',
    '0.3',
    '--logpath',
    resolve(root, 'mongo.log'),
  ],
  { windowsHide: true },
);
mongo.on('error', console.error);
const client = new db.MongoClient(uri, {directConnection:true, serverSelectionTimeoutMS: 20000 });
try {
  await client.connect();
  const opts = await client.db('admin').command({ getCmdLineOpts: 1 });
  if (resolve(opts.parsed.storage.dbPath) !== root || mongo.exitCode !== null)
    throw Error('Wrong MongoDB instance');
  await client.db('admin').command({replSetInitiate:{_id:'purrReal',members:[{_id:0,host:'127.0.0.1:27941'}]}});
  for(let attempt=0;attempt<50;attempt++){
    if((await client.db('admin').command({hello:1})).isWritablePrimary) break;
    await pause(200);
  }
  await Promise.all(
    [0, 1, 2].map(async (i) => {
      const port = 5391 + i,
        target = 'http://127.0.0.1:' + port;
      const dbName = run + '_' + i;
      const api = spawn(
        process.execPath,
        [
          '-r',
          resolve('../backend/node_modules/ts-node/register/transpile-only'),
          '-r',
          resolve('real/outage.cjs'),
          resolve('../backend/src/index.ts'),
        ],
        {
          cwd: root,
          windowsHide: true,
          env: {
            ...env,
            TS_NODE_PROJECT: resolve('../backend/tsconfig.json'),
            PORT: String(port),
            PURR_BIND_HOST: '127.0.0.1',
            MONGODB_URI: uri,
            MONGODB_DB_NAME: dbName,
            JWT_SECRET: randomUUID(),
            REFRESH_TOKEN_SECRET: randomUUID(),
            CLIENT_URL: 'http://127.0.0.1:' + (4391 + i),
            NODE_ENV: 'test',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      services.push(api);
      api.stdout.resume();
      let errors = '';
      api.stderr.on('data', (chunk) => {
        errors = (errors + chunk).slice(-1000);
      });
      for (let n = 0; n < 90; n++) {
        if (api.exitCode !== null) throw Error(errors);
        if (
          (await client.db(dbName).collection('users').countDocuments()) > 0 &&
          (await fetch(target + '/api/categories')
            .then((r) => r.ok)
            .catch(() => false))
        )
          break;
        if (n === 89) throw Error('Backend startup: ' + errors);
        await pause(500);
      }
      previews.push(
        await preview({
          configFile: false,
          build: { outDir: 'dist/e2e' },
          preview: {
            host: '127.0.0.1',
            port: 4391 + i,
            strictPort: true,
            proxy: {
              '/api': { target, changeOrigin: true },
              '/socket.io': { target, ws: true, changeOrigin: true },
            },
          },
        }),
      );
    }),
  );
  const test = spawn(
    process.execPath,
    [
      'node_modules/@playwright/test/cli.js',
      'test',
      '-c',
      'playwright.real.config.ts',
      ...process.argv.slice(2),
    ],
    { env: { ...process.env, PURR_REAL: run, PURR_TEST_DIR: root }, stdio: 'inherit' },
  );
  process.exitCode = (await once(test, 'exit'))[0] ?? 1;
} finally {
  for (const server of previews) server.httpServer.close();
  for (const api of services) api.kill();
  await client.close();
  if (mongo.pid && mongo.exitCode === null && mongo.signalCode === null) {
    const stopped = once(mongo, 'exit');
    mongo.kill();
    await stopped;
  }
  // Only remove this invocation's private database, never an existing MongoDB directory.
  if (dirname(root) === temp && realpathSync(root) === root && /^purr-real-[\w-]{6}$/.test(basename(root))) {
    rmSync(root, { recursive: true, maxRetries: 4 });
  }
}
