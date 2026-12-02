import { config } from '../../../config/config.js'

const cookieNamePolicy = config.get('cookieConsent.name')
const legacyCookieNamePolicy = 'gep-find-geo-data-frontend_policy'
const cookiePolicy = config.get('cookieConsent.policy')
const cookieConfig = config.get('cookieConsent.config')

function getCurrentPolicy (request, h) {
  const cookiesPolicy = request.state[cookieNamePolicy]

  if (isValidPolicy(cookiesPolicy)) {
    return cookiesPolicy
  }

  const legacyPolicy = request.state[legacyCookieNamePolicy]
  const policy = cookiesPolicy === undefined && isValidPolicy(legacyPolicy) && legacyPolicy.confirmed
    ? legacyPolicy
    : { confirmed: false, essential: true, analytics: false }

  savePolicy(request, h, policy)
  return policy
}

function isValidPolicy (policy) {
  return policy?.essential === true &&
    typeof policy.confirmed === 'boolean' &&
    typeof policy.analytics === 'boolean'
}

function savePolicy (request, h, cookiesPolicy) {
  h.state(cookieNamePolicy, cookiesPolicy, { ...cookiePolicy, ...cookieConfig })

  if (legacyCookieNamePolicy in request.state) {
    h.unstate(legacyCookieNamePolicy)
  }
}

function updatePolicy (request, h, analytics) {
  savePolicy(request, h, { confirmed: true, essential: true, analytics })

  if (!analytics) {
    removeAnalytics(request, h)
  }
}

function removeAnalytics (request, h) {
  const googleCookiesRegex = /^_ga$|^_ga_.*$|^_gid$|^_gat(?:_.*)?$|^_dc_gtm_.*$/

  for (const cookieName of Object.keys(request.state)) {
    if (googleCookiesRegex.test(cookieName)) {
      h.unstate(cookieName)
    }
  }
}

export { getCurrentPolicy, updatePolicy, removeAnalytics, legacyCookieNamePolicy }
