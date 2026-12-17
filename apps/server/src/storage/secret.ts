import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function resolveSessionSecret(dataDir: string, configuredSecret?: string): string {
  const trimmed = configuredSecret?.trim();
  if (trimmed) {
    return trimmed;
  }

  const secretPath = path.join(dataDir, '.secret');
  if (fs.existsSync(secretPath)) {
    const existing = fs.readFileSync(secretPath, 'utf8').trim();
    if (existing) {
      return existing;
    }
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const generated = randomBytes(32).toString('hex');
  fs.writeFileSync(secretPath, generated, { encoding: 'utf8', mode: 0o600 });
  fs.chmodSync(secretPath, 0o600);
  return generated;
}
