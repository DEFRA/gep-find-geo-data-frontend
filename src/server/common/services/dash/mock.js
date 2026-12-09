import { Readable } from 'node:stream'
import Boom from '@hapi/boom'

import { getRecord } from '../geonetwork/client.js'

// The last two in the select to test failure paths
const MISSING_AREA = 'TR'
const FAILING_AREA = 'TV'

// null shows Not available
const MOCK_SIZES = [52_000, 592_445_440, 1_288_490_189, null]

/**
 * @param {string} fileName
 * @returns {import('./client.js').DashFile}
 */
function placeholder (fileName) {
  const body = Buffer.from(`Mock download of ${fileName}\n`)
  return {
    contentType: 'text/plain',
    contentLength: body.length,
    etag: '"mock"',
    lastModified: new Date('2026-01-01T00:00:00Z'),
    fileName,
    async stream (offset = 0, count = body.length - offset) {
      return Readable.from([body.subarray(offset, offset + count)], { objectMode: false })
    }
  }
}

/**
 * @param {string} id
 * @param {string} fileName
 * @returns {Promise<import('./client.js').DashFile>}
 */
async function openDatasetFile (id, fileName) {
  const record = await getRecord(id)
  if (!record?.links?.some((link) => link.name === fileName)) {
    throw Boom.notFound()
  }

  return placeholder(fileName)
}

/**
 * @param {string} filePath
 * @returns {Promise<import('./client.js').DashFile>}
 */
async function openLandModelFile (filePath) {
  const parts = filePath.split('/')
  const fileName = parts.pop()
  const area = parts.pop()
  if (area === MISSING_AREA) {
    throw Boom.notFound()
  } else if (area === FAILING_AREA) {
    throw new Error('Dash file download request failed')
  } else {
    return placeholder(fileName)
  }
}

/**
 * @param {import('../geonetwork/client.js').MetadataRecord} record
 * @param {import('./api.js').FileSizesCache} _cache
 * @returns {Promise<Map<string, number>>}
 */
async function getDatasetFileSizes (record, _cache) {
  const sizes = new Map()
  for (const [index, link] of (record.links ?? []).entries()) {
    const size = MOCK_SIZES[index % MOCK_SIZES.length]
    if (size !== null) {
      sizes.set(link.name, size)
    }
  }
  return sizes
}

export { openDatasetFile, openLandModelFile, getDatasetFileSizes }
