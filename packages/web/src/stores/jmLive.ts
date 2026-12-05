import { defineStore } from 'pinia'
import { useJmTasksStore } from './jmTasks'

const PHASE: Record<string, string> = {
  FETCH_COMIC: 'fetch_comic',
  SYNC_LOCAL_TO_DB: 'sync_local_to_db',
  SYNC_DB_TO_LOCAL: 'sync_db_to_local',
}
const STATE = {
  WAITING: 'waiting',
  START: 'start',
  RUNNING: 'running',
  SUCCESS: 'success',
  ERROR: 'error',
}

function emptySyncSlot() {
  return { busy: false, complete: 0, total: 0 }
}

function pickNum(v: any, fallback?: number): number {
  return v != null && Number.isFinite(Number(v)) ? Number(v) : fallback ?? 0
}

export interface SyncSlot {
  busy: boolean
  complete: number
  total: number
}

export const useJmLiveStore = defineStore('jm-live', {
  state: () => ({
    lastPayload: null as any,
    zipByKey: {} as Record<string, any>,
    syncLocalToDb: emptySyncSlot() as SyncSlot,
    syncDbToLocal: emptySyncSlot() as SyncSlot,
    dataVersion: 0,
    /** 单本简介刮削的逐源进度，由全局 WS 推送 */
    scrapeProgress: null as any,
    /** 每本当前正在刮削的源 id（并行刮削，同一时刻可能有多个） */
    scrapeRunning: {} as Record<number, string[]>,
  }),
  getters: {
    queueCount() {
      return useJmTasksStore().queueCount
    },
    downloadBusy() {
      return useJmTasksStore().downloadBusy
    },
  },
  actions: {
    ingestWsPayload(raw: any) {
      this.lastPayload = raw
      if (!raw || typeof raw !== 'object') return
      if (raw.type === 'scrape-progress') {
        this.scrapeProgress = raw
        this.trackScrapeRunning(raw)
        return
      }
      if (raw.phase === PHASE.SYNC_LOCAL_TO_DB) { this.applySyncSlot('syncLocalToDb', raw); return }
      if (raw.phase === PHASE.SYNC_DB_TO_LOCAL) { this.applySyncSlot('syncDbToLocal', raw); return }
      // 旧 FETCH_COMIC 进度由 taskManager 接管，此处忽略
    },
    applySyncSlot(key: 'syncLocalToDb' | 'syncDbToLocal', raw: any) {
      const complete = pickNum(raw.complete, 0)
      const total = pickNum(raw.total, 0)
      const st = raw.state
      if (st === STATE.SUCCESS || st === STATE.ERROR) { this[key] = { busy: false, complete, total }; return }
      this[key] = { busy: true, complete, total }
    },
    clearZipByKey() { this.zipByKey = {} },
    clearScrapeProgress() { this.scrapeProgress = null; this.scrapeRunning = {} },
    /** 并行刮削：按 start/done/finished 维护「正在跑」的源集合，供页面逐源显示加载态 */
    trackScrapeRunning(raw: any) {
      const cid = Number(raw?.comicId) || 0
      if (!cid) return
      const cur = this.scrapeRunning[cid] || []
      let next = cur
      if (raw.phase === 'start' && raw.source) {
        if (!cur.includes(raw.source)) next = [...cur, raw.source]
      } else if (raw.phase === 'done' && raw.source) {
        next = cur.filter((id) => id !== raw.source)
      } else if (raw.phase === 'finished') {
        next = []
      }
      if (next !== cur) this.scrapeRunning = { ...this.scrapeRunning, [cid]: next }
    },
    bumpDataVersion() { this.dataVersion++ },
  },
})
