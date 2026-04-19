export function parseNip05(json, handle) {
  if (!json.names) return null
  return json.names[handle] ?? null
}

export function lud16ToHttpUrl(lud16) {
  const atIdx = lud16.lastIndexOf('@')
  if (atIdx === -1) return null
  const user = lud16.slice(0, atIdx)
  const domain = lud16.slice(atIdx + 1)
  if (!user || !domain) return null
  return `https://${domain}/.well-known/lnurlp/${user}`
}

export function buildZapRequest(recipientPubkey, amountMsats) {
  return {
    kind: 9734,
    content: '',
    tags: [
      ['p', recipientPubkey],
      ['relays', 'wss://relay.damus.io'],
      ['amount', String(amountMsats)]
    ],
    created_at: Math.floor(Date.now() / 1000)
  }
}
