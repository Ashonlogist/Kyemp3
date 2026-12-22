import assert from 'node:assert/strict'
import { createECDH, createDecipheriv, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto'
import { test } from 'node:test'
import { encrypt, vapidHeader } from '../worker/lib/push.ts'

const url = b => Buffer.from(b).toString('base64url')

test('a browser can decrypt the push message (RFC 8291)', async () => {
  const browser = createECDH('prime256v1'); browser.generateKeys()
  const auth = randomBytes(16)
  const box = Buffer.from(await encrypt({ endpoint: '', keys_p256dh: url(browser.getPublicKey()), keys_auth: url(auth) }, 'Akwaaba ɛ'))
  const salt = box.subarray(0, 16), sender = box.subarray(21, 21 + box[20]), sealed = box.subarray(21 + box[20])
  assert.equal(box.readUInt32BE(16), 4096)
  const secret = Buffer.from(hkdfSync('sha256', browser.computeSecret(sender), auth, Buffer.concat([Buffer.from('WebPush: info\0'), browser.getPublicKey(), sender]), 32))
  const key = Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: aes128gcm\0', 16))
  const iv = Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: nonce\0', 12))
  const d = createDecipheriv('aes-128-gcm', key, iv); d.setAuthTag(sealed.subarray(-16))
  const plain = Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()])
  assert.equal(plain.at(-1), 2)
  assert.equal(plain.subarray(0, -1).toString(), 'Akwaaba ɛ')
})

test('the push service can check who sent it (RFC 8292)', async () => {
  const ours = createECDH('prime256v1'); ours.generateKeys()
  const pub = ours.getPublicKey()
  const header = await vapidHeader('https://push.example.com/abc', url(pub), url(ours.getPrivateKey()))
  const [, h, p, sig] = header.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=/)
  assert.equal(JSON.parse(Buffer.from(p, 'base64url')).aud, 'https://push.example.com')
  const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: url(pub.subarray(1, 33)), y: url(pub.subarray(33)) } })
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')))
})
