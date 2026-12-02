import Crumb from '@hapi/crumb'
import { config } from '../../config/config.js'

export const csrf = {
  plugin: Crumb,
  options: {
    // Validate cookie preferences and EULA acceptance submissions.
    skip: (request) => request.path.startsWith(config.get('assetPath')) ||
      (request.method !== 'get' && !['/cookies', '/eula'].includes(request.path)),
    cookieOptions: {
      isSecure: config.get('isProduction')
    }
  }
}
