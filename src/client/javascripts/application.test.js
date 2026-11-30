/**
 * @vitest-environment jsdom
 */
import { expect, test } from 'vitest'

test('initialises the service navigation', async () => {
  document.body.className = 'govuk-frontend-supported'
  document.body.innerHTML = `
    <section class="govuk-service-navigation" data-module="govuk-service-navigation">
      <nav>
        <button type="button" class="govuk-service-navigation__toggle govuk-js-service-navigation-toggle" aria-controls="navigation" hidden>Menu</button>
        <ul class="govuk-service-navigation__list" id="navigation"></ul>
      </nav>
    </section>
  `

  await import('./application.js')

  expect(document.querySelector('[data-module="govuk-service-navigation"]').hasAttribute('data-govuk-service-navigation-init')).toBe(true)
})
