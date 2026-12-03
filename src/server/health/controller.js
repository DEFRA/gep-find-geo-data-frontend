import { Session } from 'node:inspector/promises'
import { PerformanceObserver, performance } from 'node:perf_hooks'
import { setTimeout } from 'node:timers/promises'

import { statusCodes } from '../common/constants/status-codes.js'

const SAMPLE_MS = 5000
const PROFILE_MS = 10000
const MB = 1024 * 1024

const percent = (part, whole) => Number((part / whole * 100).toFixed(1))

/**
 * A generic health-check endpoint. Used by the platform to check if the service is up and handling requests.
 */
export const healthController = {
  options: {
    auth: false
  },
  handler (_request, h) {
    return h.response({ message: 'success' }).code(statusCodes.ok)
  }
}

// TODO: remove me, temp debugging endpoint
export const statsController = {
  options: {
    auth: false
  },
  async handler (_request, h) {
    let gcMs = 0
    const sumGc = (entries) => {
      for (const entry of entries) {
        gcMs += entry.duration
      }
    }
    const gc = new PerformanceObserver((list) => sumGc(list.getEntries()))
    gc.observe({ entryTypes: ['gc'] })

    const startedAt = performance.now()
    const cpuStart = process.cpuUsage()
    const eventLoopStart = performance.eventLoopUtilization()
    await setTimeout(SAMPLE_MS)
    const cpu = process.cpuUsage(cpuStart)
    const eventLoop = performance.eventLoopUtilization(eventLoopStart)
    const elapsedMs = performance.now() - startedAt

    sumGc(gc.takeRecords())
    gc.disconnect()

    const memory = process.memoryUsage()

    return h.response({
      sampleSeconds: Number((elapsedMs / 1000).toFixed(2)),
      cpuPercentOfCore: percent((cpu.user + cpu.system) / 1000, elapsedMs),
      eventLoopPercent: percent(eventLoop.utilization, 1),
      gcPercent: percent(gcMs, elapsedMs),
      memoryMb: {
        rss: Math.round(memory.rss / MB),
        heapUsed: Math.round(memory.heapUsed / MB),
        external: Math.round(memory.external / MB)
      }
    })
  }
}

// TODO: remove me, temp debugging endpoint
export const profileController = {
  options: {
    auth: false
  },
  async handler (_request, h) {
    const session = new Session()
    session.connect()

    try {
      await session.post('Profiler.enable')
      await session.post('Profiler.start')
      await setTimeout(PROFILE_MS)
      const { profile } = await session.post('Profiler.stop')

      return h
        .response(JSON.stringify(profile))
        .type('application/json')
        .header('Content-Disposition', 'attachment; filename="node.cpuprofile"')
    } finally {
      session.disconnect()
    }
  }
}
