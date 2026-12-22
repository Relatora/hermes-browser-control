// Puts the files of a release in release/: the extension as a zip, and the bridge for Hermes.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { zipSync } from 'fflate';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const name = `hermes-browser-control-${version}`;
const files = {};
for (const entry of await readdir('dist/extension', { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || entry.name.endsWith('.map')) continue;
  const path = join(entry.parentPath, entry.name);
  const inside = path.replaceAll('\\', '/').replace('dist/extension/', '');
  // In a folder of its own, so that unpacking leaves one thing to pick in Chrome.
  files[`${name}/${inside}`] = await readFile(path);
}

await rm('release', { recursive: true, force: true });
await mkdir('release');
await writeFile(`release/${name}-chrome.zip`, zipSync(files, { level: 9 }));
await copyFile('dist/bridge/hermes-browser-bridge.mjs', 'release/hermes-browser-bridge.mjs');

for (const file of await readdir('release')) {
  const data = await readFile(`release/${file}`);
  const hash = createHash('sha256').update(data).digest('hex');
  console.log(`${hash}  ${file}  ${Math.round(data.length / 1024)} KB`);
}
