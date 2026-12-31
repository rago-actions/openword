// Validates .env: required keys present, no template placeholders, no secret keys.
// Usage: node scripts/check-env.mjs
import { existsSync, readFileSync } from 'node:fs';

const REQUIRED = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID',
  'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID',
  'EXPO_PUBLIC_PRIVACY_POLICY_URL',
];
const PLACEHOLDERS = ['YOUR_PROJECT_REF', 'your_anon_public_key', 'xxxxxxxx', 'example.com'];

if (!existsSync('.env')) {
  console.error('✗ No .env file. Run: npm run setup');
  process.exit(1);
}

const env = {};
for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}

const problems = [];
for (const key of REQUIRED) {
  const value = env[key];
  if (!value) problems.push(`${key} is missing or empty`);
  else if (PLACEHOLDERS.some((p) => value.includes(p))) problems.push(`${key} still has the example value`);
}

// Every EXPO_PUBLIC_ value ships inside the app, so secret keys must never be here.
for (const [key, value] of Object.entries(env)) {
  if (/SERVICE_ROLE|CRON_SECRET|PRIVATE_KEY|APPLE_KEY/i.test(key)) {
    problems.push(`${key} must NOT be in the app .env (server secrets only). Use: supabase secrets set`);
  }
  if (value.split('.').length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString());
      if (payload.role === 'service_role') {
        problems.push(`${key} is a service_role key. Use the anon (public) key instead.`);
      }
    } catch {}
  }
}

if (problems.length) {
  console.error('✗ .env problems:');
  for (const p of problems) console.error(`  - ${p}`);
  console.error('\nSee .env.example and DEPLOYMENT.md for where each value comes from.');
  process.exit(1);
}
console.log('✓ .env looks good');
