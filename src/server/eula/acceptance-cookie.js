import { addMonths } from 'date-fns'
import { config } from '../../config/config.js'

export const legacyEulaCookieName = 'search_find_eula'

export function hasAcceptedEula (request, h) {
  const acceptance = request.state[config.get('eula.cookieName')]
  if (acceptance === undefined && request.state[legacyEulaCookieName] === 'accepted') {
    saveEulaAcceptance(request, h)
    return true
  }

  return acceptance === 'accepted'
}

export function saveEulaAcceptance (request, h) {
  const now = new Date()
  const ttl = addMonths(now, config.get('eula.expiryMonths')).getTime() - now.getTime()
  h.state(config.get('eula.cookieName'), 'accepted', { ttl })
  if (legacyEulaCookieName in request.state) {
    h.unstate(legacyEulaCookieName)
  }
}
