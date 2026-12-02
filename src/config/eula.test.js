describe('EULA environment configuration', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  test('defaults to one year', async () => {
    const { config } = await import('./config.js')
    expect(config.get('eula.expiryMonths')).toBe(12)
  })

  test('loads the duration and full licence URL from the environment', async () => {
    vi.stubEnv('EULA_COOKIE_EXPIRY_MONTHS', '6')
    vi.stubEnv('EULA_URL', 'https://example.com/eula')
    vi.resetModules()
    const { config } = await import('./config.js')
    expect(config.get('eula.expiryMonths')).toBe(6)
    expect(config.get('eula.url')).toBe('https://example.com/eula')
  })

  test.each(['0', '-1', '1.5', 'invalid', '3months'])('rejects invalid duration %s', async value => {
    vi.stubEnv('EULA_COOKIE_EXPIRY_MONTHS', value)
    vi.resetModules()
    await expect(import('./config.js')).rejects.toThrow('positive integer number of months')
  })

  test('rejects an invalid licence URL', async () => {
    vi.stubEnv('EULA_URL', 'not a url')
    vi.resetModules()
    await expect(import('./config.js')).rejects.toThrow('eula.url')
  })
})
