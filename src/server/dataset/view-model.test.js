import { buildViewModel } from './view-model.js'

const landModelViewerUrl = 'https://land-model-viewer.example.test'

/**
 * @param {object} overrides
 * @returns {import('../common/services/geonetwork/client.js').MetadataRecord}
 */
function baseRecord (overrides = {}) {
  return {
    id: 'abc',
    title: 'Test',
    links: [],
    ...overrides
  }
}

describe('#dataset view-model', () => {
  test('links to the dataset on the map', () => {
    const { mapHref } = buildViewModel(baseRecord({
      id: '123e4567-e89b-12d3-a456-426614174000',
      catalogueCategories: ['otherCat']
    }), landModelViewerUrl)
    expect(mapHref).toBe('https://land-model-viewer.example.test/?dataset=123e4567-e89b-12d3-a456-426614174000')
  })

  test('omits the map link for reference datasets', () => {
    const { mapHref } = buildViewModel(baseRecord({ catalogueCategories: ['referenceDatasets'] }), landModelViewerUrl)
    expect(mapHref).toBeNull()
  })

  test('omits the download link for restricted download datasets', () => {
    const { downloadable } = buildViewModel(baseRecord({ catalogueCategories: ['restrictedDownloadDatasets'] }), landModelViewerUrl)
    expect(downloadable).toBeFalsy()
  })

  test('URLs without file extensions go to service links', () => {
    const record = baseRecord({
      links: [
        { url: 'https://example.com/spatialdata/wms', name: 'WMS service', description: '' },
        { url: 'https://example.com/explore/abc?download=true', name: 'Download AOI', description: '' },
        { url: 'https://example.com/FeatureServer', name: 'ESRI', description: '' }
      ]
    })

    const { serviceLinks } = buildViewModel(record, landModelViewerUrl)
    expect(serviceLinks).toHaveLength(3)
  })

  test('extracts format from URL path extension', () => {
    const record = baseRecord({
      links: [
        { url: 'https://example.com/files/data.zip', name: 'data', description: '' },
        { url: 'https://example.com/files/report.pdf', name: 'report', description: '' }
      ]
    })

    const { downloadLinks } = buildViewModel(record, landModelViewerUrl)
    expect(downloadLinks).toHaveLength(2)
    expect(downloadLinks[0].format).toBe('ZIP')
    expect(downloadLinks[1].format).toBe('PDF')
  })

  test('falls back to name when URL path has no extension', () => {
    const record = baseRecord({
      links: [
        { url: 'https://example.com/api/file/download?fileName=data.gdb', name: 'data.gdb.zip', description: '' },
        { url: 'https://example.com/api/file/download?fileName=report', name: 'report.pdf', description: '' },
        { url: 'https://example.com/api/file/download?fileName=style', name: 'style.lyrx', description: '' }
      ]
    })

    const { downloadLinks } = buildViewModel(record, landModelViewerUrl)
    expect(downloadLinks).toHaveLength(3)
    expect(downloadLinks[0].format).toBe('File geodatabase')
    expect(downloadLinks[1].format).toBe('PDF')
    expect(downloadLinks[2].format).toBe('LYRX')
  })

  test('labels formats by file type, using the inner type of zipped files', () => {
    const names = [
      'data.gdb.zip',
      'data.geojson.zip',
      'data.gpkg.zip',
      'data.shp.zip',
      'style.tif.lyrx',
      'ReadMe.xlsx',
      'archive.zip',
      'notes.odt'
    ]
    const record = baseRecord({
      links: names.map((name) => ({ url: `https://example.com/files/${name}`, name, description: '' }))
    })

    const { downloadLinks } = buildViewModel(record, landModelViewerUrl)
    expect(downloadLinks.map((link) => link.format)).toEqual([
      'File geodatabase',
      'GeoJSON',
      'GeoPackage',
      'Shapefile',
      'LYRX',
      'Excel Spreadsheet',
      'ZIP',
      'ODT'
    ])
  })

  test('prefers the most specific format across URL, fileName query and name', () => {
    const record = baseRecord({
      links: [
        { url: 'https://example.com/files/12345.zip', name: 'flood.gdb.zip', description: '' },
        { url: 'https://example.com/api/file/download?fileName=flood.gpkg.zip', name: 'Flood extents', description: '' }
      ]
    })

    const { downloadLinks } = buildViewModel(record, landModelViewerUrl)
    expect(downloadLinks.map((link) => link.format)).toEqual(['File geodatabase', 'GeoPackage'])
  })

  test('ignores full stops in link names that are not known formats', () => {
    const record = baseRecord({
      links: [
        { url: 'https://example.com/wms', name: 'Flood Zones v2.1 WMS', description: '' },
        { url: 'https://example.com/metadata', name: 'Source metadata (see gov.uk)', description: '' },
        { url: 'https://example.com/about', name: 'See data.gov.uk', description: '' }
      ]
    })

    const { serviceLinks, downloadLinks } = buildViewModel(record, landModelViewerUrl)
    expect(serviceLinks).toHaveLength(3)
    expect(downloadLinks).toHaveLength(0)
  })

  test('treats versioned URL paths as service links, not downloads', () => {
    const record = baseRecord({
      links: [
        { url: 'https://example.com/service/v1.0', name: 'API v1.0', description: '' },
        { url: 'https://example.com/ogc/wcs?version=2.0.1', name: 'WCS', description: '' }
      ]
    })

    const { serviceLinks, downloadLinks } = buildViewModel(record, landModelViewerUrl)
    expect(serviceLinks).toHaveLength(2)
    expect(downloadLinks).toHaveLength(0)
  })

  test('adds known file sizes to download links', () => {
    const record = {
      ...baseRecord(),
      links: [
        { url: 'https://example.com/data.zip', name: 'data.zip', description: '' },
        { url: 'https://example.com/guide.pdf', name: 'guide.pdf', description: '' }
      ]
    }

    const { downloadLinks } = buildViewModel(record, landModelViewerUrl, {}, new Map([['data.zip', 1024]]))
    expect(downloadLinks.map((link) => link.size)).toEqual([1024, null])
  })

  test('handles records with no links', () => {
    const { serviceLinks, downloadLinks } = buildViewModel(baseRecord(), landModelViewerUrl)
    expect(serviceLinks).toEqual([])
    expect(downloadLinks).toEqual([])
  })

  test('handles records with undefined links', () => {
    const { serviceLinks, downloadLinks } = buildViewModel(baseRecord({ links: undefined }), landModelViewerUrl)
    expect(serviceLinks).toEqual([])
    expect(downloadLinks).toEqual([])
  })

  test('rejects metadata links with unsafe URL schemes', () => {
    const record = baseRecord({
      links: [
        { url: 'https://example.com/spatialdata/wms', name: 'WMS service', description: '' },
        { url: 'http://example.com/files/data.zip', name: 'data', description: '' },
        { url: 'javascript:alert(1)', name: 'unsafe script', description: '' },
        { url: 'data:text/html,<script>alert(1)</script>', name: 'unsafe data', description: '' },
        { url: 'mailto:test@example.gov.uk', name: 'email', description: '' },
        { url: '/relative/path', name: 'relative', description: '' },
        { url: '', name: 'empty', description: '' }
      ]
    })

    const { serviceLinks, downloadLinks } = buildViewModel(record, landModelViewerUrl)
    expect(serviceLinks).toEqual([
      { url: 'https://example.com/spatialdata/wms', name: 'WMS service', description: '' }
    ])
    expect(downloadLinks).toEqual([
      { url: 'http://example.com/files/data.zip', name: 'data', description: '', format: 'ZIP', size: null }
    ])
  })

  test('builds a coordinate reference system href only for safe URLs', () => {
    const safe = buildViewModel(baseRecord({
      coordinateReferenceSystem: 'http://www.opengis.net/def/crs/EPSG/0/27700'
    }), landModelViewerUrl)
    const unsafe = buildViewModel(baseRecord({
      coordinateReferenceSystem: 'javascript:alert(1)'
    }), landModelViewerUrl)

    expect(safe.coordinateReferenceSystemHref).toBe('http://www.opengis.net/def/crs/EPSG/0/27700')
    expect(unsafe.coordinateReferenceSystemHref).toBeNull()
  })

  test('builds the licence href from a safe anchor link', () => {
    const linked = buildViewModel(baseRecord({
      licence: { text: 'Ordnance Survey Licensing Agreement', link: 'https://example.com/licence' }
    }), landModelViewerUrl)
    const unlinked = buildViewModel(baseRecord({
      licence: { text: 'Restricted access - contact publisher', link: null }
    }), landModelViewerUrl)
    const unsafe = buildViewModel(baseRecord({
      licence: { text: 'Unsafe', link: 'javascript:alert(1)' }
    }), landModelViewerUrl)
    const missing = buildViewModel(baseRecord(), landModelViewerUrl)

    expect(linked.licence).toEqual({
      text: 'Ordnance Survey Licensing Agreement',
      href: 'https://example.com/licence'
    })
    expect(unlinked.licence).toEqual({ text: 'Restricted access - contact publisher', href: null })
    expect(unsafe.licence).toEqual({ text: 'Unsafe', href: null })
    expect(missing.licence).toBeNull()
  })

  test('builds use limitation hrefs from safe anchor links', () => {
    const { useLimitations } = buildViewModel(baseRecord({
      useLimitation: [
        { text: 'Licence terms apply', link: 'https://example.com/licence' },
        { text: 'Search', link: 'www.example.co.uk' },
        { text: 'Unsafe', link: 'javascript:alert(1)' },
        { text: 'Cite https://doi.org/10.5285/abc', link: null }
      ]
    }), landModelViewerUrl)

    expect(useLimitations).toEqual([
      { text: 'Licence terms apply', href: 'https://example.com/licence' },
      { text: 'Search', href: 'http://www.example.co.uk' },
      { text: 'Unsafe', href: null },
      { text: 'Cite https://doi.org/10.5285/abc', href: null }
    ])
  })

  test('builds category and keyword filter links', () => {
    const record = baseRecord({
      categories: ['Environment', 'Elevation', 'environment'],
      keywords: ['Habitats and biotopes', 'landscape', 'landscape']
    })

    const { categoryLinks, keywordLinks } = buildViewModel(record, landModelViewerUrl)
    expect(categoryLinks).toEqual([
      { text: 'Environment', href: '/search?category=Environment' },
      { text: 'Elevation', href: '/search?category=Elevation' }
    ])
    expect(keywordLinks).toEqual([
      { text: 'Habitats and biotopes', href: '/search?keyword=Habitats+and+biotopes' },
      { text: 'landscape', href: '/search?keyword=landscape' }
    ])
  })
})
