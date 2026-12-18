// Loaded only by the isolated Playwright backend process. No HTTP routes are added.
const { createRequire } = require('node:module');
const { existsSync, writeFileSync, unlinkSync } = require('node:fs');
const mongoose = createRequire(process.env.TS_NODE_PROJECT)('mongoose');
const { MONGODB_URI: uri, MONGODB_DB_NAME: dbName, NODE_ENV } = process.env;
if (NODE_ENV !== 'test' || uri !== 'mongodb://127.0.0.1:27941' || !/^pw_[a-f0-9]{32}_[0-2]$/.test(dbName)) {
  throw Error('Expected isolated Playwright database');
}
const signal = dbName + '.disconnect';
const ack = signal + '.ack';
let busy = false;
setInterval(async () => {
  if (busy || existsSync(signal) === existsSync(ack)) return;
  busy = true;
  try {
    if (existsSync(signal)) {
      await mongoose.disconnect();
      writeFileSync(ack, '');
    } else {
      await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
      unlinkSync(ack);
    }
  } finally {
    busy = false;
  }
}, 50).unref();
