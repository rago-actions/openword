// First-time setup for contributors. Safe to run again.
// Usage: npm run setup
import { copyFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const run = (cmd, args) =>
  spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' }).status === 0;

const major = Number(process.versions.node.split('.')[0]);
if (major < 20) {
  console.error(`✗ Node ${process.versions.node} found. OpenWord needs Node 20 or newer: https://nodejs.org`);
  process.exit(1);
}
console.log(`✓ Node ${process.versions.node}`);

console.log('\n→ Installing dependencies (npm install)...');
if (!run('npm', ['install'])) {
  console.error('✗ npm install failed. Fix the error above and run npm run setup again.');
  process.exit(1);
}

if (!existsSync('.env')) {
  copyFileSync('.env.example', '.env');
  console.log('\n✓ Created .env from .env.example. Fill in your own values (see DEPLOYMENT.md).');
}

console.log('\n→ Checking .env...');
const envOk = run('node', ['scripts/check-env.mjs']);

console.log(`
Next steps:
  1. ${envOk ? '✓ .env is filled in' : 'Fill in .env with your own dev Supabase + Google values, then: npm run check:env'}
  2. Log in to Expo:              npx eas-cli login
  3. Build a dev app (once):      npm run build:dev:android   (or build:dev:ios)
  4. Install it on your phone, then start the dev server:
                                  npm run dev
  5. Before opening a PR:         npm run check

Google/Apple sign-in does not work in Expo Go — you need the dev build from step 3.
Read CONTRIBUTING.md for the full workflow.
`);
