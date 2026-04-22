// Inject inpage.js into main world so window.nostr + window.webln are accessible
const _s = document.createElement('script')
_s.src = chrome.runtime.getURL('inpage.js')
;(document.head || document.documentElement).appendChild(_s)
_s.onload = () => _s.remove()

let _msgId = 0
function pageCall(type, data) {
  return new Promise((resolve) => {
    const id = ++_msgId
    function handler(evt) {
      if (evt.source !== window || !evt.data.__nostrZap || evt.data.id !== id) return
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
      ['relays', 'wss://relay.damus.io'],
      ['amount', String(amountMsats)]
    ],
    created_at: Math.floor(Date.now() / 1000)
  }
}

function injectZapButton(likeBtn, pubkey, lud16) {
  if (document.getElementById('nostr-zap-btn')) return

  const btn = document.createElement('button')
  btn.id = 'nostr-zap-btn'
  btn.textContent = '⚡ Zap'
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
    btn.textContent = '⚡ Signing...'

    try {
      const zapRequest = buildZapRequest(pubkey, amountMsats)
      const signResult = await pageCall('SIGN', { event: zapRequest })
      if (signResult.error) throw new Error(signResult.error)
      const signedEvent = signResult.signed

      btn.textContent = '⚡ Fetching invoice...'
      const response = await chrome.runtime.sendMessage({
        type: 'GET_INVOICE',
        lud16,
        amountMsats,
        signedEvent
      })

      if (response.error) { alert(`Could not fetch payment info: ${response.error}`); btn.textContent = '⚡ Zap'; btn.disabled = false; return }

      btn.textContent = '⚡ Paying...'
      const payResult = await pageCall('PAY', { invoice: response.invoice })
      if (payResult.error) throw new Error(payResult.error)

      btn.textContent = '⚡ Zapped!'
      setTimeout(() => { btn.textContent = '⚡ Zap'; btn.disabled = false }, 3000)
    } catch (err) {
      alert(`Zap failed: ${err.message}`)
      btn.textContent = '⚡ Zap'
      btn.disabled = false
    }
  })

  if (!likeBtn.parentNode) return
  likeBtn.parentNode.insertAdjacentElement('afterend', btn)
}

function tryInject() {
  const handle = window.location.pathname.split('/')[1]
  if (!handle) return

  const likeBtn = document.querySelector('[data-testid="like"]')
  if (!likeBtn) return

  chrome.runtime.sendMessage({ type: 'LOOKUP', handle }, (res) => {
    if (chrome.runtime.lastError) return
    if (!res || res.error) return
    injectZapButton(likeBtn, res.pubkey, res.lud16)
  })
}

const observer = new MutationObserver(() => {
  if (!document.getElementById('nostr-zap-btn')) tryInject()
})

observer.observe(document.body, { childList: true, subtree: true })
tryInject()
