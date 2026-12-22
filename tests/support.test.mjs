import assert from 'node:assert/strict'
import { test } from 'node:test'
import { forwardSupport } from '../worker/lib/support.ts'

test('support email reaches everyone it can, and is only refused if nobody got it', async t => {
  t.mock.method(console, 'error', () => {})
  const run = async (to, broken = []) => {
    const got = []; let refused = false
    await forwardSupport({ forward: async p => { if (broken.includes(p)) throw new Error('not verified'); got.push(p) }, setReject: () => { refused = true } }, { SUPPORT_FORWARD_TO: to })
    return [got, refused]
  }
  assert.deepEqual(await run('a@x.com, b@x.com'), [['a@x.com', 'b@x.com'], false])
  assert.deepEqual(await run('a@x.com,b@x.com', ['a@x.com']), [['b@x.com'], false])
  assert.deepEqual(await run('a@x.com', ['a@x.com']), [[], true])
  assert.deepEqual(await run(undefined), [[], true])
})
