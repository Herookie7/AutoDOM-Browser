'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const targets = [
  path.join(root, 'dist', 'mobile-assets'),
  path.join(root, 'android', 'app', 'src', 'main', 'assets', 'autodom'),
];

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

for (const outDir of targets) {
  fs.rmSync(outDir, { recursive: true, force: true });
  copyDir(path.join(root, 'src', 'core'), path.join(outDir, 'core'));
  copyDir(path.join(root, 'src', 'renderer'), path.join(outDir, 'renderer'));
  copyDir(path.join(root, 'src', 'platform'), path.join(outDir, 'platform'));

  const manifest = {
    name: 'autodom-mobile-assets',
    generatedAt: new Date().toISOString(),
    coreScripts: fs.readdirSync(path.join(outDir, 'core')).sort(),
    rendererFiles: fs.readdirSync(path.join(outDir, 'renderer')).sort(),
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
}

console.log('Synced mobile assets to dist/mobile-assets and android/app/src/main/assets/autodom');
