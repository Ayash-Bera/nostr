import { parseNip05, lud16ToHttpUrl, buildZapRequest } from '../lib/nostr.js'

describe('parseNip05', () => {
  test('extracts pubkey for known handle', () => {
    const json = { names: { callebtc: '50d94fc2d8580c682b071a542f8b1e31a200b0508bab95a33bef0855df281d63' } }
    expect(parseNip05(json, 'callebtc')).toBe('50d94fc2d8580c682b071a542f8b1e31a200b0508bab95a33bef0855df281d63')
  })

  test('returns null when handle not in names', () => {
    const json = { names: {} }
    expect(parseNip05(json, 'nobody')).toBeNull()
  })

  test('returns null when names key missing', () => {
    expect(parseNip05({}, 'callebtc')).toBeNull()
  })
})

describe('lud16ToHttpUrl', () => {
  test('converts lightning address to LNURL-pay endpoint', () => {
    expect(lud16ToHttpUrl('user@getalby.com')).toBe('https://getalby.com/.well-known/lnurlp/user')
  })

  test('handles subdomain', () => {
    expect(lud16ToHttpUrl('alice@pay.example.com')).toBe('https://pay.example.com/.well-known/lnurlp/alice')
  })

  test('returns null for malformed lud16', () => {
    expect(lud16ToHttpUrl('notanemailaddress')).toBeNull()
  })
})

describe('buildZapRequest', () => {
  test('returns kind-9734 event with correct tags', () => {
    const pubkey = '50d94fc2d8580c682b071a542f8b1e31a200b0508bab95a33bef0855df281d63'
    const event = buildZapRequest(pubkey, 1000000)
    expect(event.kind).toBe(9734)
    expect(event.content).toBe('')
    expect(event.tags).toContainEqual(['p', pubkey])
    expect(event.tags).toContainEqual(['amount', '1000000'])
    expect(event.tags).toContainEqual(['relays', 'wss://relay.damus.io'])
    expect(typeof event.created_at).toBe('number')
  })

  test('created_at is recent unix timestamp', () => {
    const now = Math.floor(Date.now() / 1000)
    const event = buildZapRequest('abc123', 500000)
    expect(event.created_at).toBeGreaterThanOrEqual(now - 2)
    expect(event.created_at).toBeLessThanOrEqual(now + 2)
  })
})
