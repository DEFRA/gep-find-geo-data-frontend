import { formatFileSize } from './format-file-size.js'

describe('#formatFileSize', () => {
  test.each([
    [0, '0 bytes'],
    [1, '1 byte'],
    [41, '41 bytes'],
    [1023, '1,023 bytes'],
    [1024, '1 KB'],
    [1536, '1.5 KB'],
    [20 * 1024 * 1024, '20 MB'],
    [592_445_440, '565 MB'],
    [1024 * 1024 * 1024 - 1, '1 GB'],
    [1.25 * 1024 ** 3, '1.3 GB']
  ])('formats %d bytes as %s', (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected)
  })

  test.each([null, undefined, -1, Number.NaN])('is empty for %s', (bytes) => {
    expect(formatFileSize(bytes)).toBe('')
  })
})
