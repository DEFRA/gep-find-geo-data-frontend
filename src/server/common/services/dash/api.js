import Boom from '@hapi/boom'
import { createLogger, logExternalCall } from '../../helpers/logging/logger.js'
import { config } from '../../../../config/config.js'
import { statusCodes } from '../../constants/status-codes.js'
import { BlobServiceClient } from '@azure/storage-blob'
import { DataLakeServiceClient } from '@azure/storage-file-datalake'
import { DefaultAzureCredential } from '@azure/identity'
import { getRecord } from '../geonetwork/client.js'
import { posix } from 'node:path'
import once from 'lodash/once.js'

const LAND_MODEL_DATA_PATH = 'land_model_data'
const DATASET_DATA_PATH = 'gep_raw_data'
const AZURE_DATA_LAKE = 'Azure Data Lake'

const SIZE_LISTING_TIMEOUT_MS = 2_000

const logger = createLogger()

/**
 * @typedef {import('@hapi/catbox').Policy<Record<string, number>, import('@hapi/catbox').PolicyOptions<Record<string, number>>>} FileSizesCache path => bytes, per folder
 */

/**
 * @param {import('../geonetwork/client.js').MetadataLink} link
 * @returns {string | null} Path in the file system, or null for a non-Dash link
 */
function datasetFilePath (link) {
  const segments = link.url?.split('/') ?? []
  const index = segments.indexOf(DATASET_DATA_PATH)
  if (index === -1) {
    return null
  }

  try {
    return decodeURIComponent(segments.slice(index).join('/'))
  } catch {
    return null
  }
}

/**
 * Dataset downloads are requested by link name, not URL. The first link with
 * that name is used, so links sharing a name all serve the first's file.
 * @param {string} id
 * @param {string} fileName
 * @returns {Promise<string>} filepath
 */
async function getDatasetFilePath (id, fileName) {
  logger.debug('Resolving dataset download link')
  const record = await getRecord(id)
  if (!record) {
    throw Boom.notFound()
  }

  const link = record.links?.find((candidate) => candidate.name === fileName)
  const filePath = link ? datasetFilePath(link) : null
  if (!filePath) {
    logger.debug('Dataset download link not found')
    throw Boom.notFound()
  }

  logger.debug('Dataset download link resolved')
  return filePath
}

const getCredential = once(() => new DefaultAzureCredential())

const getFileSystemClient = once(() => new DataLakeServiceClient(
  `https://${config.get('dash.azureAccountName')}.dfs.core.windows.net`,
  getCredential()
).getFileSystemClient(config.get('dash.azureFileSystem')))

// CDP only resolves blob.core.windows.net to private network, not dfs.
// So a request to listPaths using dfs is returning a 403, working around by using
// the blob client instead for listing.
const getContainerClient = once(() => new BlobServiceClient(
  `https://${config.get('dash.azureAccountName')}.blob.core.windows.net`,
  getCredential()
).getContainerClient(config.get('dash.azureFileSystem')))

/**
 * @param {{ statusCode?: number, details?: { errorCode?: string } }} error
 * @returns {string} The Azure status as a log suffix, or empty if none
 */
function azureReason (error) {
  const azureStatus = [error.statusCode, error.details?.errorCode].filter(Boolean).join(' ')
  return azureStatus ? `: ${azureStatus}` : ''
}

/**
 * @param {{ details?: { errorCode?: string } }} error
 * @returns {boolean}
 */
function isFileNotFound (error) {
  return error.details?.errorCode === 'BlobNotFound'
}

/**
 * @param {any} error
 * @returns {Error}
 */
function logDownloadError (error) {
  const reason = azureReason(error)

  if (isFileNotFound(error)) {
    logger.info('Dash file not found')
    return Boom.notFound()
  } else if (
    error.name === 'CredentialUnavailableError' ||
      error.name === 'AggregateAuthenticationError' ||
      error.name === 'AuthenticationError'
  ) {
    logger.error(error, 'No credential available')
  } else if (error.statusCode === statusCodes.forbidden) {
    logger.error(error, `Access denied. Check your RBAC role assignments${reason}`)
  } else {
    logger.error(error, `Dash file download request failed${reason}`)
  }

  return new Error('Dash file download request failed')
}

/**
 * @param {string} filePath
 * @returns {Promise<import('./client.js').DashFile>}
 */
async function openFile (filePath) {
  const fileClient = getFileSystemClient().getFileClient(filePath)

  let properties
  try {
    properties = await logExternalCall(AZURE_DATA_LAKE, 'getProperties', () => fileClient.getProperties())
  } catch (error) {
    throw logDownloadError(error)
  }

  const ifUnchanged = { conditions: { ifMatch: properties.etag } }

  return {
    contentType: properties.contentType,
    contentLength: properties.contentLength,
    etag: properties.etag,
    lastModified: properties.lastModified,
    fileName: filePath.split('/').at(-1),
    async stream (offset, count) {
      try {
        const readResponse = await logExternalCall(
          AZURE_DATA_LAKE, 'read', () => fileClient.read(offset, count, ifUnchanged)
        )
        logger.debug('Dataset download stream opened')
        return readResponse.readableStreamBody
      } catch (error) {
        throw logDownloadError(error)
      }
    }
  }
}

/**
 * @param {string} id
 * @param {string} fileName
 * @returns {Promise<import('./client.js').DashFile>}
 */
async function openDatasetFile (id, fileName) {
  return openFile(await getDatasetFilePath(id, fileName))
}

/**
 * @param {string} filePath Relative to the land model data folder.
 * @returns {Promise<import('./client.js').DashFile>}
 */
async function openLandModelFile (filePath) {
  return openFile(`${LAND_MODEL_DATA_PATH}/${filePath}`)
}

/**
 * @param {string} folder
 * @returns {Promise<Record<string, number>>} path => bytes
 */
async function listFolderSizes (folder) {
  const items = getContainerClient().listBlobsByHierarchy('/', {
    prefix: `${folder}/`,
    abortSignal: AbortSignal.timeout(SIZE_LISTING_TIMEOUT_MS)
  })

  return logExternalCall(AZURE_DATA_LAKE, 'listBlobsByHierarchy', async () => {
    /** @type {Record<string, number>} */
    const sizes = {}
    for await (const item of items) {
      if (item.kind === 'blob' && item.properties.contentLength !== undefined) {
        sizes[item.name] = item.properties.contentLength
      }
    }
    return sizes
  })
}

/**
 * @param {FileSizesCache} cache
 * @param {string} folder
 * @returns {Promise<Record<string, number> | null>} null when not cached or the cache is unavailable
 */
async function getCachedFolder (cache, folder) {
  try {
    return await cache.get(folder)
  } catch (error) {
    logger.error(error, 'Dash file size cache read failed')
    return null
  }
}

/**
 * @param {FileSizesCache} cache
 * @param {string} folder
 * @param {Record<string, number>} sizes
 */
async function setCachedFolder (cache, folder, sizes) {
  try {
    await cache.set(folder, sizes)
  } catch (error) {
    logger.error(error, 'Dash file size cache write failed')
  }
}

/**
 * @param {FileSizesCache} cache
 * @param {string} folder
 * @returns {Promise<Record<string, number>>} path => bytes, empty when the folder can't be listed
 */
async function cachedFolderSizes (cache, folder) {
  const cached = await getCachedFolder(cache, folder)
  if (cached) {
    return cached
  }

  let sizes
  try {
    sizes = await listFolderSizes(folder)
  } catch (error) {
    logger.error(error, `Dash file size listing failed${azureReason(error)}`)
    return {}
  }

  await setCachedFolder(cache, folder, sizes)
  return sizes
}

/**
 * Lists the deposit folder the record links point to, caching the results.
 * Each deposit gets a new folder and its link is added after its files, so a cached listing doesn't go stale.
 * @param {import('../geonetwork/client.js').MetadataRecord} record
 * @param {FileSizesCache} cache
 * @returns {Promise<Map<string, number>>} link name => file size in bytes, excluding links without a known size
 */
async function getDatasetFileSizes (record, cache) {
  /** @type {Map<string, string | null>} */
  const pathsByName = new Map()
  for (const link of record.links ?? []) {
    // First link wins, as it does for downloads
    if (!pathsByName.has(link.name)) {
      pathsByName.set(link.name, datasetFilePath(link))
    }
  }

  const filePaths = [...pathsByName.values()].filter((filePath) => filePath !== null)
  const folders = new Set(filePaths.map((filePath) => posix.dirname(filePath)))
  const listings = await Promise.all([...folders].map((folder) => cachedFolderSizes(cache, folder)))
  const sizes = Object.assign({}, ...listings)

  const sizesByName = new Map()
  for (const [name, filePath] of pathsByName) {
    if (filePath && Object.hasOwn(sizes, filePath)) {
      sizesByName.set(name, sizes[filePath])
    }
  }

  return sizesByName
}

export { openDatasetFile, openLandModelFile, getDatasetFileSizes }
