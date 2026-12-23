import { renderComponent } from '../../../../../test-helpers/component-helpers.js'

const longText = 'This is a very long abstract that exceeds the default character limit. '.repeat(10).trim()
const shortText = 'A short abstract.'

describe('Read more component', () => {
  test('renders paragraphs from the text', () => {
    const text = 'First paragraph.\n\nSecond paragraph.'
    const document = renderComponent('read-more', { id: 'test', text })

    expect([...document.querySelectorAll('p.govuk-body')].map((paragraph) => paragraph.textContent)).toEqual(['First paragraph.', 'Second paragraph.'])
  })

  test('sets data-module attribute', () => {
    const document = renderComponent('read-more', { id: 'test', text: shortText })

    expect(document.querySelectorAll('[data-module="app-read-more"]')).toHaveLength(1)
  })

  test('sets character limit data attribute when provided', () => {
    const document = renderComponent('read-more', {
      id: 'test',
      text: longText,
      characterLimit: 200
    })

    expect(document.querySelector('[data-module="app-read-more"]').getAttribute('data-app-read-more-limit')).toBe('200')
  })

  test('omits character limit data attribute when not provided', () => {
    const document = renderComponent('read-more', { id: 'test', text: shortText })

    expect(document.querySelector('[data-module="app-read-more"]').hasAttribute('data-app-read-more-limit')).toBe(false)
  })

  test('renders content div with correct id', () => {
    const document = renderComponent('read-more', { id: 'summary', text: shortText })

    expect(document.querySelectorAll('#summary-content')).toHaveLength(1)
  })

  test('renders hidden toggle button', () => {
    const document = renderComponent('read-more', { id: 'test', text: shortText })

    const buttons = document.querySelectorAll('button')
    expect(buttons).toHaveLength(1)
    const [button] = buttons
    expect(button.getAttribute('type')).toBe('button')
    expect(button.hidden).toBe(true)
    expect(button.textContent.trim()).toBe('Show more')
  })

  test('button has accessible attributes', () => {
    const document = renderComponent('read-more', { id: 'test', text: shortText })

    const button = document.querySelector('button')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.getAttribute('aria-controls')).toBe('test-content')
  })

  test('button has link-button styling class', () => {
    const document = renderComponent('read-more', { id: 'test', text: shortText })

    const button = document.querySelector('button')
    expect(button.classList.contains('app-link-button')).toBe(true)
    expect(button.classList.contains('app-read-more__toggle')).toBe(true)
  })
})
