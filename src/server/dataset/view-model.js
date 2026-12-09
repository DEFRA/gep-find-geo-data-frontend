import { fileFormat } from '../common/constants/file-formats.js'
import { kindFromCategories } from './land-model/downloads.js'
import { buildLandModelDownload } from './land-model/view-model.js'

/**
 * @param {string} value
 * @returns {URL | null}
 */
function parseUrl (value) {
  if (!URL.canParse(value)) {
    return null
  }

  return new URL(value)
}

/**
 * Checks the URL path, its `fileName` query value and the link name, preferring
 * the most specific format, e.g. `flood.gdb.zip` over a plain `12345.zip`.
 * The name is free text, so only known formats count there.
 * @param {import('../common/services/geonetwork/client.js').MetadataLink} link
 * @returns {string}
 */
function extractFormat (link) {
  const url = parseUrl(link.url)
  const nameFormat = fileFormat(link.name)
  const formats = [
    fileFormat(url?.pathname),
    fileFormat(url?.searchParams.get('fileName')),
    nameFormat?.known ? nameFormat : null
  ].filter((format) => format !== null)
  if (!formats.length) {
    return ''
  }

  const specific = formats.find((format) => format.known && format.extension !== 'zip')
  return (specific ?? formats[0]).label
}

/**
 * @param {import('../common/services/geonetwork/client.js').MetadataLink} link
 * @returns {boolean}
 */
function hasSafeUrl (link) {
  return Boolean(safeUrl(link.url))
}

/**
 * @param {string} value
 * @returns {string | null}
 */
function safeUrl (value) {
  const url = parseUrl(value)
  if (!url) {
    return null
  }

  return url.protocol === 'http:' || url.protocol === 'https:' ? value : null
}

/**
 * @param {string} name
 * @param {string} value
 * @returns {string}
 */
function searchHref (name, value) {
  const params = new URLSearchParams()
  params.set(name, value)
  return `/search?${params.toString()}`
}

/**
 * @param {string[]} values
 * @param {string} filterName
 * @returns {{ text: string, href: string }[]}
 */
function tagLinks (values, filterName) {
  const seen = new Set()
  const links = []
  for (const value of values) {
    const key = value?.toLowerCase()
    if (!key || seen.has(key)) {
      continue
    }

    seen.add(key)
    links.push({
      text: value,
      href: searchHref(filterName, value)
    })
  }
  return links
}

/**
 * @param {string} datasetId
 * @param {string} landModelViewerUrl
 * @returns {string}
 */
function mapHref (datasetId, landModelViewerUrl) {
  const url = new URL('/', landModelViewerUrl)
  url.searchParams.set('dataset', datasetId)
  return url.href
}

/**
 * Ensure link has protocol to avoid relative links.
 * @param {string} value
 * @returns {string | null}
 */
function anchorHref (value) {
  if (URL.canParse(value)) {
    return safeUrl(value)
  }

  return safeUrl(`http://${value}`)
}

/**
 * @param {import('../common/services/geonetwork/client.js').LinkedText} entry
 * @returns {{ text: string, href: string | null }}
 */
function linkedTextItem ({ text, link }) {
  return { text, href: link ? anchorHref(link) : null }
}

/**
 * @param {import('../common/services/geonetwork/client.js').MetadataRecord} record
 * @returns {boolean}
 */
function canViewOnMap (record) {
  return !record.catalogueCategories?.includes('referenceDatasets')
}

/**
 * @param {import('../common/services/geonetwork/client.js').MetadataRecord} record
 * @returns {boolean}
 */
function canDownload (record) {
  return !record.catalogueCategories?.includes('restrictedDownloadDatasets')
}

/**
 * @param {import('../common/services/geonetwork/client.js').MetadataRecord} record
 * @returns {import('./land-model/downloads.js').LandModelKind | null}
 */
function landModelKind (record) {
  return kindFromCategories(record.catalogueCategories)
}

/**
 * @typedef {Object} LandModelRequest
 * @property {Record<string, unknown>} [query]
 * @property {import('./land-model/selection.js').LandModelError[]} [errors]
 */

/**
 * @param {import('../common/services/geonetwork/client.js').MetadataRecord} record
 * @param {LandModelRequest} landModel
 * @returns {import('./land-model/view-model.js').LandModelDownload | null}
 */
function landModelDownloadFor (record, { query, errors }) {
  const kind = canDownload(record) ? landModelKind(record) : null
  if (!kind) {
    return null
  }

  return buildLandModelDownload({ recordId: record.id, kind, query, errors })
}

/**
 * @param {import('../common/services/geonetwork/client.js').MetadataRecord} record
 * @param {Map<string, number>} fileSizes link name => bytes
 */
function splitLinks (record, fileSizes) {
  const serviceLinks = []
  const downloadLinks = []

  for (const link of (record.links ?? []).filter(hasSafeUrl)) {
    const format = extractFormat(link)
    if (format) {
      downloadLinks.push({ ...link, format, size: fileSizes.get(link.name) ?? null })
    } else {
      serviceLinks.push(link)
    }
  }

  return { serviceLinks, downloadLinks }
}

/**
 * @param {import('../common/services/geonetwork/client.js').MetadataRecord} record
 * @param {string} landModelViewerUrl
 * @param {LandModelRequest} [landModel]
 * @param {Map<string, number>} [fileSizes] link name => bytes
 * @returns {object}
 */
function buildViewModel (record, landModelViewerUrl, landModel = {}, fileSizes = new Map()) {
  const { serviceLinks, downloadLinks } = splitLinks(record, fileSizes)

  const landModelDownload = landModelDownloadFor(record, landModel)

  return {
    pageTitle: landModelDownload?.errorSummary ? `Error: ${record.title}` : record.title,
    heading: record.title,
    record,
    mapHref: canViewOnMap(record) ? mapHref(record.id, landModelViewerUrl) : null,
    downloadable: canDownload(record),
    landModelDownload,
    serviceLinks,
    downloadLinks,
    licence: record.licence ? linkedTextItem(record.licence) : null,
    useLimitations: (record.useLimitation ?? []).map(linkedTextItem),
    coordinateReferenceSystemHref: safeUrl(record.coordinateReferenceSystem),
    categoryLinks: tagLinks(record.categories ?? [], 'category'),
    keywordLinks: tagLinks(record.keywords ?? [], 'keyword'),
    breadcrumbs: [
      { text: 'Search', href: '/search' },
      { text: record.title }
    ]
  }
}

export { buildViewModel, canDownload, landModelKind }
