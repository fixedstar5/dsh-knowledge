// Build client.js by inlining the vendored Temml (TeX -> MathML) into src/client.js.
// Usage: node tools/build-client.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const source = path.join(root, 'src', 'client.js')
const vendor = path.join(root, 'vendor', 'temml.min.js')
const output = path.join(root, 'client.js')
const marker = '/*__INLINE_TEMML__*/'

const src = fs.readFileSync(source, 'utf8')
if (!src.includes(marker)) throw new Error(`marker ${marker} not found in src/client.js`)
const temml = fs.readFileSync(vendor, 'utf8')
const bundled = src.replace(marker, () => {
  return ['// ---- vendored Temml 0.14.1 (MIT) — TeX to MathML ----', temml, '// ---- end vendored Temml ----'].join('\n')
})
fs.writeFileSync(output, bundled)
console.log(`client.js rebuilt: ${bundled.length} bytes (source ${src.length} + temml ${temml.length})`)
