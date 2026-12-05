'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const androidDir = path.join(root, 'android');

function findGradleBin() {
  const distsDir = path.join(os.homedir(), '.gradle', 'wrapper', 'dists');
  if (fs.existsSync(distsDir)) {
    const preferred = [
      path.join(distsDir, 'gradle-8.9-bin', '90cnw93cvbtalezasaz0blq0a', 'gradle-8.9', 'bin', 'gradle'),
      path.join(distsDir, 'gradle-8.13-bin', '5xuhj0ry160q40clulazy9h7d', 'gradle-8.13', 'bin', 'gradle'),
    ];
    for (const p of preferred) {
      if (fs.existsSync(p)) return p;
    }
    for (const distName of fs.readdirSync(distsDir)) {
      const sub = path.join(distsDir, distName);
      if (!fs.statSync(sub).isDirectory()) continue;
      for (const hashDir of fs.readdirSync(sub)) {
        const candidate = path.join(sub, hashDir, distName.replace(/-(bin|all)$/, ''), 'bin', 'gradle');
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return 'gradle';
}

execFileSync(process.execPath, [path.join(__dirname, 'prepare-mobile-assets.js')], { stdio: 'inherit' });
const gradleBin = findGradleBin();
console.log(`Building APK with ${gradleBin}...`);
execFileSync(gradleBin, ['-p', androidDir, 'assembleDebug'], { stdio: 'inherit' });

const apkPath = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
console.log(`APK ready: ${apkPath}`);
