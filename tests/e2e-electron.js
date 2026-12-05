'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const electronBin = require('electron');
const projectRoot = path.resolve(__dirname, '..');
const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodom-e2e-'));

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
env.AUTODOM_E2E = '1';
env.AUTODOM_HEADLESS = '1';
env.AUTODOM_DATA_DIR = tmpDataDir;
env.AUTODOM_DOWNLOADS_DIR = path.join(tmpDataDir, 'downloads');

const args = [projectRoot, '--no-sandbox', '--disable-gpu'];
const child = spawn(electronBin, args, {
  env,
  stdio: 'inherit',
});

const timeout = setTimeout(() => {
  console.error('E2E test timed out after 60s');
  child.kill('SIGKILL');
  process.exit(1);
}, 60000);

child.on('exit', (code) => {
  clearTimeout(timeout);
  fs.rmSync(tmpDataDir, { recursive: true, force: true });
  process.exit(code ?? 1);
});
