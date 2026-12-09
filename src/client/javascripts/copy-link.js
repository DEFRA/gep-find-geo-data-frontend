const COPY_CONFIRMATION_MS = 3000

function initCopyLinks () {
  const writeText = globalThis.navigator?.clipboard?.writeText?.bind(globalThis.navigator.clipboard)
  if (!writeText) {
    return
  }

  /** @type {NodeListOf<HTMLButtonElement>} */
  const links = document.querySelectorAll('[data-module="app-copy-link"]')

  for (const link of links) {
    const label = link.textContent
    const statusId = link.getAttribute('aria-describedby')
    const status = statusId ? document.getElementById(statusId) : null
    let resetTimer

    /** @param {string} text */
    const setStatus = (text) => {
      if (status) {
        status.textContent = text
      }
    }

    const reset = () => {
      clearTimeout(resetTimer)
      link.textContent = label
      setStatus('')
    }

    link.removeAttribute('hidden')

    link.addEventListener('click', async (e) => {
      e.preventDefault()
      reset()

      try {
        await writeText(link.dataset.appCopyUrl)
        link.textContent = 'Copied'
        setStatus('Link copied')
        resetTimer = setTimeout(reset, COPY_CONFIRMATION_MS)
      } catch {
        setStatus('Unable to copy link')
      }
    })
  }
}

export { initCopyLinks }
