import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Writes a statement to a temporary folder outside the repository, and removes it after `read`. */
export async function withStatement(name: string, content: string, read: (file: string) => Promise<void>) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-e2e-statement-'));
  try {
    const file = path.join(folder, name);
    fs.writeFileSync(file, content);
    await read(file);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
