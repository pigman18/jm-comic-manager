import { defineStore } from 'pinia'
import { getJson, postJson, patchJson, delJson } from '@/api'
import type { IngestSnapshot } from '@/types'

const EMPTY_SETTINGS = { enabled: false, intervalSeconds: 20, idleCheckSeconds: 300 }

function emptySnapshot(): IngestSnapshot {
  return {
    settings: { ...EMPTY_SETTINGS },
    status: 'paused',
    current: null,
    blocks: [],
    counts: { blocks: 0, enabledBlocks: 0, totalInserted: 0 },
    runs: [],
    nextCheckAt: 0,
    lastError: '',
    updatedAt: 0,
  }
}

export const useIngestStore = defineStore('ingest', {
  state: () => ({
    snapshot: emptySnapshot(),
    loaded: false,
    loading: false,
    runs: [] as any[],
    runsLoading: false,
    categories: [] as { id: string; label: string; subs: { id: string; label: string }[] }[],
    error: '',
  }),
  getters: {
    settings: (s) => s.snapshot?.settings || { ...EMPTY_SETTINGS },
    status: (s) => s.snapshot?.status || 'paused',
    current: (s) => s.snapshot?.current || null,
    blocks: (s) => s.snapshot?.blocks || [],
    counts: (s) => s.snapshot?.counts || { blocks: 0, enabledBlocks: 0, totalInserted: 0 },
    running: (s) => s.snapshot?.status === 'running',
    statusText: (s) => {
      const map: Record<string, string> = {
        running: '运行中',
        idle: '空闲',
        cooling: '冷却中',
        paused: '已暂停',
      }
      return map[String(s.snapshot?.status || 'paused')] || '已暂停'
    },
    pillText: (s) => {
      const st = String(s.snapshot?.status || 'paused')
      const cur = s.snapshot?.current
      if (st === 'running' && cur) return `入库 · ${cur.label}`
      if (st === 'running') return '入库 运行中'
      if (st === 'idle') return '入库 空闲'
      if (st === 'cooling') return '入库 冷却'
      return '入库 已暂停'
    },
  },
  actions: {
    applySnapshot(snap: Partial<IngestSnapshot> | null) {
      if (!snap || typeof snap !== 'object') return
      const prev = this.snapshot || emptySnapshot()
      this.snapshot = {
        ...prev,
        ...snap,
        settings: { ...prev.settings, ...(snap.settings || {}) },
        counts: { ...prev.counts, ...(snap.counts || {}) },
        blocks: Array.isArray(snap.blocks) ? snap.blocks : prev.blocks,
        runs: Array.isArray(snap.runs) ? snap.runs : prev.runs,
      }
    },
    ingestWs(raw: any) {
      if (!raw || raw.type !== 'ingest' || !raw.snapshot) return
      this.applySnapshot(raw.snapshot)
    },
    async load() {
      this.loading = true
      this.error = ''
      try {
        const j = await getJson('/ingest')
        if (!j?.ok) throw new Error(j?.message || '读取作品入库失败')
        const snap = { ...j }
        delete snap.ok
        this.applySnapshot(snap)
        this.runs = Array.isArray(j.runs) ? j.runs : []
        this.loaded = true
      } catch (e: any) {
        this.error = String(e?.message || e)
      } finally {
        this.loading = false
      }
    },
    async saveSettings(patch: Record<string, any>) {
      const j = await postJson('/ingest/settings', patch)
      if (!j?.ok) throw new Error(j?.message || '保存入库规则失败')
      await this.load()
      return j.settings
    },
    async toggle(enabled: boolean) {
      const j = await postJson('/ingest/toggle', { enabled })
      if (!j?.ok) throw new Error(j?.message || '切换入库任务失败')
      await this.load()
      return j
    },
    async runNow() {
      const j = await postJson('/ingest/run-now')
      if (!j?.ok) throw new Error(j?.message || '触发入库任务失败')
      return j
    },
    async createBlock(body: Record<string, any>) {
      const j = await postJson('/ingest/blocks', body)
      if (!j?.ok) throw new Error(j?.message || '添加块失败')
      await this.load()
      return j.block
    },
    async updateBlock(id: number, body: Record<string, any>) {
      const j = await patchJson(`/ingest/blocks/${id}`, body)
      if (!j?.ok) throw new Error(j?.message || '修改块失败')
      await this.load()
      return j.block
    },
    async deleteBlock(id: number) {
      const j = await delJson(`/ingest/blocks/${id}`)
      if (!j?.ok) throw new Error(j?.message || '删除块失败')
      await this.load()
    },
    async loadRuns() {
      this.runsLoading = true
      try {
        const j = await getJson('/ingest/runs?limit=50')
        this.runs = j?.ok && Array.isArray(j.list) ? j.list : []
      } catch {
        this.runs = []
      } finally {
        this.runsLoading = false
      }
    },
    async loadCategories() {
      if (this.categories.length) return this.categories
      try {
        const j = await getJson('/ingest/categories')
        this.categories = j?.ok && Array.isArray(j.list) ? j.list : []
      } catch {
        this.categories = []
      }
      return this.categories
    },
  },
})
