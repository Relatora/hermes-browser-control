// Runs lint, types, tests and build side by side. None depends on another, so the whole check
// takes as long as its slowest part. Output is held back and printed per task to stay readable.
import { spawn } from 'node:child_process';

const TASKS = {
  lint: ['node_modules/@biomejs/biome/bin/biome', 'check', '.'],
  types: ['node_modules/typescript/bin/tsc', '--noEmit'],
  tests: ['node_modules/vitest/vitest.mjs', 'run'],
  build: ['scripts/build.mjs'],
};

function run([name, args]) {
  const started = performance.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { env: { ...process.env, NO_COLOR: '1' } });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('close', (code) =>
      resolve({ name, code, output, seconds: ((performance.now() - started) / 1000).toFixed(1) }),
    );
  });
}

const results = await Promise.all(Object.entries(TASKS).map(run));
for (const { name, code, output, seconds } of results) {
  console.log(`\n=== ${name}: ${code === 0 ? 'ok' : 'FAILED'} (${seconds}s)`);
  if (code !== 0 || name === 'tests') console.log(output.trim());
}
process.exitCode = results.some((result) => result.code !== 0) ? 1 : 0;
