import { defineStore } from 'pinia'
import { getJson, postJson } from '@/api'
import type { AutomationSnapshot } from '@/types'

const EMPTY_COUNTS = { total: 0, complete: 0, pending: 0, todayComplete: 0, cooling: 0, nextCooldownAt: null }
const EMPTY_SETTINGS = {
  enabled: false,
  sortBy: 'create_time',
  direction: 'asc',
  batchSize: 1,
  cooldownMinutes: 30,
  intervalSeconds: 20,
  idleCheckSeconds: 300,
}

function emptySnapshot(): AutomationSnapshot {
  return {
    settings: { ...EMPTY_SETTINGS },
    status: 'paused',
    current: null,
    counts: { ...EMPTY_COUNTS },
    sources: { total: 0, enabled: 0, list: [] },
    queue: [],
    recentRuns: [],
    avgDuration: 0,
    nextCheckAt: 0,
    lastError: '',
    updatedAt: 0,
  }
}

export const useAutomationStore = defineStore('automation', {
  state: () => ({
    snapshot: emptySnapshot(),
    loaded: false,
    loading: false,
    drawerOpen: false,
    runsOpen: false,
    runs: [] as any[],
    runsLoading: false,
    error: '',
  }),
  getters: {
    settings: (s) => s.snapshot?.settings || { ...EMPTY_SETTINGS },
    status: (s) => s.snapshot?.status || 'paused',
    current: (s) => s.snapshot?.current || null,
    counts: (s) => s.snapshot?.counts || { ...EMPTY_COUNTS },
    sources: (s) => s.snapshot?.sources || { total: 0, enabled: 0, list: [] },
    queue: (s) => s.snapshot?.queue || [],
    recentRuns: (s) => s.snapshot?.recentRuns || [],
    running: (s) => s.snapshot?.status === 'running' || !!s.snapshot?.current,
    statusText: (s) => {
      const map: Record<string, string> = {
        running: '运行中',
        idle: '空闲',
        cooling: '冷却中',
        paused: '已暂停',
        blocked: '未配置源',
      }
      return map[String(s.snapshot?.status || 'paused')] || '已暂停'
    },
    pillText: (s) => {
      const st = String(s.snapshot?.status || 'paused')
      const cur = s.snapshot?.current
      if (st === 'running' && cur) {
        const total = Number(cur.total) || Number(s.snapshot?.sources?.enabled) || 0
        return `自动化 ${Number(cur.index) || 0}/${total || '—'}`
      }
      if (st === 'running') return '自动化 运行中'
      if (st === 'idle') return '自动化 空闲'
      if (st === 'cooling') return '自动化 冷却'
      if (st === 'blocked') return '自动化 未配置源'
      return '自动化 已暂停'
    },
  },
  actions: {
    applySnapshot(snap: Partial<AutomationSnapshot> | null) {
      if (!snap || typeof snap !== 'object') return
      const prev = this.snapshot || emptySnapshot()
      this.snapshot = {
        ...prev,
        ...snap,
        settings: { ...prev.settings, ...(snap.settings || {}) },
        counts: { ...prev.counts, ...(snap.counts || {}) },
        sources: snap.sources || prev.sources,
        // 进度事件只带 current/counts，不能让旧的队列被 undefined 清空
        queue: Array.isArray(snap.queue) ? snap.queue : prev.queue,
        recentRuns: Array.isArray(snap.recentRuns) ? snap.recentRuns : prev.recentRuns,
      }
    },
    ingestWs(raw: any) {
      if (!raw || raw.type !== 'automation' || !raw.snapshot) return
      this.applySnapshot(raw.snapshot)
    },
    async load() {
      this.loading = true
      this.error = ''
      try {
        const j = await getJson('/automation')
        if (!j?.ok) throw new Error(j?.message || '读取自动化任务失败')
        const snap = { ...j }
        delete snap.ok
        this.applySnapshot(snap)
        this.loaded = true
      } catch (e: any) {
        this.error = String(e?.message || e)
      } finally {
        this.loading = false
      }
    },
    async saveSettings(patch: Record<string, any>) {
      const j = await postJson('/automation/settings', patch)
      if (!j?.ok) throw new Error(j?.message || '保存自动化规则失败')
      await this.load()
      return j.settings
    },
    async toggle(enabled: boolean) {
      const j = await postJson('/automation/toggle', { enabled })
      if (!j?.ok) throw new Error(j?.message || '切换自动化任务失败')
      await this.load()
      return j
    },
    async runNow() {
      const j = await postJson('/automation/run-now')
      if (!j?.ok) throw new Error(j?.message || '触发自动化任务失败')
      return j
    },
    async loadRuns() {
      this.runsLoading = true
      try {
        const j = await getJson('/automation/runs?limit=50')
        this.runs = j?.ok && Array.isArray(j.list) ? j.list : []
      } catch {
        this.runs = []
      } finally {
        this.runsLoading = false
      }
    },
    openDrawer() { this.drawerOpen = true },
    closeDrawer() { this.drawerOpen = false },
  },
})
