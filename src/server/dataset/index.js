import Boom from '@hapi/boom'
import Validate from '@hapi/validate'

import { config } from '../../config/config.js'
import { getCacheEngine } from '../common/helpers/session-cache/cache-engine.js'
import { datasetController, downloadController, landModelDownloadController } from './controller.js'

const FILE_SIZES_CACHE = 'dataset-file-sizes'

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
    async register (server) {
      await server.cache.provision({
        name: FILE_SIZES_CACHE,
        engine: getCacheEngine(FILE_SIZES_CACHE, config.get('session.cache.engine'))
      })
      const fileSizes = server.cache({
        cache: FILE_SIZES_CACHE,
        segment: 'dataset-file-sizes',
        expiresIn: config.get('dash.fileSizesCacheTtl')
      })
      server.decorate('server', 'datasetFileSizes', fileSizes)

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
