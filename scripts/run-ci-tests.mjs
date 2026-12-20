import { spawnSync } from 'node:child_process'
import path from 'node:path'

const loaderSource = `
import fs from 'node:fs';
import module from 'node:module';
import path from 'node:path';
const SHIM_URL = 'data:text/javascript,' + encodeURIComponent(
  "import assert from 'node:assert/strict';\\nimport test from 'node:test';\\nexport { assert, test };\\n"
);
module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'orca/testing') {
      return { url: SHIM_URL, shortCircuit: true };
    }
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:') && !path.extname(specifier)) {
      const candidate = new URL(specifier + '.ts', context.parentURL);
      if (fs.existsSync(candidate)) {
        return { url: candidate.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  }
});
`

const loaderUrl = `data:text/javascript,${encodeURIComponent(loaderSource)}`
const testFiles = [
  'tests/agents-extra.test.ts',
  'tests/agents.test.ts',
  'tests/core.test.ts',
  'tests/integrations.test.ts',
  'tests/orca-state.test.ts',
  'tests/regression.test.ts'
].map((f) => path.resolve(f))

const res = spawnSync(process.execPath, ['--test', '--import', loaderUrl, ...testFiles], {
  stdio: 'inherit'
})
process.exit(res.status ?? 1)
