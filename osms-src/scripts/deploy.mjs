// Bina OSMS dan salin hasilnya ke folder ../osms (dihoskan GitHub Pages di /osms/).
// Fail osms/config.js yang sedia ada TIDAK ditimpa supaya tetapan Supabase kekal.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'out-build');
const target = path.resolve(root, '..', 'osms');
const cfg = path.join(target, 'config.js');

execSync('npx next build', { cwd: root, stdio: 'inherit', env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } });

const savedConfig = fs.existsSync(cfg) ? fs.readFileSync(cfg) : null;
fs.rmSync(target, { recursive: true, force: true });
fs.cpSync(out, target, { recursive: true });
if (savedConfig) fs.writeFileSync(cfg, savedConfig);
console.log(`\nOSMS disalin ke ${target}${savedConfig ? ' (config.js dikekalkan)' : ''}`);
