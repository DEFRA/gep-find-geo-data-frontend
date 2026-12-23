import { config } from '../../config/config.js'
import { createServer } from '../server.js'
import { statusCodes } from '../common/constants/status-codes.js'
import { mockAuthCredentials, injectWithAcceptedEula } from '../common/test-helpers/auth.js'
import { parseHtml } from '../../../test-helpers/parse-html.js'

const guidanceUrl = config.get('guidanceUrl')

describe('#homeController', () => {
  let server
  let document
  let statusCode

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()

    const response = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/',
      auth: mockAuthCredentials
    })
    statusCode = response.statusCode
    document = parseHtml(response.result)
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  test('renders the hub page', () => {
    expect(statusCode).toBe(statusCodes.ok)
    expect(document.querySelector('title').textContent).toContain('Home | ATLAS - Defra Group')
    expect(document.querySelector('h1').textContent).toBe('Find and use Defra Group geospatial data')
  })

  test('links to the configured services', () => {
    const hrefs = [...document.querySelectorAll('main a')].map((link) => link.getAttribute('href'))

    expect(hrefs).toEqual(expect.arrayContaining([
      '/search',
      config.get('landModelViewerUrl'),
      config.get('landModelFeedbackUrl'),
      guidanceUrl,
      `mailto:${config.get('contactEmail')}`
    ]))
  })

  test('opens guidance in a new tab', () => {
    const guidance = document.querySelector(`main a[href="${guidanceUrl}"]`)

    expect(guidance.getAttribute('target')).toBe('_blank')
    expect(guidance.getAttribute('rel')).toBe('noreferrer noopener')
    expect(guidance.textContent).toContain('(opens in a new tab)')
  })
})
