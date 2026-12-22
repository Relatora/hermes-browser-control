// Bundles the extension into dist/extension, ready for "Load unpacked".
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { build, context } from 'esbuild';

const OUT = 'dist/extension';
const watch = process.argv.includes('--watch');

const shared = {
  bundle: true,
  sourcemap: true,
  logLevel: 'info',
  target: 'chrome120',
  jsx: 'automatic',
  jsxImportSource: 'preact',
};

const bundles = [
  {
    ...shared,
    format: 'esm',
    outdir: OUT,
    entryPoints: {
      background: 'src/background/index.ts',
      sidepanel: 'src/sidepanel/index.tsx',
      approval: 'src/sidepanel/approval.tsx',
    },
  },
  {
    // Injected into pages, where scripts cannot be modules.
    ...shared,
    format: 'iife',
    outdir: OUT,
    entryPoints: { 'page-agent': 'src/page/index.ts' },
  },
];

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

// package.json owns the version, so a release only has to change it in one place.
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const manifest = JSON.parse(await readFile('src/manifest.json', 'utf8'));
await writeFile(`${OUT}/manifest.json`, JSON.stringify({ ...manifest, version }, null, 2));
await cp('src/static', OUT, { recursive: true });

if (watch) {
  for (const options of bundles) await (await context(options)).watch();
} else {
  await Promise.all(bundles.map((options) => build(options)));
}
