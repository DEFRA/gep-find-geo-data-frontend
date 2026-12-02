import { addMonths } from 'date-fns'
import { config } from '../../config/config.js'
import { statusCodes } from '../common/constants/status-codes.js'

const errorMessage = 'Confirm that you accept the licence terms to continue'

function render (h, error = false, accepted = false) {
  return h.view('eula/index', {
    pageTitle: `${error ? 'Error: ' : ''}Before you continue`,
    eulaUrl: config.get('eula.url'),
    accepted,
    errorMessage: error ? errorMessage : null
  }).code(error ? statusCodes.badRequest : statusCodes.ok)
}

export const eulaGetController = {
  handler (request, h) {
    return render(h, false, request.state[config.get('eula.cookieName')] === 'accepted')
  }
}

export const eulaPostController = {
  handler (request, h) {
    if (request.payload?.acceptEula !== 'accepted') {
      return render(h, true)
    }

    const now = new Date()
    const ttl = addMonths(now, config.get('eula.expiryMonths')).getTime() - now.getTime()
    h.state(config.get('eula.cookieName'), 'accepted', { ttl })
    return h.redirect('/')
  }
}
