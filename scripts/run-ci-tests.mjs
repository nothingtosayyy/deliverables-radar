import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const loaderSource = `
import fs from 'node:fs';
import module from 'node:module';
import path from 'node:path';
const SHIM_URL = ${JSON.stringify(pathToFileURL(path.resolve('tests/standalone-host.mjs')).href)};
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
const testsDir = path.resolve('tests')
const testFiles = fs
  .readdirSync(testsDir)
  .filter((name) => name.endsWith('.test.ts'))
  .sort()
  .map((name) => path.join(testsDir, name))

if (testFiles.length === 0) {
  console.error('No tests/*.test.ts files found.')
  process.exit(1)
}

const res = spawnSync(process.execPath, ['--test', '--import', loaderUrl, ...testFiles], {
  stdio: 'inherit'
})
process.exit(res.status ?? 1)
