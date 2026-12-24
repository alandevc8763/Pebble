import { build, context } from 'esbuild'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'

const test = process.argv.includes('--test')
//not `dist`: up to 0.6.0 that folder decided the extension's id, and replacing it there would hide existing bookmarks
const outdir = test ? 'dist-test' : 'extension'

await rm(outdir, { recursive: true, force: true })
await mkdir(outdir, { recursive: true })
await cp('static', outdir, { recursive: true })

const manifest = JSON.parse(await readFile('static/manifest.json', 'utf8'))
manifest.version = JSON.parse(await readFile('package.json', 'utf8')).version
await writeFile(`${outdir}/manifest.json`, JSON.stringify(manifest, null, 2))

const options = {
  entryPoints: ['src/panel.tsx', 'src/background.ts'],
  outdir, bundle: true, minify: true, format: 'esm', target: 'chrome120',
  jsx: 'automatic', jsxImportSource: 'preact',
  logLevel: test ? 'warning' : 'info'
}
if (process.argv.includes('--watch')) await (await context(options)).watch()
else await build(options)
