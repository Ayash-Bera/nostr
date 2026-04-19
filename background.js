import { parseNip05, lud16ToHttpUrl } from './lib/nostr.js'

async function fetchPubkey(handle) {
  const res = await fetch(`https://nostr.directory/.well-known/nostr.json?name=${handle}`)
  if (!res.ok) return null
  const json = await res.json()
  return parseNip05(json, handle)
}

function fetchKind0(pubkey) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('wss://relay.damus.io')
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

async function handleLookup(handle) {
  const pubkey = await fetchPubkey(handle)
  if (!pubkey) return { error: 'not_found' }

  const metadata = await fetchKind0(pubkey)
  if (!metadata.lud16) return { error: 'no_lud16' }

  return { pubkey, lud16: metadata.lud16 }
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
    handleLookup(msg.handle)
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
