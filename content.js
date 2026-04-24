let _msgId = 0
function pageCall(type, data) {
  return new Promise((resolve) => {
    const id = ++_msgId
    const responseType = type + '_RESULT'
    function handler(evt) {
      if (evt.source !== window || !evt.data.__nostrZap || evt.data.id !== id) return
      if (evt.data.type !== responseType) return
      window.removeEventListener('message', handler)
      resolve(evt.data)
    }
    window.addEventListener('message', handler)
    window.postMessage({ __nostrZap: true, id, type, ...data }, '*')
  })
}

function buildZapRequest(recipientPubkey, amountMsats) {
  return {
    kind: 9734,
    content: '',
    tags: [
      ['p', recipientPubkey],
      ['relays', 'wss://relay.primal.net', 'wss://nos.lol', 'wss://relay.damus.io'],
      ['amount', String(amountMsats)]
    ],
    created_at: Math.floor(Date.now() / 1000)
  }
}

const twitterAdapter = {
  matchHost: (h) => h === 'x.com' || h === 'twitter.com',
  extractHandle: () => window.location.pathname.split('/')[1] || null,
  getAnchor: () => document.querySelector('[data-testid="like"]'),
  insert: (anchor, btn) => { if (anchor.parentNode) anchor.parentNode.insertAdjacentElement('afterend', btn) }
}

const youtubeAdapter = {
  matchHost: (h) => h === 'www.youtube.com',
  extractHandle: () => {
    const path = window.location.pathname
    if (path.startsWith('/@')) return path.slice(2).split('/')[0]
    const link = document.querySelector('ytd-video-owner-renderer a[href*="/@"]')
    if (!link) return null
    const m = link.getAttribute('href').match(/@([^/?&]+)/)
    return m ? m[1] : null
  },
  getAnchor: () =>
    document.querySelector('like-button-view-model button') ||
    document.querySelector('#segmented-like-button button') ||
    document.querySelector('#subscribe-button'),
  insert: (anchor, btn) => {
    // #subscribe-button is a container div — insert after it directly
    // like-button-view-model button is the actual button — insert after its parent
    const target = anchor.id === 'subscribe-button' ? anchor : anchor.parentNode
    if (target) target.insertAdjacentElement('afterend', btn)
  }
}

function getAdapter() {
  const host = window.location.hostname
  if (twitterAdapter.matchHost(host)) return twitterAdapter
  if (youtubeAdapter.matchHost(host)) return youtubeAdapter
  return null
}

function injectZapButton(anchor, pubkey, lud16, adapter) {
  if (document.getElementById('nostr-zap-btn')) return

  const btn = document.createElement('button')
  btn.id = 'nostr-zap-btn'
  btn.textContent = 'Zap'
  btn.title = 'Send a Lightning zap via Nostr'

  btn.addEventListener('click', async () => {
    const check = await pageCall('CHECK')
    if (!check.hasNostr || !check.hasWebln) { alert('Install Alby wallet to zap'); return }

    const input = prompt('Zap amount in sats (default 1000):', '1000')
    if (input === null) return
    const sats = parseInt(input, 10)
    if (isNaN(sats) || sats <= 0) { alert('Invalid amount'); return }
    const amountMsats = sats * 1000

    btn.disabled = true
    btn.textContent = 'Signing...'

    try {
      const zapRequest = buildZapRequest(pubkey, amountMsats)
      const signResult = await pageCall('SIGN', { event: zapRequest })
      if (signResult.error) throw new Error(signResult.error)
      const signedEvent = signResult.signed

      btn.textContent = 'Fetching invoice...'
      if (!chrome.runtime?.id) { alert('Extension reloaded — refresh this page'); btn.textContent = 'Zap'; btn.disabled = false; return }
      const response = await chrome.runtime.sendMessage({
        type: 'GET_INVOICE',
        lud16,
        amountMsats,
        signedEvent
      })

      if (response.error) { alert(`Could not fetch payment info: ${response.error}`); btn.textContent = 'Zap'; btn.disabled = false; return }

      btn.textContent = 'Paying...'
      const payResult = await pageCall('PAY', { invoice: response.invoice })
      if (payResult.error) throw new Error(payResult.error)

      btn.textContent = 'Zapped!'
      setTimeout(() => { btn.textContent = 'Zap'; btn.disabled = false }, 3000)
    } catch (err) {
      alert(`Zap failed: ${err.message}`)
      btn.textContent = 'Zap'
      btn.disabled = false
    }
  })

  adapter.insert(anchor, btn)
}

function tryInject() {
  const adapter = getAdapter()
  if (!adapter) return

  const handle = adapter.extractHandle()
  if (!handle) return

  const anchor = adapter.getAnchor()
  if (!anchor) return

  if (document.getElementById('nostr-zap-btn')) return

  const platform = youtubeAdapter.matchHost(window.location.hostname) ? 'youtube' : 'twitter'
  chrome.runtime.sendMessage({ type: 'LOOKUP', handle, platform }, (res) => {
    if (chrome.runtime.lastError) return
    if (!res || res.error) return
    const anchor2 = adapter.getAnchor()
    if (!anchor2) return
    injectZapButton(anchor2, res.pubkey, res.lud16, adapter)
  })
}

const observer = new MutationObserver(() => {
  if (!chrome.runtime?.id) { observer.disconnect(); return }
  if (!document.getElementById('nostr-zap-btn')) tryInject()
})

observer.observe(document.body, { childList: true, subtree: true })
tryInject()

if (window.location.hostname === 'www.youtube.com') {
  window.addEventListener('yt-navigate-finish', () => {
    const existing = document.getElementById('nostr-zap-btn')
    if (existing) existing.remove()
    setTimeout(tryInject, 500)
  })
}
