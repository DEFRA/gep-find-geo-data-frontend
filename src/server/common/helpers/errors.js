import { statusCodes } from '../constants/status-codes.js'

function statusCodeMessage (statusCode) {
  switch (statusCode) {
    case statusCodes.notFound:
      return 'Page not found'
    case statusCodes.forbidden:
      return 'Forbidden'
    case statusCodes.unauthorized:
      return 'Unauthorized'
    case statusCodes.badRequest:
      return 'Bad Request'
    default:
      return 'Something went wrong'
  }
}

/**
 * @param {import('@hapi/hapi').ResponseObject} errorResponse
 * @param {import('@hapi/boom').Boom} boom
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function withBoomHeaders (errorResponse, boom) {
  for (const [name, value] of Object.entries(boom.output.headers)) {
    errorResponse.header(name, String(value))
  }

  return errorResponse
}

export function catchAll (request, h) {
  const { response } = request

  if (!('isBoom' in response)) {
    return h.continue
  }

  const statusCode = response.output.statusCode
  const errorMessage = statusCodeMessage(statusCode)

  if (statusCode >= statusCodes.internalServerError) {
    request.logger.error(response?.stack)
  }

  const accept = request.headers.accept || ''
  if (accept.includes('application/json')) {
    return withBoomHeaders(
      h
        .response({ statusCode, error: errorMessage })
        .code(statusCode)
        .type('application/json'),
      response
    )
  }

  return withBoomHeaders(
    h
      .view('error/index', {
        pageTitle: errorMessage,
        heading: statusCode,
        message: errorMessage
      })
      .code(statusCode),
    response
  )
}
