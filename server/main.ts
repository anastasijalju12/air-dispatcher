/**
 * Starts the booth server.
 *   npm start            build + serve on port 8080
 *   npm run dev:server   API only (use together with `npm run dev:web`)
 *
 * Environment variables:
 *   PORT       (default 8080)
 *   HOST_IP    LAN address for the QR code, if the automatic choice is wrong
 *   ADMIN_PIN  (default 2031)
 *   DATA_DIR   (default ./data)
 *   NO_OPEN=1  do not open the big screen in the browser
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { pickHost } from './network';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dev = process.argv.includes('--dev');
const port = Number(process.env.PORT) || 8080;
const devWebPort = Number(process.env.DEV_WEB_PORT) || 5173;
/** PIN: ADMIN_PIN, else the first line of admin-pin.txt next to package.json, else the default 2031. */
function readPinFile(): string {
  try {
    return fs.readFileSync(path.join(root, 'admin-pin.txt'), 'utf8').split('\n')[0].trim(); // trim() also drops a Windows '\r'
  } catch {
    return '';
  }
}
const adminPin = process.env.ADMIN_PIN?.trim() || readPinFile() || '2031';
const defaultPin = adminPin === '2031';
const dataDir = path.resolve(process.env.DATA_DIR || path.join(root, 'data'));

const { host, alternatives, manual } = pickHost();
const publicUrl = `http://${host}:${dev ? devWebPort : port}`;

const app = createApp({
  dataDir,
  staticDir: path.join(root, 'dist', 'web'),
  adminPin,
  publicUrl,
});

function openBrowser(url: string): void {
  if (dev || process.env.NO_OPEN || process.env.CI) return;
  const cmd = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '""', url] : [url];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).on('error', () => {}).unref();
  } catch {
    /* no browser available: fine */
  }
}

app.server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${port} is already in use. Is the server already running? Close it or set PORT=8081.\n`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

app.server.listen(port, '0.0.0.0', () => {
  const local = `http://localhost:${dev ? devWebPort : port}`;
  const line = '-'.repeat(64);
  console.log(`\n${line}\n  AIR DISPATCHER is running${dev ? ' (dev mode: API on port ' + port + ')' : ''}\n${line}`);
  console.log(`  Big screen (this laptop): ${local}/screen`);
  console.log(`  Phones (QR code):         ${publicUrl}/play`);
  console.log(`  Play on this laptop:      ${local}/play`);
  console.log(`  Admin:                    ${local}/admin   (PIN ${defaultPin ? '2031' : 'from ADMIN_PIN / admin-pin.txt'})`);
  if (manual) console.log(`  (address set manually with HOST_IP)`);
  if (alternatives.length) {
    console.log(`\n  Other network addresses, if phones cannot open the page:`);
    for (const a of alternatives) console.log(`    http://${a.address}:${dev ? devWebPort : port}/play   (${a.name})`);
    console.log(`  To force one: set HOST_IP=<address> before starting.`);
  }
  if (host === 'localhost') console.log(`\n  WARNING: no network found. Connect the laptop to Wi-Fi or a hotspot and restart.`);
  if (defaultPin) {
    console.log(`\n  !!! WARNING: the admin PIN is the default one (2031), which is written in the docs.`);
    console.log(`  !!! Anyone on this Wi-Fi who knows it can change settings and delete results.`);
    console.log(`  !!! Set your own PIN (at least 6 digits), then restart the server:`);
    console.log(`  !!!   easiest: create the file ${path.join(root, 'admin-pin.txt')} with the PIN in it`);
    console.log(`  !!!   or:      set ADMIN_PIN=482913 && start.bat   (Mac/Linux: ADMIN_PIN=482913 ./start.sh)`);
  } else if (adminPin.length < 6) {
    console.log(`\n  WARNING: the admin PIN is short (${adminPin.length} characters). Use at least 6.`);
  }
  console.log(`\n  Event log: ${app.store.file}`);
  if (app.store.skippedLines) console.log(`  (skipped ${app.store.skippedLines} damaged line(s) in the log)`);
  console.log(`${line}\n  Press Ctrl+C to stop.\n`);
  openBrowser(`${local}/screen`);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    console.log('\nStopping server. Results are saved in the event log.');
    app.server.close();
    process.exit(0);
  });
}
