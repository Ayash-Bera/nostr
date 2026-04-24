import { parseNip05, lud16ToHttpUrl } from './lib/nostr.js'

self.addEventListener('activate', e => e.waitUntil(self.registration.navigationPreload?.disable()))

const FS_PROJECT = 'YOUR_PROJECT_ID'
const FS_KEY = 'YOUR_API_KEY'
const CACHE_TTL = 86400000

// YouTube @handle → nostr.directory handle for creators whose handles differ across platforms.
// Firestore (PR 2) replaces this with a proper cross-platform mapping at scale.
const YOUTUBE_HANDLE_MAP = {
  'thejackmallersshow': 'jackmallers',
  'aantonop': 'aantonop'
}

async function getCached(handle) {
  const key = `lk_${handle}`
  const store = await chrome.storage.local.get(key)
  const entry = store[key]
  if (entry && Date.now() - entry.ts < CACHE_TTL) return { pubkey: entry.pubkey, lud16: entry.lud16 }
  return null
}

async function setCache(handle, data) {
  await chrome.storage.local.set({ [`lk_${handle}`]: { ...data, ts: Date.now() } })
}

async function fetchFromFirestore(handle) {
  const url = `https://firestore.googleapis.com/v1/projects/${FS_PROJECT}/databases/(default)/documents/handles/${encodeURIComponent(handle)}?key=${FS_KEY}`
  const res = await fetch(url).catch(() => null)
  if (!res?.ok) return null
  const doc = await res.json().catch(() => null)
  if (!doc || doc.error || !doc.fields) return null
  return {
    pubkey: doc.fields.pubkey?.stringValue ?? null,
    lud16: doc.fields.lud16?.stringValue ?? ''
  }
}

async function fetchPubkey(handle) {
  const res = await fetch(`https://nostr.directory/.well-known/nostr.json?name=${handle}`)
  if (!res.ok) return null
  const json = await res.json()
  return parseNip05(json, handle)
}

const RELAYS = ['wss://relay.primal.net', 'wss://nos.lol', 'wss://relay.damus.io']

function fetchKind0FromRelay(pubkey, relayUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(relayUrl)
    const timer = setTimeout(() => { ws.close(); reject(new Error('timeout')) }, 10000)

    ws.onopen = () => {
      ws.send(JSON.stringify(['REQ', 'k0', { kinds: [0], authors: [pubkey], limit: 1 }]))
    }

    ws.onmessage = (evt) => {
      let msg
      try { msg = JSON.parse(evt.data) } catch { return }
      if (msg[0] === 'EVENT' && msg[1] === 'k0' && msg[2].kind === 0) {
        clearTimeout(timer)
        ws.close()
        try { resolve(JSON.parse(msg[2].content)) } catch { reject(new Error('bad content json')) }
      }
      if (msg[0] === 'EOSE') {
        clearTimeout(timer)
        ws.close()
        reject(new Error('no kind-0 for pubkey'))
      }
    }

    ws.onerror = () => { clearTimeout(timer); ws.close(); reject(new Error('ws error')) }
  })
}

async function fetchKind0(pubkey) {
  for (const relay of RELAYS) {
    try {
      return await fetchKind0FromRelay(pubkey, relay)
    } catch {
      // try next relay
    }
  }
  throw new Error('all relays failed')
}

async function handleLookup(handle, platform) {
  const resolvedHandle = (platform === 'youtube' && YOUTUBE_HANDLE_MAP[handle]) || handle

  const cached = await getCached(resolvedHandle)
  if (cached) return cached

  const fsResult = await fetchFromFirestore(resolvedHandle)
  if (fsResult?.pubkey) {
    await setCache(resolvedHandle, fsResult)
    return fsResult
  }

  const pubkey = await fetchPubkey(resolvedHandle)
  if (!pubkey) return { error: 'not_found' }

  const metadata = await fetchKind0(pubkey).catch(() => null)
  if (!metadata?.lud16) return { error: 'no_lud16' }

  const result = { pubkey, lud16: metadata.lud16 }
  await setCache(resolvedHandle, result)
  return result
}

async function handleGetInvoice(lud16, amountMsats, signedEvent) {
  const lnurlUrl = lud16ToHttpUrl(lud16)
  if (!lnurlUrl) return { error: 'bad_lud16' }

  const payRes = await fetch(lnurlUrl)
  if (!payRes.ok) return { error: 'lnurl_fetch_failed' }
  const payData = await payRes.json()

  const callbackUrl = new URL(payData.callback)
  callbackUrl.searchParams.set('amount', String(amountMsats))
  callbackUrl.searchParams.set('nostr', JSON.stringify(signedEvent))

  const invoiceRes = await fetch(callbackUrl.toString())
  if (!invoiceRes.ok) return { error: 'invoice_fetch_failed' }
  const invoiceData = await invoiceRes.json()

  if (!invoiceData.pr) return { error: 'no_invoice' }
  return { invoice: invoiceData.pr }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'LOOKUP') {
    handleLookup(msg.handle, msg.platform)
      .then(sendResponse)
      .catch(() => sendResponse({ error: 'lookup_failed' }))
    return true
  }
  if (msg.type === 'GET_INVOICE') {
    handleGetInvoice(msg.lud16, msg.amountMsats, msg.signedEvent)
      .then(sendResponse)
      .catch(() => sendResponse({ error: 'invoice_failed' }))
    return true
  }
})
