window.addEventListener('message', async (evt) => {
  if (evt.source !== window || !evt.data.__nostrZap) return
  const { id, type } = evt.data

  if (type === 'CHECK') {
    window.postMessage({ __nostrZap: true, id, type: 'CHECK_RESULT', hasNostr: !!window.nostr, hasWebln: !!window.webln }, '*')
    return
  }

  if (type === 'SIGN') {
    try {
      if (!window.nostr) throw new Error('no_nostr')
      const signed = await window.nostr.signEvent(evt.data.event)
      window.postMessage({ __nostrZap: true, id, type: 'SIGN_RESULT', signed }, '*')
    } catch (e) {
      window.postMessage({ __nostrZap: true, id, type: 'SIGN_RESULT', error: e.message }, '*')
    }
    return
  }

  if (type === 'PAY') {
    try {
      if (!window.webln) throw new Error('no_webln')
      await window.webln.enable()
      await window.webln.sendPayment(evt.data.invoice)
      window.postMessage({ __nostrZap: true, id, type: 'PAY_RESULT', success: true }, '*')
    } catch (e) {
      window.postMessage({ __nostrZap: true, id, type: 'PAY_RESULT', error: e.message }, '*')
    }
  }
})
