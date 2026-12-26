import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { openSample, samples, categories } from '../src/catalog.ts'
import { bodyId } from '../src/identity.ts'
import { advance } from '../src/physics.ts'
import { validate } from '../src/save.ts'

test('The catalog covers every published example and has a local WebP preview', () => {
  const files = readdirSync('docs')
    .filter((n) => n.endsWith('.json'))
    .sort()
  assert.deepEqual(samples.map(([id]) => id + '.json').sort(), files)
  assert.equal(new Set(samples.map((s) => s[2])).size, samples.length)
  for (const [id, category] of samples) {
    assert.ok(category > 0 && categories[category])
    const image = readFileSync('src/previews/' + id + '.webp')
    assert.equal(image.toString('ascii', 8, 12), 'WEBP')
  }
})
for (const [id] of samples)
  test('Open ' + id + ' and restart each snapshot without changing the source', () => {
    const input = JSON.parse(readFileSync('docs/' + id + '.json', 'utf8'))
    const data = openSample(input)
    const original = structuredClone(data)
    assert.equal(data.scene, input.scene)
    assert.throws(() => openSample(input, 999))
    for (const [i, mark] of (data.journal?.current.marks ?? []).entries()) {
      const copy = openSample(input, i)
      assert.deepEqual(copy.world, mark.world)
      assert.equal(copy.speed, mark.speed)
      assert.deepEqual(copy.journal.others[0].head.world, data.world)
      assert.equal(copy.journal.others.length, data.journal.others.length + 1)
      assert.equal(advance(copy.world, copy.speed / 60, true).stop, undefined)
      validate(JSON.parse(JSON.stringify(copy)))
    }
    assert.deepEqual(data, original)
  })
test('Local network ID fallback creates distinct identifiers accepted by the loader', () => {
  const old = Object.getOwnPropertyDescriptor(crypto, 'randomUUID')
  try {
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true })
    const ids = Array.from({ length: 100 }, bodyId)
    assert.equal(new Set(ids).size, ids.length)
    for (const id of ids)
      assert.match(id, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
  } finally {
    if (old) Object.defineProperty(crypto, 'randomUUID', old)
    else delete crypto.randomUUID
  }
})
