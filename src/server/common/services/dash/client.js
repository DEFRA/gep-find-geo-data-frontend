import * as api from './api.js'
import * as mock from './mock.js'
import { config } from '../../../../config/config.js'

/**
 * @typedef {Object} DashFile
 * @property {string} contentType
 * @property {number} contentLength
 * @property {string} etag
 * @property {Date} lastModified
 * @property {string} fileName
 * @property {(offset?: number, count?: number) => Promise<import('@azure/storage-file-datalake').NodeJSReadableStream>} stream Omitting count runs to the end of the file
 */

function client () {
  return config.get('dash.useMock') ? mock : api
}

/**
 * Rejects with a Boom 404 when the file does not exist.
 * @param {string} [id]
 * @param {string} [fileName]
 * @returns {Promise<DashFile>}
 */
async function openDatasetFile (id, fileName) {
  return client().openDatasetFile(id, fileName)
}

/**
 * Rejects with a Boom 404 when the file does not exist.
 * @param {string} filePath Relative to the land model data folder.
 * @returns {Promise<DashFile>}
 */
async function openLandModelFile (filePath) {
  return client().openLandModelFile(filePath)
}

/**
 * @param {import('../geonetwork/client.js').MetadataRecord} record
 * @param {import('./api.js').FileSizesCache} cache
 * @returns {Promise<Map<string, number>>} link name => bytes
 */
async function getDatasetFileSizes (record, cache) {
  return client().getDatasetFileSizes(record, cache)
}

export { openDatasetFile, openLandModelFile, getDatasetFileSizes }
