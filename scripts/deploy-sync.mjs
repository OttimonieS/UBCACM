import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const mode = process.argv[2] === 'web' ? 'web' : 'all';

function run(cmd) {
  console.log(`\n>>> ${cmd}`);
  execSync(cmd, { cwd: ROOT, stdio: 'inherit' });
}

function copyDirClean(src, dst) {
  if (!fs.existsSync(src)) {
    throw new Error(`Missing build directory: ${src}`);
  }
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true });
}

function copyFileSafe(src, dst) {
  if (!fs.existsSync(src)) {
    throw new Error(`Missing build artifact: ${src}`);
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  try {
    fs.copyFileSync(src, dst);
  } catch (err) {
    if (err && (err.code === 'EBUSY' || err.code === 'EPERM')) {
      throw new Error(
        `Cannot overwrite "${dst}" because the file is currently in use. Stop central_server.exe / grand-bib-draw.exe first and re-run.`
      );
    }
    throw err;
  }
}

if (mode === 'web') {
  console.log('=== DEPLOY WEB: Frontend Build & Sync to deploy_package ===');
  run('npm run build');
  copyDirClean(
    path.join(ROOT, 'dist'),
    path.join(ROOT, 'deploy_package', 'central_server', 'dist')
  );
  console.log('\n[OK] dist/ synced to deploy_package/central_server/dist/');
  process.exit(0);
}

console.log('=== DEPLOY ALL: Build Frontend, central_server.exe, Tauri EXE & Sync deploy_package ===');

const tauriConf = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8')
);
const productName = tauriConf.productName;
const version = tauriConf.version;

// 1. Build frontend (tsc -b && vite build)
run('npm run build');

// 2. Build central_server.exe release binary
run('cargo build --release --manifest-path src-tauri/Cargo.toml --bin central_server');

// 3. Build Tauri desktop binary + NSIS / MSI installers
run('npx tauri build');

// 4. Sync dist/ and central_server.exe into deploy_package/central_server/
const centralServerDir = path.join(ROOT, 'deploy_package', 'central_server');
copyDirClean(path.join(ROOT, 'dist'), path.join(centralServerDir, 'dist'));
copyFileSafe(
  path.join(ROOT, 'src-tauri', 'target', 'release', 'central_server.exe'),
  path.join(centralServerDir, 'central_server.exe')
);

// 5. Sync desktop executable & installers into deploy_package/operator/
const operatorDir = path.join(ROOT, 'deploy_package', 'operator');
fs.mkdirSync(operatorDir, { recursive: true });
for (const entry of fs.readdirSync(operatorDir)) {
  if (entry.endsWith('-setup.exe') || entry.endsWith('.msi')) {
    fs.rmSync(path.join(operatorDir, entry), { force: true });
  }
}

copyFileSafe(
  path.join(ROOT, 'src-tauri', 'target', 'release', 'grand-bib-draw.exe'),
  path.join(operatorDir, 'grand-bib-draw.exe')
);

const nsisName = `${productName}_${version}_x64-setup.exe`;
const msiName = `${productName}_${version}_x64_en-US.msi`;

copyFileSafe(
  path.join(ROOT, 'src-tauri', 'target', 'release', 'bundle', 'nsis', nsisName),
  path.join(operatorDir, nsisName)
);
copyFileSafe(
  path.join(ROOT, 'src-tauri', 'target', 'release', 'bundle', 'msi', msiName),
  path.join(operatorDir, msiName)
);

console.log(`\n[OK] All builds & deploy_package artifacts updated for v${version}!`);
