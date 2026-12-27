import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  path.join(root, 'apps/mini-app/public/tonconnect-manifest.json'),
  path.join(root, 'apps/mini-app/dist/tonconnect-manifest.json'),
];

const forbidden = /localhost|127\.0\.0\.1|0\.0\.0\.0/i;

for (const file of files) {
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    if (file.endsWith(`${path.sep}dist${path.sep}tonconnect-manifest.json`)) {
      continue;
    }
    throw error;
  }
  if (forbidden.test(raw)) {
    throw new Error(`${file} содержит localhost. Production/staging manifest должен использовать боевой HTTPS origin.`);
  }
  const parsed = JSON.parse(raw);
  if (typeof parsed.url !== 'string' || !parsed.url.startsWith('https://')) {
    throw new Error(`${file}: url должен быть HTTPS.`);
  }
}

const entry = readFileSync(path.join(root, 'deploy/web-entrypoint.sh'), 'utf8');
if (!entry.includes('PUBLIC_ORIGIN обязателен') || !entry.includes('localhost')) {
  throw new Error('deploy/web-entrypoint.sh должен отвергать пустой или localhost PUBLIC_ORIGIN.');
}

console.log('TON Connect manifest check passed');
