import { Readable } from 'node:stream'
import Boom from '@hapi/boom'
import { vi } from 'vitest'

import { createServer } from '../server.js'
import { statusCodes } from '../common/constants/status-codes.js'
import { mockAuthCredentials, injectWithAcceptedEula } from '../common/test-helpers/auth.js'
import { parseHtml } from '../../../test-helpers/parse-html.js'

const { mockGetRecord, mockOpenDatasetFile, mockOpenLandModelFile, mockGetDatasetFileSizes } = vi.hoisted(() => ({
  mockGetRecord: vi.fn(),
  mockOpenDatasetFile: vi.fn(),
  mockOpenLandModelFile: vi.fn(),
  mockGetDatasetFileSizes: vi.fn()
}))

vi.mock('../common/services/geonetwork/client.js', () => ({
  getRecord: mockGetRecord
}))

vi.mock('../common/services/dash/client.js', () => ({
  openDatasetFile: mockOpenDatasetFile,
  openLandModelFile: mockOpenLandModelFile,
  getDatasetFileSizes: mockGetDatasetFileSizes
}))

function exampleRecord (overrides = {}) {
  return {
    id: '92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
    title: 'Flood Extents',
    abstract: 'Recorded flood extents for England.',
    dataType: 'Vector',
    accessLevel: 'Open data',
    updateFrequency: 'Monthly',
    categories: ['Environment'],
    keywords: ['Habitats and biotopes', 'landscape', 'Habitats', 'Natural England', 'Open Data', 'ecology'],
    owner: 'Environment Agency',
    updatedAt: '2026-04-10T00:00:00Z',
    ...overrides
  }
}

function storedFile (body, overrides = {}) {
  const bytes = Buffer.from(body)
  return {
    contentType: 'text/csv',
    contentLength: bytes.length,
    etag: '"0x8DC1A2B3C4D5E6F"',
    lastModified: new Date('2026-01-02T03:04:05Z'),
    fileName: 'data.csv',
    stream: vi.fn(async (offset = 0, count = bytes.length - offset) => Readable.from([bytes.subarray(offset, offset + count)], { objectMode: false })),
    ...overrides
  }
}

describe('#datasetController', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  beforeEach(() => {
    mockGetRecord.mockReset()
    mockGetDatasetFileSizes.mockReset()
    mockGetDatasetFileSizes.mockResolvedValue(new Map())
  })

  test('forwards the id from the URL to the client', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord())

    await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(mockGetRecord).toHaveBeenCalledWith('92b43165-0dd0-4e69-a712-1e49bb5aa0d0')
  })

  test('renders the record title in the heading and page title', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord())

    const { result, statusCode } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toMatch(/<h1[^>]*>\s*Flood Extents\s*<\/h1>/)
    expect(result).toMatch(/<title>[^<]*Flood Extents[^<]*<\/title>/)
  })

  test('renders a view on map button', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord())

    const { result } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(result).toMatch(
      /<a href="http:\/\/localhost:3002\/\?dataset=92b43165-0dd0-4e69-a712-1e49bb5aa0d0"[^>]*govuk-button--secondary[^>]*>\s*View on map\s*<\/a>/
    )
  })

  test('links to the map from the data access section', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord())

    const { result } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(result).toContain('Data access')
    expect(result).toMatch(
      /<a href="http:\/\/localhost:3002\/\?dataset=92b43165-0dd0-4e69-a712-1e49bb5aa0d0" class="govuk-link">View this data on a map<\/a>/
    )
  })

  test('hides map links for reference datasets', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord({
      catalogueCategories: ['referenceDatasets'],
      links: [{ url: 'https://example.com/data.zip', name: 'data.zip', description: '' }]
    }))

    const { result } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(result).toContain('Data access')
    expect(result).not.toContain('View on map')
    expect(result).not.toContain('View this data on a map')
  })

  test('omits Data access when there is nothing to show', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord({ catalogueCategories: ['referenceDatasets'], links: [] }))

    const { result } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(result).not.toContain('Data access')
  })

  test('renders service and download links from the dataset view model', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord({
      links: [
        { url: 'https://example.com/service/wms', name: 'WMS service', description: '' },
        { url: 'https://example.com/files/flood-extents.zip', name: 'Flood extents', description: '' }
      ]
    }))

    const { result, statusCode } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toContain('More about this data')
    expect(result).toContain('Download this data')
    expect(result).toContain('href="https://example.com/service/wms"')
    expect(result).toContain('ZIP')
  })

  test('encodes file names in download links', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord({
      links: [{ url: 'https://example.com/files/report.zip', name: 'report #1?.zip', description: '' }]
    }))

    const { result } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(result).toContain('href="download/92b43165-0dd0-4e69-a712-1e49bb5aa0d0/report%20%231%3F.zip"')
  })

  test('shows file sizes in the download table', async () => {
    const record = exampleRecord({
      links: [
        { url: 'https://example.com/files/flood.gpkg.zip', name: 'flood.gpkg.zip', description: '' },
        { url: 'https://example.com/files/flood.shp.zip', name: 'flood.shp.zip', description: '' }
      ]
    })
    mockGetRecord.mockResolvedValue(record)
    mockGetDatasetFileSizes.mockResolvedValue(new Map([['flood.gpkg.zip', 592_445_440]]))

    const { result } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })
    const document = parseHtml(result)

    expect(server.datasetFileSizes).toBeDefined()
    expect(mockGetDatasetFileSizes).toHaveBeenCalledWith(record, server.datasetFileSizes)
    expect(document.querySelector('thead th:nth-child(3)').textContent).toBe('Size')
    expect([...document.querySelectorAll('tbody td:nth-child(3)')].map((cell) => cell.textContent)).toEqual(['565 MB', 'Not available'])
    const downloadTexts = [...document.querySelectorAll('a[download]')].map((link) => link.textContent)
    expect(downloadTexts.at(0)).toBe('Download flood.gpkg.zip (565 MB)')
    expect(downloadTexts.at(-1)).toBe('Download flood.shp.zip')
  })

  test('hides download links for restricted download datasets', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord({
      catalogueCategories: ['restrictedDownloadDatasets'],
      links: [{ url: 'https://example.com/data.zip', name: 'data.zip', description: '' }]
    }))

    const { result } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(result).toContain('Data access')
    expect(result).toContain('View on map')
    expect(result).toContain('View this data on a map')
    expect(result).not.toContain('Download this data')
    expect(mockGetDatasetFileSizes).not.toHaveBeenCalled()
  })

  test('renders category and keyword links as search filters', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord())

    const { result, statusCode } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toContain('href="/search?category=Environment"')
    expect(result).toContain('>Environment</a>')
    expect(result).toContain('href="/search?keyword=Habitats+and+biotopes"')
    expect(result).toContain('href="/search?keyword=landscape"')
  })

  test('renders the licence link to open in a new tab', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord({
      licence: { text: 'Ordnance Survey Licensing Agreement', link: 'https://example.com/licence' }
    }))

    const { result, statusCode } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toContain('href="https://example.com/licence" target="_blank" rel="noreferrer noopener"')
    expect(result).toContain('Ordnance Survey Licensing Agreement (opens in new tab)')
  })

  test('renders use limitation anchors and URLs as links', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord({
      useLimitation: [
        { text: 'Licence terms apply', link: 'https://example.com/licence' },
        { text: 'Cite <b>this</b> https://doi.org/10.5285/abc', link: null },
        { text: 'Terms at https://example.com/terms', link: 'https://example.com/terms-page' }
      ]
    }))

    const { result, statusCode } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toContain('<a class="govuk-link" href="https://example.com/licence">Licence terms apply</a>')
    expect(result).toContain('Cite &lt;b&gt;this&lt;/b&gt; <a class="govuk-link" href="https://doi.org/10.5285/abc">https://doi.org/10.5285/abc</a>')
    expect(result).toContain('<a class="govuk-link" href="https://example.com/terms-page">Terms at https://example.com/terms</a>')
    expect(result).not.toContain('href="https://example.com/terms"')
  })

  test('does not render metadata links with unsafe URL schemes', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord({
      links: [
        { url: 'https://example.com/service/wms', name: 'WMS service', description: '' },
        { url: 'javascript:alert(1)', name: 'Unsafe script', description: '' },
        { url: 'data:text/html,<script>alert(1)</script>', name: 'Unsafe data', description: '' }
      ]
    }))

    const { result, statusCode } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).not.toContain('javascript:alert(1)')
    expect(result).not.toContain('data:text/html')
    expect(result).not.toContain('Unsafe script')
    expect(result).not.toContain('Unsafe data')
  })

  test('renders unsafe coordinate reference system URLs as text only', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord({
      coordinateReferenceSystem: 'javascript:alert(1)'
    }))

    const { result, statusCode } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toContain('javascript:alert(1)')
    expect(result).not.toContain('href="javascript:alert(1)"')
  })

  test('renders resolution below Contact publisher with a separator', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord({
      contactPoint: 'publisher@example.gov.uk',
      resolution: { scaleDenominators: [250000], distances: ['2 urn:ogc:def:uom:EPSG::9001'] }
    }))

    const { result } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    const document = parseHtml(result)
    const headings = [...document.querySelectorAll('.app-dataset-sidebar h2')]
    const index = headings.findIndex((heading) => heading.textContent === 'Resolution')
    expect(headings[index - 1].textContent).toBe('Contact publisher')

    const value = headings[index].nextElementSibling
    expect(value.matches('p.govuk-body')).toBe(true)
    expect(value.textContent).toBe('1:250,000, 2m')
    expect(value.nextElementSibling.matches('hr.govuk-section-break--visible')).toBe(true)
  })

  test('omits Resolution when no value is supplied', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord({ resolution: null }))

    const { result } = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(result).not.toContain('>Resolution</h2>')
  })

  test('returns 404 when the record is missing', async () => {
    mockGetRecord.mockResolvedValue(null)

    const response = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(response.statusCode).toBe(statusCodes.notFound)
    expect(response.result).toContain('Page not found')
  })

  test('returns 404 when the id is not a uuid', async () => {
    const response = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/not-a-uuid',
      auth: mockAuthCredentials
    })

    expect(response.statusCode).toBe(statusCodes.notFound)
    expect(response.result).toContain('Page not found')
    expect(mockGetRecord).not.toHaveBeenCalled()
  })

  test('returns 500 when the client throws', async () => {
    mockGetRecord.mockRejectedValueOnce(new Error('GeoNetwork unavailable'))

    const response = await injectWithAcceptedEula(server, {
      method: 'GET',
      url: '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0',
      auth: mockAuthCredentials
    })

    expect(response.statusCode).toBe(statusCodes.internalServerError)
  })
})

describe('#downloadController', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  const download = (headers = {}, method = 'GET') => injectWithAcceptedEula(server, {
    method,
    url: '/dataset/download/92b43165-0dd0-4e69-a712-1e49bb5aa0d0/data.csv',
    headers,
    auth: mockAuthCredentials
  })

  test('streams the whole file with resume headers', async () => {
    const file = storedFile('a,b\n1,2')
    mockOpenDatasetFile.mockResolvedValue(file)

    const response = await download()

    expect(mockOpenDatasetFile).toHaveBeenCalledWith('92b43165-0dd0-4e69-a712-1e49bb5aa0d0', 'data.csv')
    expect(file.stream).toHaveBeenCalledWith()
    expect(response.statusCode).toBe(statusCodes.ok)
    expect(response.headers).toMatchObject({
      'content-length': 7,
      'accept-ranges': 'bytes',
      etag: '"0x8DC1A2B3C4D5E6F"',
      'last-modified': 'Fri, 02 Jan 2026 03:04:05 GMT'
    })
    expect(response.payload).toBe('a,b\n1,2')
  })

  test.each([
    ['bytes=2-', 2, 6],
    ['bytes=2-3', 2, 3],
    ['bytes=2-99', 2, 6],
    ['bytes=-2', 5, 6]
  ])('reads %s from storage', async (range, start, end) => {
    const file = storedFile('a,b\n1,2')
    mockOpenDatasetFile.mockResolvedValue(file)

    const response = await download({ range, 'if-range': '"0x8DC1A2B3C4D5E6F"' })

    expect(file.stream).toHaveBeenCalledWith(start, end - start + 1)
    expect(response.statusCode).toBe(statusCodes.partialContent)
    expect(response.headers['content-range']).toBe(`bytes ${start}-${end}/7`)
    expect(response.headers['content-length']).toBe(end - start + 1)
    expect(response.payload).toBe('a,b\n1,2'.slice(start, end + 1))
  })

  test.each([
    ['a stale If-Range', { range: 'bytes=2-', 'if-range': '"0x8DB9F8E7D6C5B4A"' }],
    ['a gzipped If-Range', { range: 'bytes=2-', 'if-range': '"0x8DC1A2B3C4D5E6F-gzip"' }],
    ['multiple ranges', { range: 'bytes=0-1,3-4' }]
  ])('sends the whole file for %s', async (_name, headers) => {
    const file = storedFile('a,b\n1,2')
    mockOpenDatasetFile.mockResolvedValue(file)

    const response = await download(headers)

    expect(file.stream).toHaveBeenCalledWith()
    expect(response.statusCode).toBe(statusCodes.ok)
    expect(response.payload).toBe('a,b\n1,2')
  })

  test.each([
    ['a,b\n1,2', 'bytes=7-', 'bytes */7'],
    ['a,b\n1,2', 'bytes=-0', 'bytes */7'],
    ['a,b\n1,2', 'bytes=3-1', 'bytes */7'],
    ['', 'bytes=0-', 'bytes */0']
  ])('rejects %j %s as unsatisfiable', async (body, range, contentRange) => {
    const file = storedFile(body)
    mockOpenDatasetFile.mockResolvedValue(file)

    const response = await download({ range })

    expect(file.stream).not.toHaveBeenCalled()
    expect(response.statusCode).toBe(statusCodes.rangeNotSatisfiable)
    expect(response.headers['content-range']).toBe(contentRange)
  })

  test.each([
    ['text/csv', 'data.csv'],
    ['application/octet-stream', 'data.csv']
  ])('gzips %s %s', async (contentType, fileName) => {
    mockOpenDatasetFile.mockResolvedValue(storedFile('a,b\n'.repeat(1000), { contentType, fileName }))

    const response = await download({ 'accept-encoding': 'gzip' })

    expect(response.headers['content-encoding']).toBe('gzip')
    expect(response.headers['content-length']).toBeUndefined()
    expect(response.headers.etag).toBe('"0x8DC1A2B3C4D5E6F-gzip"')
  })

  test('answers HEAD without reading the file', async () => {
    const file = storedFile('a,b\n1,2')
    mockOpenDatasetFile.mockResolvedValue(file)

    const response = await download({ range: 'bytes=2-' }, 'HEAD')

    expect(file.stream).not.toHaveBeenCalled()
    expect(response.statusCode).toBe(statusCodes.ok)
    expect(response.headers['content-length']).toBe(7)
  })

  test('sends an empty file as a download', async () => {
    mockOpenDatasetFile.mockResolvedValue(storedFile(''))

    const response = await download()

    expect(response.statusCode).toBe(statusCodes.ok)
    expect(response.payload).toBe('')
  })

  test('keeps the plain ETag on a partial response', async () => {
    mockOpenDatasetFile.mockResolvedValue(storedFile('a,b\n'.repeat(1000)))

    const response = await download({ range: 'bytes=2-', 'accept-encoding': 'gzip' })

    expect(response.statusCode).toBe(statusCodes.partialContent)
    expect(response.headers.etag).toBe('"0x8DC1A2B3C4D5E6F"')
  })

  test('sends untyped binary files uncompressed', async () => {
    const body = 'a,b\n'.repeat(1000)
    mockOpenDatasetFile.mockResolvedValue(storedFile(body, { contentType: 'application/octet-stream', fileName: 'grid.gpkg' }))

    const response = await download({ 'accept-encoding': 'gzip' })

    expect(response.headers['content-encoding']).toBeUndefined()
    expect(response.headers['content-length']).toBe(body.length)
    expect(response.payload).toBe(body)
  })

  test('encodes the downloaded file name', async () => {
    mockOpenDatasetFile.mockResolvedValue(storedFile('a,b', { fileName: 'flood extents €.csv' }))

    const response = await download()

    expect(response.statusCode).toBe(statusCodes.ok)
    expect(response.headers['content-disposition']).toBe("attachment; filename*=UTF-8''flood%20extents%20%E2%82%AC.csv")
  })
})

describe('#land model download', () => {
  const datasetUrl = '/dataset/92b43165-0dd0-4e69-a712-1e49bb5aa0d0'
  const downloadUrl = `${datasetUrl}/land-model-download`
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  const gridRecord = (overrides = {}) => exampleRecord({
    catalogueCategories: ['landModelGrids'],
    links: [{ url: 'https://example.com/data.zip', name: 'data.zip', description: '' }],
    ...overrides
  })

  beforeEach(() => {
    mockGetRecord.mockReset()
    mockGetRecord.mockResolvedValue(gridRecord())
    mockOpenLandModelFile.mockReset()
    mockGetDatasetFileSizes.mockReset()
  })

  const get = (url, headers = {}) => injectWithAcceptedEula(server, { method: 'GET', url, headers, auth: mockAuthCredentials })

  const cookieFrom = (response) => response.headers['set-cookie'].map((value) => value.split(';')[0]).join('; ')

  const followRedirect = (response) => get(response.headers.location.split('#')[0], { cookie: cookieFrom(response) })

  const formGroup = (document, id) => document.getElementById(id).closest('.govuk-form-group')

  test('replaces the file table with the land model form', async () => {
    const { result } = await get(datasetUrl)
    const document = parseHtml(result)

    expect(document.querySelectorAll('table a[download]')).toHaveLength(0)
    expect(mockGetDatasetFileSizes).not.toHaveBeenCalled()
    expect(document.querySelector('form#land-model-download').getAttribute('action')).toBe(downloadUrl)
    expect(document.querySelector('#land-model-download button[data-prevent-double-click="true"]').textContent.trim()).toBe('Download')
    expect(document.querySelector('#land-model-options .govuk-inset-text').classList.contains('app-js-fallback')).toBe(true)
  })

  test('nests the questions that apply under the grid size', async () => {
    const { result } = await get(`${datasetUrl}?gridSize=10m&area=NY`)
    const document = parseHtml(result)
    const inset = document.querySelector('#land-model-options .govuk-inset-text')

    expect(formGroup(document, 'land-model-area-select').classList.contains('app-js-fallback')).toBe(false)
    expect(formGroup(document, 'land-model-format-select').classList.contains('app-js-fallback')).toBe(false)
    expect(inset.querySelector('p.app-js-only').textContent).toContain('dominant values')
    expect(inset.querySelectorAll('#land-model-area-select')).toHaveLength(1)
    expect(inset.querySelectorAll('#land-model-format-select')).toHaveLength(1)
  })

  test.each([
    ['gridSize=1km', 'land-model-area-select', 'This grid size comes as one file covering all of England.'],
    ['gridSize=10m&area=all', 'land-model-format-select', 'Format: Cloud Optimised GeoTIFF']
  ])('shows the implied answer as text for %s', async (query, id, text) => {
    const { result } = await get(`${datasetUrl}?${query}`)
    const document = parseHtml(result)

    const inset = document.querySelector('#land-model-options .govuk-inset-text')

    expect(formGroup(document, id).classList.contains('app-js-fallback')).toBe(true)
    expect(inset.classList.contains('app-js-fallback')).toBe(false)
    expect([...inset.querySelectorAll('p.app-js-only')].some((paragraph) => paragraph.textContent.includes(text))).toBe(true)
  })

  test('warns about large files under the area question', async () => {
    const { result } = await get(`${datasetUrl}?gridSize=100m&area=all&format=gpkg`)
    const document = parseHtml(result)
    const partials = [...document.querySelectorAll('#land-model-options .govuk-inset-text > [data-app-partial]')].map((partial) => partial.id)

    expect(partials).toEqual(['land-model-area', 'land-model-warning', 'land-model-format'])
    expect(document.querySelector('#land-model-warning .govuk-warning-text').textContent).toContain('about 41GB')
  })

  test('features skip the grid size question', async () => {
    mockGetRecord.mockResolvedValue(exampleRecord({ catalogueCategories: ['landModelParcels'] }))

    const { result } = await get(`${datasetUrl}?area=NY&format=parquet`)
    const document = parseHtml(result)

    expect(document.querySelectorAll('#land-model-grid-size-select')).toHaveLength(0)
    expect(document.querySelectorAll('#land-model-options .govuk-inset-text')).toHaveLength(0)
    expect(document.querySelector('#land-model-format-select option[selected]').value).toBe('parquet')
  })

  test('hides the form for restricted download datasets', async () => {
    mockGetRecord.mockResolvedValue(gridRecord({ catalogueCategories: ['landModelGrids', 'restrictedDownloadDatasets'] }))

    const { statusCode, result } = await get(datasetUrl)

    expect(statusCode).toBe(statusCodes.ok)
    expect(parseHtml(result).querySelectorAll('#land-model-download')).toHaveLength(0)
  })

  test('returns partials for JSON requests', async () => {
    const { result, headers } = await get(`${datasetUrl}?gridSize=1km&format=gpkg`, { accept: 'application/json' })

    expect(headers['content-type']).toContain('application/json')
    expect(result.url).toBe(`${datasetUrl}?gridSize=1km&format=gpkg`)
    expect(Object.keys(result.partials)).toEqual([
      'land-model-grid-size',
      'land-model-options',
      'land-model-area',
      'land-model-warning',
      'land-model-format',
      'land-model-details'
    ])
    expect(result.partials['land-model-grid-size']).toContain('<option value="1km" selected>')
    expect(result.partials['land-model-options']).toContain('id="land-model-area"')
    expect(result.partials['land-model-area']).toContain('This grid size comes as one file covering all of England.')
    expect(result.partials['land-model-details']).toContain('Grid squares of 1 kilometre by 1 kilometre, covering all of England')
  })

  test('streams the whole selected file', async () => {
    mockOpenLandModelFile.mockResolvedValue(storedFile('gpkg bytes', { contentType: 'application/octet-stream', fileName: 'grid-10m.gpkg' }))

    const response = await get(`${downloadUrl}?gridSize=10m&area=NY&format=gpkg`)

    expect(mockOpenLandModelFile).toHaveBeenCalledWith('grid/NY/grid-10m.gpkg')
    expect(response.statusCode).toBe(statusCodes.ok)
    expect(response.headers['content-length']).toBe(10)
    expect(response.headers['accept-ranges']).toBe('bytes')
    expect(response.headers['content-type']).toBe('application/geopackage+sqlite3')
    expect(response.headers['content-disposition']).toBe("attachment; filename*=UTF-8''grid-10m-NY.gpkg")
    expect(response.payload).toBe('gpkg bytes')
  })

  test('resumes the selected file', async () => {
    mockOpenLandModelFile.mockResolvedValue(storedFile('gpkg bytes', { fileName: 'grid-10m.gpkg' }))

    const response = await get(`${downloadUrl}?gridSize=10m&area=NY&format=gpkg`, { range: 'bytes=5-', 'if-range': '"0x8DC1A2B3C4D5E6F"' })

    expect(response.statusCode).toBe(statusCodes.partialContent)
    expect(response.headers['content-range']).toBe('bytes 5-9/10')
    expect(response.payload).toBe('bytes')
  })

  test('redirects with an error for a format not offered', async () => {
    const response = await get(`${downloadUrl}?gridSize=10m&area=all&format=gpkg`)

    expect(response.statusCode).toBe(statusCodes.found)
    expect(mockOpenLandModelFile).not.toHaveBeenCalled()
    expect(response.headers.location).toBe(`${datasetUrl}?gridSize=10m&area=all&format=cog#land-model-error-summary`)

    const document = parseHtml((await followRedirect(response)).result)
    expect(document.querySelector('#land-model-format-select-error').textContent).toContain('Format must be Cloud Optimised GeoTIFF for the 10 metre grid in all of England')
    expect([...document.querySelectorAll('#land-model-format-select option')].map((option) => option.value)).toEqual(['', 'cog'])
    expect(document.querySelectorAll('#land-model-format-select option[selected]')).toHaveLength(0)
  })

  test('redirects with an error for a missing area', async () => {
    const response = await get(`${downloadUrl}?gridSize=10m`)

    expect(response.statusCode).toBe(statusCodes.found)
    expect(response.headers.location).toBe(`${datasetUrl}?gridSize=10m#land-model-error-summary`)
    expect(mockOpenLandModelFile).not.toHaveBeenCalled()

    const page = await followRedirect(response)
    const document = parseHtml(page.result)

    expect(document.querySelector('title').textContent).toMatch(/^\s*Error: Flood Extents/)
    expect(document.querySelector('.app-dataset-data > #land-model-error-summary a[href="#land-model-area-select"]').textContent).toBe('Select an area')
    expect(document.querySelector('#land-model-area-select-error').textContent).toContain('Select an area')
    expect(document.querySelector('#land-model-grid-size-select option[selected]').value).toBe('10m')
  })

  test('shows errors only once', async () => {
    const page = await followRedirect(await get(`${downloadUrl}?gridSize=10m`))
    expect(parseHtml(page.result).querySelectorAll('.govuk-error-summary')).toHaveLength(1)

    const again = await get(`${datasetUrl}?gridSize=10m`, { cookie: cookieFrom(page) })
    expect(parseHtml(again.result).querySelectorAll('.govuk-error-summary')).toHaveLength(0)
  })

  test('keeps errors with their dataset', async () => {
    const otherId = 'f425f1e1-fc18-4b5a-88d8-76934125627c'
    const response = await get(`${downloadUrl}?gridSize=10m`)

    mockGetRecord.mockResolvedValueOnce(gridRecord({ id: otherId }))
    const other = await get(`/dataset/${otherId}`, { cookie: cookieFrom(response) })
    expect(parseHtml(other.result).querySelectorAll('.govuk-error-summary')).toHaveLength(0)

    const document = parseHtml((await followRedirect(response)).result)
    expect(document.querySelector('.govuk-error-summary').textContent).toContain('Select an area')
  })

  test('reports an area with no data', async () => {
    mockOpenLandModelFile.mockRejectedValue(Boom.notFound())

    const response = await get(`${downloadUrl}?gridSize=100m&area=SV&format=parquet`)

    expect(response.headers.location).toBe(`${datasetUrl}?gridSize=100m&area=SV&format=parquet#land-model-error-summary`)

    const document = parseHtml((await followRedirect(response)).result)
    expect(document.querySelector('.govuk-error-summary').textContent).toContain('There is no data for area SV, select a different area')
    expect(document.querySelector('#land-model-area-select option[selected]').value).toBe('SV')
    expect(document.querySelector('#land-model-format-select option[selected]').value).toBe('parquet')
  })

  test('returns 404 for a missing national file', async () => {
    mockOpenLandModelFile.mockRejectedValue(Boom.notFound())

    const response = await get(`${downloadUrl}?gridSize=1km&format=gpkg`)

    expect(response.statusCode).toBe(statusCodes.notFound)
    expect(response.result).toContain('Page not found')
  })

  test.each([
    ['datasets that are not land models', exampleRecord()],
    ['restricted land models', gridRecord({ catalogueCategories: ['landModelGrids', 'restrictedDownloadDatasets'] })]
  ])('returns 404 for %s', async (_name, record) => {
    mockGetRecord.mockResolvedValue(record)

    const response = await get(`${downloadUrl}?gridSize=1km&format=gpkg`)

    expect(response.statusCode).toBe(statusCodes.notFound)
    expect(mockOpenLandModelFile).not.toHaveBeenCalled()
  })

  test('returns 500 when storage fails', async () => {
    mockOpenLandModelFile.mockRejectedValue(new Error('Dash file download request failed'))

    const response = await get(`${downloadUrl}?gridSize=1km&format=gpkg`)

    expect(response.statusCode).toBe(statusCodes.internalServerError)
  })
})
