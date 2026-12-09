const UNITS = ['bytes', 'KB', 'MB', 'GB', 'TB']
const STEP = 1024

/**
 * @param {number | null | undefined} bytes
 * @returns {string} e.g `565 MB` or `1.2 GB`, or empty when unknown
 */
export function formatFileSize (bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return ''
  }

  if (bytes === 1) {
    return '1 byte'
  }

  let value = bytes
  let unit = 0
  while (value >= STEP && unit < UNITS.length - 1) {
    value /= STEP
    unit++
  }

  let rounded = unit > 0 && value < 10 ? Math.round(value * 10) / 10 : Math.round(value)
  if (rounded >= STEP && unit < UNITS.length - 1) {
    rounded = 1
    unit++
  }

  return `${rounded.toLocaleString('en-GB')} ${UNITS[unit]}`
}
