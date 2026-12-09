import Accept from '@hapi/accept'
import Ammo from '@hapi/ammo'
import Boom from '@hapi/boom'

import { config } from '../../config/config.js'
import { statusCodes } from '../common/constants/status-codes.js'
import * as geonetwork from '../common/services/geonetwork/client.js'
import { buildViewModel, canDownload, landModelKind } from './view-model.js'
import * as dash from '../common/services/dash/client.js'
import { ALL_OF_ENGLAND } from './land-model/areas.js'
import { landModelFileName, landModelFilePath } from './land-model/paths.js'
import { formats } from './land-model/downloads.js'
import { downloadErrors, missingAreaError, parseSelection, selectionUrl } from './land-model/selection.js'

const JSON_MEDIA_TYPE = 'application/json'

const landModelErrorsKey = (recordId) => `landModelErrors:${recordId}`

/**
 * @param {string} id
 * @returns {Promise<import('../common/services/geonetwork/client.js').MetadataRecord>}
 */
async function getRecordOrNotFound (id) {
  const record = await geonetwork.getRecord(id)
  if (!record) {
    throw Boom.notFound()
  }

  return record
}

const LAND_MODEL_PARTIALS = {
  'land-model-grid-size': 'dataset/land-model/_grid-size',
  'land-model-options': 'dataset/land-model/_options',
  'land-model-area': 'dataset/land-model/_area',
  'land-model-warning': 'dataset/land-model/_warning',
  'land-model-format': 'dataset/land-model/_format',
  'land-model-details': 'dataset/land-model/_details'
}

/**
 * @param {import('@hapi/hapi').Request} request
 * @param {{ landModelDownload: import('./land-model/view-model.js').LandModelDownload }} viewModel
 * @returns {Promise<{ partials: Record<string, string>, url: string }>} Rendered HTML by element id
 */
async function landModelPartials (request, viewModel) {
  const partials = await Promise.all(
    Object.entries(LAND_MODEL_PARTIALS).map(async ([id, template]) => [id, await request.render(template, viewModel)])
  )

  return {
    partials: Object.fromEntries(partials),
    url: viewModel.landModelDownload.url
  }
}

/**
 * @param {import('@hapi/hapi').Request} request
 * @param {import('../common/services/dash/client.js').DashFile} file
 * @returns {import('@hapi/ammo').Range | null} null for the whole file
 * @throws {import('@hapi/boom').Boom} 416 when the range is unsatisfiable
 */
function requestedRange (request, file) {
  const { range, 'if-range': ifRange } = request.headers
  if (request.method !== 'get' || typeof range !== 'string') {
    return null
  }

  if (ifRange && ifRange !== file.etag) {
    return null
  }

  const ranges = Ammo.header(range, file.contentLength)
  if (!ranges) {
    const error = Boom.rangeNotSatisfiable()
    error.output.headers['content-range'] = `bytes */${file.contentLength}`
    throw error
  }

  return ranges.length === 1 ? ranges[0] : null
}

/**
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {import('../common/services/dash/client.js').DashFile} file
 * @param {{ contentType: string, fileName: string }} options
 * @returns {Promise<import('@hapi/hapi').ResponseObject>}
 */
async function downloadResponse (request, h, file, { contentType, fileName }) {
  const size = file.contentLength
  const range = requestedRange(request, file)

  // octet-stream doesn't say what the file is, so check its extension before letting Hapi compress it
  const mime = /** @type {{ compressible?: boolean }} */ (request.server.mime.path(fileName))
  if (contentType === 'application/octet-stream' && !mime.compressible) {
    request.info.acceptEncoding = 'identity'
  }

  const count = range ? range.to - range.from + 1 : size
  let body = null
  if (request.method !== 'head') {
    body = range ? await file.stream(range.from, count) : await file.stream()
  }

  const response = h
    .response(body)
    .code(range ? statusCodes.partialContent : statusCodes.ok)
    .type(contentType)
    .header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`)
    .header('Accept-Ranges', 'bytes')
    .header('ETag', file.etag)
    .header('Last-Modified', file.lastModified.toUTCString())
    .bytes(count)

  // Compressed responses get an appended -gzip ETag, so If-Range can't resume (ranges aren't compressed)
  response.settings.varyEtag = !range

  if (range) {
    response.header('Content-Range', `bytes ${range.from}-${range.to}/${size}`)
  }

  return response
}

export const datasetController = {
  async handler (request, h) {
    const record = await getRecordOrNotFound(request.params.id)

    const mediaType = Accept.mediaType(
      request.headers.accept,
      ['text/html', JSON_MEDIA_TYPE]
    )
    const isJson = mediaType === JSON_MEDIA_TYPE

    const isLandModel = Boolean(landModelKind(record))
    const errors = isLandModel && !isJson ? request.yar.flash(landModelErrorsKey(record.id)) : []
    const fileSizes = !isLandModel && canDownload(record)
      ? await dash.getDatasetFileSizes(record, request.server.datasetFileSizes)
      : new Map()
    const viewModel = buildViewModel(record, config.get('landModelViewerUrl'), { query: request.query, errors }, fileSizes)

    if (isJson && viewModel.landModelDownload) {
      return h
        .response(await landModelPartials(request, viewModel))
        .type(JSON_MEDIA_TYPE)
    }

    return h.view('dataset/index', viewModel)
  }
}

export const downloadController = {
  async handler (request, h) {
    const { id, fileName } = request.params

    const file = await dash.openDatasetFile(id, fileName)

    return downloadResponse(request, h, file, { contentType: file.contentType, fileName: file.fileName })
  }
}

export const landModelDownloadController = {
  async handler (request, h) {
    const record = await getRecordOrNotFound(request.params.id)

    const kind = landModelKind(record)
    if (!kind || !canDownload(record)) {
      throw Boom.notFound()
    }

    const selection = parseSelection(kind, request.query)
    const redirectWithErrors = (fieldErrors) => {
      request.yar.flash(landModelErrorsKey(record.id), fieldErrors, true)
      return h.redirect(`${selectionUrl(record.id, selection)}#land-model-error-summary`)
    }

    const errors = downloadErrors(selection, request.query)
    if (errors.length) {
      return redirectWithErrors(errors)
    }

    let file
    try {
      file = await dash.openLandModelFile(landModelFilePath(selection))
    } catch (error) {
      if (Boom.isBoom(error, statusCodes.notFound) && selection.area !== ALL_OF_ENGLAND) {
        return redirectWithErrors([missingAreaError(selection.area)])
      }

      throw error
    }

    return downloadResponse(request, h, file, {
      contentType: formats[selection.format].contentType,
      fileName: landModelFileName(selection)
    })
  }
}
