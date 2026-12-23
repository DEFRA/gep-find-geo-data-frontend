import { renderComponent } from '../../../../../test-helpers/component-helpers.js'

describe('Copy link component', () => {
  test('renders a hidden progressively enhanced copy button and status', () => {
    const document = renderComponent('copy-link', {
      id: 'copy-service-1',
      url: 'https://example.com/service',
      text: 'Copy service link'
    })

    const buttons = document.querySelectorAll('[data-module="app-copy-link"]')
    expect(buttons).toHaveLength(1)
    const [button] = buttons
    expect(button.getAttribute('type')).toBe('button')
    expect(button.hidden).toBe(true)
    expect(button.getAttribute('data-app-copy-url')).toBe('https://example.com/service')
    expect(button.getAttribute('aria-describedby')).toBe('copy-service-1-status')
    expect(button.textContent.trim()).toBe('Copy service link')
    expect(document.querySelector('#copy-service-1-status').getAttribute('aria-live')).toBe('polite')
  })

  test('renders a no-JS open link fallback', () => {
    const document = renderComponent('copy-link', {
      id: 'copy-service-1',
      url: 'https://example.com/service'
    })

    const link = document.querySelector('a.app-js-fallback')
    expect(link.getAttribute('href')).toBe('https://example.com/service')
    expect(link.hasAttribute('target')).toBe(false)
    expect(link.textContent.trim()).toBe('Open link')
  })

  test('defaults the button text', () => {
    const document = renderComponent('copy-link', {
      id: 'copy-service-1',
      url: 'https://example.com/service'
    })

    expect(document.querySelector('[data-module="app-copy-link"]').textContent.trim()).toBe('Copy link')
  })
})
