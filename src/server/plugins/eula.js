import { config } from '../../config/config.js'
import { hasAcceptedEula, legacyEulaCookieName } from '../eula/acceptance-cookie.js'

const exemptPaths = new Set([
  '/eula', '/cookies', '/privacy', '/accessibility-statement', '/health', '/favicon.ico'
])

export const eulaGate = {
  plugin: {
    name: 'eula-gate',
    register (server) {
      const cookieOptions = {
        encoding: 'none',
        isHttpOnly: true,
        isSecure: config.get('isProduction'),
        isSameSite: 'Lax',
        path: '/',
        clearInvalid: true,
        ignoreErrors: true
      }
      server.state(config.get('eula.cookieName'), cookieOptions)
      server.state(legacyEulaCookieName, cookieOptions)

      server.ext('onPostAuth', (request, h) => {
        const assetPath = config.get('assetPath')
        if (!request.auth.isAuthenticated || exemptPaths.has(request.path) ||
          request.path.startsWith('/auth/') ||
          request.path.startsWith(`${assetPath}/`) ||
          hasAcceptedEula(request, h)) {
          return h.continue
        }

        const returnUrl = encodeURIComponent(request.path + request.url.search)
        return h.redirect(`/eula?returnUrl=${returnUrl}`).takeover()
      })
    }
  }
}
