import Boom from '@hapi/boom'
import Validate from '@hapi/validate'

import { datasetController, downloadController, landModelDownloadController } from './controller.js'

const validateId = {
  params: Validate.object({
    id: Validate.string().guid().required()
  }),
  failAction: () => {
    throw Boom.notFound()
  }
}

// The controller serves ranges from Azure, Hapi's own would re-read the file from 0
const fileResponse = { ranges: false }

export const dataset = {
  plugin: {
    name: 'dataset',
    register (server) {
      server.route([
        {
          method: 'GET',
          path: '/dataset/{id}',
          options: {
            validate: validateId
          },
          ...datasetController
        },
        {
          method: 'GET',
          path: '/dataset/{id}/land-model-download',
          options: {
            validate: validateId,
            response: fileResponse
          },
          ...landModelDownloadController
        }
      ])
    }
  }
}

export const download = {
  plugin: {
    name: 'download',
    register (server) {
      server.route([
        {
          method: 'GET',
          path: '/dataset/download/{id}/{fileName}',
          options: {
            validate: {
              failAction: () => {
                throw Boom.notFound()
              }
            },
            response: fileResponse
          },
          ...downloadController
        }
      ])
    }
  }
}
