import Boom from '@hapi/boom'
import { createLogger, logExternalCall } from '../../helpers/logging/logger.js'
import { config } from '../../../../config/config.js'
import { statusCodes } from '../../constants/status-codes.js'
import { DataLakeServiceClient } from '@azure/storage-file-datalake'
import { DefaultAzureCredential } from '@azure/identity'
import { getRecord } from '../geonetwork/client.js'

const LAND_MODEL_DATA_PATH = 'land_model_data'

const logger = createLogger()

/**
 * @param {string} id
 * @param {string} fileName
 * @returns {Promise<string>} filepath
 */
async function GetDatasetFilepath (id, fileName) {
  logger.debug('Resolving dataset download link')
  const record = await getRecord(id)
  if (!record) {
    throw Boom.notFound()
  }

  for (const link of record.links) {
    if (link['name'] === fileName) {
      const splitString = link['url'].split('/')
      const index = splitString.indexOf('gep_raw_data')

      logger.debug('Dataset download link resolved')
      return decodeURIComponent(splitString.slice(index).join('/'))
    }
  }

  logger.debug('Dataset download link not found')
  return 'Dash file link not found'
}

function GetDataLakeServiceClientAD () {
  const dataLakeServiceClient = new DataLakeServiceClient(
      `https://${config.get('dash.azureAccountName')}.dfs.core.windows.net`,
      new DefaultAzureCredential())

  return dataLakeServiceClient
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
  // getProperties is a HEAD request, so its errors only have status and Azure code
  const azureStatus = [error.statusCode, error.details?.errorCode].filter(Boolean).join(' ')
  const reason = azureStatus ? `: ${azureStatus}` : ''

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
  const dataLakeServiceClient = GetDataLakeServiceClientAD()
  const fileSystemClient = dataLakeServiceClient.getFileSystemClient(`${config.get('dash.azureFileSystem')}`)
  const fileClient = fileSystemClient.getFileClient(filePath)

  let properties
  try {
    properties = await logExternalCall('Azure Data Lake', 'getProperties', () => fileClient.getProperties())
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
          'Azure Data Lake', 'read', () => fileClient.read(offset, count, ifUnchanged)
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
  return openFile(await GetDatasetFilepath(id, fileName))
}

/**
 * @param {string} filePath Relative to the land model data folder.
 * @returns {Promise<import('./client.js').DashFile>}
 */
async function openLandModelFile (filePath) {
  return openFile(`${LAND_MODEL_DATA_PATH}/${filePath}`)
}

export { openDatasetFile, openLandModelFile }
