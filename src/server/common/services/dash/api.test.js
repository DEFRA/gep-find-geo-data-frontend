import { Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { vi } from 'vitest'
import { getDatasetFileSizes, openDatasetFile, openLandModelFile } from './api.js'

const mocks = vi.hoisted(() => ({
  getRecord: vi.fn(),
  getProperties: vi.fn(),
  read: vi.fn(),
  getFileClient: vi.fn(),
  listPaths: vi.fn(),
  listBlobsByHierarchy: vi.fn(),
  getFileSystemClient: vi.fn(),
  serviceClient: vi.fn(),
  blobServiceClient: vi.fn(),
  credential: vi.fn(),
  debug: vi.fn(),
  info: vi.fn(),
  error: vi.fn()
}))

vi.mock('../geonetwork/client.js', () => ({ getRecord: mocks.getRecord }))
vi.mock('../../../../config/config.js', () => ({
  config: { get: (key) => ({ 'dash.azureAccountName': 'account', 'dash.azureFileSystem': 'datasets' })[key] }
}))
vi.mock('@azure/identity', () => ({ DefaultAzureCredential: mocks.credential }))
vi.mock('@azure/storage-file-datalake', () => ({ DataLakeServiceClient: mocks.serviceClient }))
vi.mock('@azure/storage-blob', () => ({ BlobServiceClient: mocks.blobServiceClient }))
vi.mock('../../helpers/logging/logger.js', () => ({
  logExternalCall: (_service, _operation, call) => call(),
  createLogger: () => ({ debug: mocks.debug, info: mocks.info, error: mocks.error })
}))

const loggedError = (message) => expect.objectContaining({ message })
const lastModified = new Date('2026-01-02T03:04:05Z')
const ifMatch = { conditions: { ifMatch: '"0x8DC1A2B3C4D5E6F"' } }

beforeEach(() => {
  mocks.credential.mockImplementation(function () {})
  mocks.serviceClient.mockImplementation(function () { return { getFileSystemClient: mocks.getFileSystemClient } })
  mocks.getFileSystemClient.mockReturnValue({ getFileClient: mocks.getFileClient, listPaths: mocks.listPaths })
  mocks.blobServiceClient.mockImplementation(function () {
    return { getContainerClient: () => ({ listBlobsByHierarchy: mocks.listBlobsByHierarchy }) }
  })
})

describe('Dash download', () => {
  beforeEach(() => {
    mocks.getFileClient.mockReturnValue({ getProperties: mocks.getProperties, read: mocks.read })
    mocks.getRecord.mockResolvedValue({
      links: [
        { name: 'other.csv', url: 'https://example.com/other.csv' },
        { name: 'data.csv', url: 'https://example.com/datasets/gep_raw_data/folder/data.csv' }
      ]
    })
    mocks.getProperties.mockResolvedValue({ contentType: 'text/csv', contentLength: 7, etag: '"0x8DC1A2B3C4D5E6F"', lastModified })
    mocks.read.mockResolvedValue({ readableStreamBody: Readable.from(['a,b\n1,2']) })
  })

  test('resolves the matching metadata link and returns the file metadata', async () => {
    const result = await openDatasetFile('record-id', 'data.csv')

    expect(mocks.getRecord).toHaveBeenCalledWith('record-id')
    expect(mocks.getFileClient).toHaveBeenCalledWith('gep_raw_data/folder/data.csv')
    expect(mocks.read).not.toHaveBeenCalled()
    expect(result).toMatchObject({ contentType: 'text/csv', contentLength: 7, etag: '"0x8DC1A2B3C4D5E6F"', lastModified, fileName: 'data.csv' })
  })

  test('shares one Azure client between requests', async () => {
    vi.resetModules()
    const api = await import('./api.js')

    await api.openDatasetFile('record-id', 'data.csv')
    await api.openLandModelFile('NY/grid-10m.gpkg')

    expect(mocks.serviceClient).toHaveBeenCalledTimes(1)
    expect(mocks.serviceClient).toHaveBeenCalledWith('https://account.dfs.core.windows.net', expect.any(Object))
    expect(mocks.getFileSystemClient).toHaveBeenCalledWith('datasets')
  })

  test('reads the whole file from Azure', async () => {
    const result = await openDatasetFile('record-id', 'data.csv')

    expect(await text(await result.stream())).toBe('a,b\n1,2')
    expect(mocks.read).toHaveBeenCalledWith(undefined, undefined, ifMatch)
  })

  test('reads a byte range from Azure', async () => {
    const result = await openDatasetFile('record-id', 'data.csv')
    await result.stream(2, 3)

    expect(mocks.read).toHaveBeenCalledWith(2, 3, ifMatch)
  })

  test('reports read failures', async () => {
    mocks.read.mockRejectedValue(new Error('connection lost'))
    const result = await openDatasetFile('record-id', 'data.csv')

    await expect(result.stream()).rejects.toThrow('Dash file download request failed')
    expect(mocks.error).toHaveBeenCalledWith(loggedError('connection lost'), 'Dash file download request failed')
  })

  test('returns a not found error before contacting Azure when the record is missing', async () => {
    mocks.getRecord.mockResolvedValue(null)
    await expect(openDatasetFile('missing', 'data.csv')).rejects.toMatchObject({ output: { statusCode: 404 } })
    expect(mocks.getFileClient).not.toHaveBeenCalled()
  })

  test('propagates metadata lookup failures before contacting Azure', async () => {
    const error = new Error('Metadata unavailable')
    mocks.getRecord.mockRejectedValue(error)
    await expect(openDatasetFile('record-id', 'data.csv')).rejects.toBe(error)
    expect(mocks.getFileClient).not.toHaveBeenCalled()
  })

  test.each(['missing.csv', 'other.csv'])('returns a not found error before contacting Azure for %s', async (fileName) => {
    await expect(openDatasetFile('record-id', fileName)).rejects.toMatchObject({ output: { statusCode: 404 } })
    expect(mocks.debug).toHaveBeenCalledWith('Dataset download link not found')
    expect(mocks.getFileClient).not.toHaveBeenCalled()
  })

  test('serves the first link when names are shared', async () => {
    mocks.getRecord.mockResolvedValue({
      links: [
        { name: 'Supporting data', url: 'https://example.com/datasets/gep_raw_data/folder/methodology.pdf' },
        { name: 'Supporting data', url: 'https://example.com/datasets/gep_raw_data/folder/data.csv' }
      ]
    })
    await openDatasetFile('record-id', 'Supporting data')
    expect(mocks.getFileClient).toHaveBeenCalledWith('gep_raw_data/folder/methodology.pdf')
  })

  test.each(['CredentialUnavailableError', 'AggregateAuthenticationError', 'AuthenticationError'])(
    'reports %s credential failures', async (name) => {
      mocks.getProperties.mockRejectedValue(Object.assign(new Error('credentials failed'), { name }))
      await expect(openDatasetFile('record-id', 'data.csv')).rejects.toThrow('Dash file download request failed')
      expect(mocks.error).toHaveBeenCalledWith(loggedError('credentials failed'), 'No credential available')
    }
  )

  test('reports forbidden downloads', async () => {
    mocks.getProperties.mockRejectedValue(Object.assign(new Error(''), { statusCode: 403, details: { errorCode: 'AuthorizationPermissionMismatch' } }))
    await expect(openDatasetFile('record-id', 'data.csv')).rejects.toThrow('Dash file download request failed')
    expect(mocks.error).toHaveBeenCalledWith(loggedError(''), 'Access denied. Check your RBAC role assignments: 403 AuthorizationPermissionMismatch')
  })

  test('reports unexpected lookup failures', async () => {
    mocks.getProperties.mockRejectedValue(new Error('connection lost'))
    await expect(openDatasetFile('record-id', 'data.csv')).rejects.toThrow('Dash file download request failed')
    expect(mocks.error).toHaveBeenCalledWith(loggedError('connection lost'), 'Dash file download request failed')
  })

  test('returns a not found error for a missing file', async () => {
    mocks.getProperties.mockRejectedValue(Object.assign(new Error('The specified blob does not exist.'), { statusCode: 404, details: { errorCode: 'BlobNotFound' } }))
    await expect(openDatasetFile('record-id', 'data.csv')).rejects.toMatchObject({ output: { statusCode: 404 } })
    expect(mocks.info).toHaveBeenCalledWith('Dash file not found')
  })

  test('treats a missing filesystem as a failure', async () => {
    mocks.getProperties.mockRejectedValue(Object.assign(new Error('The specified container does not exist.'), { statusCode: 404, details: { errorCode: 'ContainerNotFound' } }))
    await expect(openDatasetFile('record-id', 'data.csv')).rejects.toThrow('Dash file download request failed')
    expect(mocks.error).toHaveBeenCalledWith(loggedError('The specified container does not exist.'), 'Dash file download request failed: 404 ContainerNotFound')
    expect(mocks.info).not.toHaveBeenCalled()
  })

  test('reads land model files from the land model folder', async () => {
    mocks.getProperties.mockResolvedValue({ contentType: 'application/octet-stream', contentLength: 7, etag: '"0x8DC1A2B3C4D5E6F"', lastModified })
    const result = await openLandModelFile('NY/grid-10m.gpkg')

    expect(mocks.getRecord).not.toHaveBeenCalled()
    expect(mocks.getFileClient).toHaveBeenCalledWith('land_model_data/NY/grid-10m.gpkg')
    expect(result.contentLength).toBe(7)
    expect(result.fileName).toBe('grid-10m.gpkg')
  })
})

describe('Dash file sizes', () => {
  // Each upload goes in its own folder: gep_raw_data/<dataset>/<deposit>
  const DEPOSIT = 'flood/20260102T000000Z'
  const FOLDER = `gep_raw_data/${DEPOSIT}`
  const link = (name, deposit = DEPOSIT) => ({ name, url: `https://example.com/fs/gep_raw_data/${deposit}/${name}` })
  const filePath = (name, deposit = DEPOSIT) => `gep_raw_data/${deposit}/${name}`
  const blob = (name, contentLength, deposit = DEPOSIT) => ({ kind: 'blob', name: filePath(name, deposit), properties: { contentLength } })

  /** @type {Record<string, object[]>} prefix => items */
  let listings

  function mockCache (entries = {}) {
    const store = new Map(Object.entries(entries))
    return {
      get: vi.fn(async (key) => store.get(key) ?? null),
      set: vi.fn(async (key, value) => { store.set(key, value) })
    }
  }

  beforeEach(() => {
    listings = {
      [`${FOLDER}/`]: [
        blob('flood.gpkg.zip', 592_445_440),
        blob('flood.shp.zip', 261_095_424),
        { kind: 'prefix', name: `${filePath('archive')}/` }
      ]
    }
    mocks.listBlobsByHierarchy.mockImplementation(async function * (_delimiter, { prefix }) {
      yield * listings[prefix] ?? []
    })
  })

  test('sizes each link from one folder listing', async () => {
    const cache = mockCache()
    const record = {
      links: [
        link('flood.gpkg.zip'),
        link('flood.shp.zip'),
        link('broken.zip'),
        { ...link('flood.gpkg.zip'), name: 'Supporting data' },
        { ...link('flood.shp.zip'), name: 'Supporting data' },
        { name: 'guide.pdf', url: 'https://example.com/guide.pdf' }
      ]
    }

    const sizes = await getDatasetFileSizes(record, cache)

    expect(sizes).toEqual(new Map([
      ['flood.gpkg.zip', 592_445_440],
      ['flood.shp.zip', 261_095_424],
      ['Supporting data', 592_445_440]
    ]))
    expect(mocks.blobServiceClient).toHaveBeenCalledWith('https://account.blob.core.windows.net', expect.any(Object))
    expect(mocks.listBlobsByHierarchy).toHaveBeenCalledTimes(1)
    expect(mocks.listBlobsByHierarchy).toHaveBeenCalledWith('/', { prefix: `${FOLDER}/`, abortSignal: expect.any(AbortSignal) })
    expect(cache.set).toHaveBeenCalledWith(FOLDER, {
      [filePath('flood.gpkg.zip')]: 592_445_440,
      [filePath('flood.shp.zip')]: 261_095_424
    })
  })

  test('lists each folder a record links to', async () => {
    const olderDeposit = 'flood/20251201T000000Z'
    listings[`gep_raw_data/${olderDeposit}/`] = [blob('flood.gpkg.zip', 588_251_136, olderDeposit)]
    const record = { links: [link('flood.gpkg.zip'), { ...link('flood.gpkg.zip', olderDeposit), name: 'Previous release' }] }

    const sizes = await getDatasetFileSizes(record, mockCache())

    expect(sizes).toEqual(new Map([['flood.gpkg.zip', 592_445_440], ['Previous release', 588_251_136]]))
    expect(mocks.listBlobsByHierarchy).toHaveBeenCalledTimes(2)
  })

  test('uses a cached listing', async () => {
    const cache = mockCache({ [FOLDER]: { [filePath('flood.gpkg.zip')]: 7 } })

    const sizes = await getDatasetFileSizes({ links: [link('flood.gpkg.zip'), link('flood.shp.zip')] }, cache)

    expect(sizes).toEqual(new Map([['flood.gpkg.zip', 7]]))
    expect(mocks.listBlobsByHierarchy).not.toHaveBeenCalled()
  })

  test('has no sizes when the listing fails', async () => {
    const cache = mockCache()
    const error = Object.assign(new Error('denied'), { statusCode: 403, details: { errorCode: 'AuthorizationPermissionMismatch' } })
    mocks.listBlobsByHierarchy.mockImplementation(async function * () {
      yield * []
      throw error
    })

    const sizes = await getDatasetFileSizes({ links: [link('flood.gpkg.zip')] }, cache)

    expect(sizes).toEqual(new Map())
    expect(mocks.error).toHaveBeenCalledWith(error, 'Dash file size listing failed: 403 AuthorizationPermissionMismatch')
    expect(cache.set).not.toHaveBeenCalled()
  })

  test('lists when the cache is down', async () => {
    const error = new Error('Redis down')
    const cache = { get: vi.fn().mockRejectedValue(error), set: vi.fn().mockRejectedValue(error) }

    const sizes = await getDatasetFileSizes({ links: [link('flood.gpkg.zip')] }, cache)

    expect(sizes).toEqual(new Map([['flood.gpkg.zip', 592_445_440]]))
    expect(mocks.error).toHaveBeenCalledWith(error, 'Dash file size cache read failed')
    expect(mocks.error).toHaveBeenCalledWith(error, 'Dash file size cache write failed')
  })

  test('has no sizes without Dash links', async () => {
    const cache = mockCache()
    const links = [
      { name: 'guide.pdf', url: 'https://example.com/guide.pdf' },
      { name: 'malformed.zip', url: `https://example.com/fs/${FOLDER}/%zz.zip` }
    ]

    expect(await getDatasetFileSizes({ links }, cache)).toEqual(new Map())
    expect(await getDatasetFileSizes({}, cache)).toEqual(new Map())
    expect(cache.get).not.toHaveBeenCalled()
  })
})
