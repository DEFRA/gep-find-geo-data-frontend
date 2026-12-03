import { Session } from 'node:inspector/promises'
import { PerformanceObserver, constants, performance } from 'node:perf_hooks'
import { setImmediate, setTimeout } from 'node:timers/promises'
import { getHeapStatistics } from 'node:v8'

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

const gcKinds = {
  [constants.NODE_PERFORMANCE_GC_MINOR]: 'minor',
  [constants.NODE_PERFORMANCE_GC_MAJOR]: 'major',
  [constants.NODE_PERFORMANCE_GC_INCREMENTAL]: 'incremental',
  [constants.NODE_PERFORMANCE_GC_WEAKCB]: 'weakcb'
}

// TODO: remove me, temp debugging endpoint
export const statsController = {
  options: {
    auth: false
  },
  async handler (_request, h) {
    const gcEntries = []
    const observer = new PerformanceObserver((list) => {
      gcEntries.push(...list.getEntries())
    })
    observer.observe({ entryTypes: ['gc'] })

    try {
      const startedAt = performance.now()
      const cpuStart = process.cpuUsage()
      const threadStart = process.threadCpuUsage()
      const eventLoopStart = performance.eventLoopUtilization()
      await setTimeout(SAMPLE_MS)
      const cpu = process.cpuUsage(cpuStart)
      const thread = process.threadCpuUsage(threadStart)
      const eventLoop = performance.eventLoopUtilization(eventLoopStart)
      const endedAt = performance.now()
      const elapsedMs = endedAt - startedAt

      // Allow Node to deliver GC entries queued near the end of the sample.
      await setImmediate()
      gcEntries.push(...observer.takeRecords())

      const gc = {}
      let gcMs = 0
      for (const entry of gcEntries) {
        const duration = Math.min(entry.startTime + entry.duration, endedAt) - Math.max(entry.startTime, startedAt)
        if (duration <= 0) {
          continue
        }

        const kind = gcKinds[entry.detail?.kind] ?? 'other'
        gc[kind] ??= { count: 0, ms: 0, maxMs: 0 }
        gc[kind].count++
        gc[kind].ms += duration
        gc[kind].maxMs = Math.max(gc[kind].maxMs, duration)
        gcMs += duration
      }

      const ms = (value) => Number(value.toFixed(1))
      const memory = process.memoryUsage()
      const { heap_size_limit: heapLimit } = getHeapStatistics()

      return h.response({
        sampleSeconds: Number((elapsedMs / 1000).toFixed(2)),
        nodeVersion: process.version,
        cpuPercentOfCore: percent((cpu.user + cpu.system) / 1000, elapsedMs),
        cpuMs: { user: ms(cpu.user / 1000), system: ms(cpu.system / 1000) },
        mainThreadCpuPercent: percent((thread.user + thread.system) / 1000, elapsedMs),
        eventLoopPercent: percent(eventLoop.utilization, 1),
        eventLoopActiveMs: ms(eventLoop.active),
        gcPercent: percent(gcMs, elapsedMs),
        gc: Object.fromEntries(Object.entries(gc).map(([kind, stats]) => [kind, {
          count: stats.count,
          ms: ms(stats.ms),
          maxMs: ms(stats.maxMs)
        }])),
        memoryMb: {
          rss: Math.round(memory.rss / MB),
          heapUsed: Math.round(memory.heapUsed / MB),
          heapLimit: Math.round(heapLimit / MB),
          external: Math.round(memory.external / MB)
        }
      })
    } finally {
      observer.disconnect()
    }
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
