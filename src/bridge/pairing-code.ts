import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const folder = () => process.env.HERMES_BROWSER_HOME ?? join(homedir(), '.hermes-browser-control');

/** Reads this computer's pairing code, and makes one the first time. */
export async function pairingCode(): Promise<string> {
  const file = join(folder(), 'pairing-code');
  await mkdir(folder(), { recursive: true, mode: 0o700 });
  try {
    // "wx" fails when the file exists, so two bridges starting together agree on one code.
    await writeFile(file, randomBytes(24).toString('base64url'), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  const code = (await readFile(file, 'utf8')).trim();
  if (code.length < 20) throw new Error(`The pairing code in ${file} is damaged. Delete the file.`);
  return code;
}
