import { text } from 'node:stream/consumers'
import { vi } from 'vitest'
import { getDatasetFileSizes, openDatasetFile, openLandModelFile } from './mock.js'

const { getRecord } = vi.hoisted(() => ({ getRecord: vi.fn() }))

vi.mock('../geonetwork/client.js', () => ({ getRecord }))

describe('dash mock', () => {
  test('serves a placeholder for a record link', async () => {
    getRecord.mockResolvedValue({ links: [{ name: 'data.csv' }] })
    const result = await openDatasetFile('record-id', 'data.csv')
    expect(result.fileName).toBe('data.csv')
    expect(await text(await result.stream())).toBe('Mock download of data.csv\n')
  })

  test('reads a byte range', async () => {
    getRecord.mockResolvedValue({ links: [{ name: 'data.csv' }] })
    const result = await openDatasetFile('record-id', 'data.csv')
    expect(await text(await result.stream(5, 8))).toBe('download')
    expect(await text(await result.stream(17))).toBe('data.csv\n')
  })

  test('rejects unknown links', async () => {
    getRecord.mockResolvedValue({ links: [] })
    await expect(openDatasetFile('record-id', 'data.csv')).rejects.toMatchObject({ output: { statusCode: 404 } })
  })

  test('cycles through sizes, leaving every fourth link without one', async () => {
    const record = { links: [{ name: 'data.csv' }, { name: 'data.gpkg' }, { name: 'data.zip' }, { name: 'guide.pdf' }, { name: 'readme.txt' }] }

    expect(await getDatasetFileSizes(record, {})).toEqual(new Map([
      ['data.csv', 52_000],
      ['data.gpkg', 592_445_440],
      ['data.zip', 1_288_490_189],
      ['readme.txt', 52_000]
    ]))
  })

  test('serves land model files', async () => {
    const result = await openLandModelFile('NY/grid-10m.gpkg')
    expect(result.fileName).toBe('grid-10m.gpkg')
    expect(result.contentLength).toBe(Buffer.byteLength('Mock download of grid-10m.gpkg\n'))
    expect(await result.stream()).toHaveProperty('readableObjectMode', false)
  })

  test('has no data for area TR', async () => {
    await expect(openLandModelFile('TR/parcels.gpkg')).rejects.toMatchObject({ output: { statusCode: 404 } })
  })

  test('fails downloads for area TV', async () => {
    await expect(openLandModelFile('TV/parcels.gpkg')).rejects.toThrow('Dash file download request failed')
  })
})
