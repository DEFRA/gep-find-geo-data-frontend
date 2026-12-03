import { healthController, profileController, statsController } from './controller.js'

export const health = {
  plugin: {
    name: 'health',
    register (server) {
      server.route({
        method: 'GET',
        path: '/health',
        ...healthController
      })
      server.route({
        method: 'GET',
        path: '/health/stats',
        ...statsController
      })
      server.route({
        method: 'GET',
        path: '/health/profile',
        ...profileController
      })
    }
  }
}
