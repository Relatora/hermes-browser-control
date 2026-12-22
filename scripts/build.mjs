// Bundles the extension into dist/extension, ready for "Load unpacked".
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { build, context } from 'esbuild';

const OUT = 'dist/extension';
const BRIDGE = 'dist/bridge/hermes-browser-bridge.mjs';
const watch = process.argv.includes('--watch');

const shared = {
  bundle: true,
  sourcemap: true,
  logLevel: 'info',
  target: 'chrome120',
  jsx: 'automatic',
  jsxImportSource: 'preact',
};

// package.json owns the version, so a release only has to change it in one place.
const { version } = JSON.parse(await readFile('package.json', 'utf8'));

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
  {
    // One file with everything in it, so that Hermes users need Node but no install step.
    bundle: true,
    logLevel: 'info',
    platform: 'node',
    target: 'node20',
    format: 'esm',
    outfile: BRIDGE,
    entryPoints: ['src/bridge/cli.ts'],
    define: { BRIDGE_VERSION: JSON.stringify(version) },
    // Optional speed-ups for `ws`, which does without them.
    external: ['bufferutil', 'utf-8-validate'],
    // Some dependencies are CommonJS and expect `require` to exist.
    banner: {
      js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
    },
  },
];

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const manifest = JSON.parse(await readFile('src/manifest.json', 'utf8'));
await writeFile(`${OUT}/manifest.json`, JSON.stringify({ ...manifest, version }, null, 2));
await cp('src/static', OUT, { recursive: true });

if (watch) {
  for (const options of bundles) await (await context(options)).watch();
} else {
  await Promise.all(bundles.map((options) => build(options)));
}
