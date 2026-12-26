import assert from 'node:assert/strict'
import { readFileSync, readdirSync, mkdirSync, writeFileSync, statSync } from 'node:fs'
import { once } from 'node:events'
import { preview } from 'vite'
import { zipSync, unzipSync } from 'fflate'
import { samples } from '../src/catalog.ts'
import { validate } from '../src/save.ts'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const files = readdirSync('dist', { recursive: true })
  .filter((name) => statSync('dist/' + name).isFile())
  .map((name) => name.replaceAll('\\', '/'))
  .sort()
const bundle = Object.fromEntries(files.map((name) => [name, readFileSync('dist/' + name)]))
assert.ok(files.length <= 1000)
for (const [name, bytes] of Object.entries(bundle)) {
  assert.match(
    name,
    /^(?:index\.html|orbit\.svg|_headers|maps\/[\w-]+\.jpg|assets\/[\w.-]+\.(?:css|js|webp|json))$/,
  )
  assert.ok(bytes.length > 0 && bytes.length <= 25 * 1024 * 1024, name)
}
const index = bundle['index.html'].toString()
for (const [, name] of index.matchAll(/(?:href|src)="\.\/([^"]+)"/g)) assert.ok(bundle[name], name)
const entry = files.find((n) => /^assets\/index-.*\.js$/.test(n))
const code = bundle[entry].toString()
assert.ok(code.includes(version), 'version mismatch')
const worker = files.find((n) => /^assets\/worker-.*\.js$/.test(n))
assert.ok(worker && code.includes(worker.split('/').pop()))
assert.ok(bundle['_headers'].includes('immutable'))
for (const [id] of samples) {
  for (const extension of ['.webp', '.json']) {
    const filename = files.find((n) => n.startsWith('assets/' + id + '-') && n.endsWith(extension))
    assert.ok(filename && code.includes(filename.split('/').pop()), id + extension)
    if (extension === '.json') validate(JSON.parse(bundle[filename]))
  }
}
// Bind locally to an ephemeral port to verify the production URLs and bytes.
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
try {
  const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/'
  for (const file of ['', ...files]) {
    const res = await fetch(base + file)
    assert.equal(res.status, 200, file)
    if (file.endsWith('.js')) assert.match(res.headers.get('content-type'), /javascript/)
    assert.ok(bundle[file || 'index.html'].equals(Buffer.from(await res.arrayBuffer())), file)
  }
} finally {
  const closed = once(server.httpServer, 'close')
  server.httpServer.close()
  server.httpServer.closeAllConnections()
  await closed
}
const zip = zipSync(bundle, { level: 6, mtime: new Date('2020-01-01T12:00:00Z') })
const extracted = unzipSync(zip)
assert.deepEqual(Object.keys(extracted).sort(), files)
for (const f of files) assert.ok(bundle[f].equals(extracted[f]))
mkdirSync('release', { recursive: true })
const output = 'release/star-orbit-' + version + '-pages.zip'
writeFileSync(output, zip)
console.log({
  output,
  files: files.length,
  maxBytes: Math.max(...Object.values(bundle).map((b) => b.length)),
  zipBytes: zip.length,
})
