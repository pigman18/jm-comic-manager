<template>
  <div class="jmz-page jmz-history-page">
    <div class="jmz-history-header">
      <div class="jmz-history-pagehead">
        <div>
          <p>共 {{ total }} 部 · 已加载 {{ list.length }} 部</p>
        </div>
        <div class="jmz-history-head-actions">
          <n-button size="tiny" quaternary class="jmz-history-clear" :disabled="!total || loading" @click="onClearAll">
            <template #icon><n-icon :component="TrashOutline" /></template>
            <span>清空历史</span>
          </n-button>
        </div>
      </div>
      <section class="jmz-panel jmz-panel--pad jmz-history-bar">
        <div class="jmz-history-toolbar">
          <n-input v-model:value="searchText" size="small" clearable placeholder="搜索标题 / 作者 / 编码" class="jmz-history-search" @keyup.enter="reload" @clear="reload" />
          <n-select v-model:value="sortBy" :options="sortOptions" size="small" class="jmz-history-sort" @update:value="reload" />
        </div>
      </section>
    </div>

    <div class="jmz-history-main" ref="mainScrollRef" @scroll="onScroll">
      <div v-if="loading" class="jmz-history-skeleton" aria-hidden="true">
        <div v-for="i in 8" :key="'hs' + i" class="jmz-history-sk-row">
          <div class="jmz-history-sk-cover" />
          <div class="jmz-history-sk-lines"><span /><span /><span /></div>
        </div>
      </div>
      <RegionError v-if="loadError" :message="loadError" :loading="loading" @retry="reload" />
      <n-empty v-else-if="!list.length" :description="searchText.trim() ? '没有匹配的阅读记录' : '暂无阅读记录'" />
      <div v-else class="jmz-history-groups">
        <section v-for="g in groupedList" :key="g.key" class="jmz-history-group">
          <div class="jmz-history-group-head">{{ g.label }} <span>{{ g.items.length }} 部</span></div>
          <div class="jmz-history-rows">
            <div v-for="c in g.items" :key="`${c.albumId}-${c.episodeId}`" class="jmz-history-row">
              <div class="jmz-history-cover">
                <img :src="c.cover" :alt="c.name" loading="lazy" @load="onCoverLoad(c.id)" @error="onCoverErr($event, c.id)" />
              </div>
              <div class="jmz-history-info">
                <div class="jmz-history-name xxx-text">{{ c.name || `JM${c.albumId}` }}</div>
                <div class="jmz-history-author xxx-text">{{ (c.author && c.author.length) ? c.author.join(' / ') : '未知作者' }}</div>
                <div class="jmz-history-meta">
                  上次阅读 {{ fmtRelative(c.readTime) }} · 第 {{ c.episodeId || 1 }} 话
                  <span class="jmz-history-code">JM{{ c.albumId }}</span>
                </div>
              </div>
              <div class="jmz-history-row-actions">
                <button class="jmz-history-continue-btn" :disabled="!c.canRead" :title="c.canRead ? '继续阅读上次章节' : '该章节尚未下载'" @click.stop="continueRead(c)">
                  <n-icon :component="BookOutline" size="14" />
                  <span>{{ c.canRead ? '继续阅读' : '尚未下载' }}</span>
                </button>
                <button class="jmz-history-del-btn" title="删除记录" @click.stop="onRemove(c)">
                  <n-icon :component="TrashOutline" size="14" />
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
      <div v-if="moreError" class="jmz-history-more"><RegionError :message="moreError" :loading="loadingMore" @retry="loadMore" /></div>
      <div v-else-if="loadingMore" class="jmz-history-more"><n-spin size="small" /> 正在加载更多…</div>
      <div v-else-if="!hasMore && list.length" class="jmz-history-more">已经到底了 · 共 {{ total }} 部</div>
    </div>
  </div>
  <MetaPageDialog v-model:show="metaDialogShow" :num="metaDialogNum" :fetch-remote="false" />
</template>

<script setup lang="ts">
import { ref, shallowRef, reactive, computed, nextTick, watch, onMounted, onActivated } from 'vue'
import { useRouter } from 'vue-router'
import { useMessage, useDialog } from 'naive-ui'
import { BookOutline, TrashOutline } from '@vicons/ionicons5'
import { getJson, delJson } from '@/api'
import type { Comic } from '@/types'
import { pageComicsRef } from '@/utils/pageComics'
import MetaPageDialog from '@/components/MetaPageDialog.vue'
import RegionError from '@/components/RegionError.vue'
import { useZipReader } from '@/composables/useZipReader'
import { useReadStore } from '@/stores/reads'

const router = useRouter()
const message = useMessage()
const dialog = useDialog()
const { openComic } = useZipReader()
const readStore = useReadStore()

const loading = ref(false)
const loadError = ref('')
const moreError = ref('')
const loadingMore = ref(false)
const hasMore = ref(true)
const list = shallowRef<Comic[]>([])
const total = ref(0)
const currentPage = ref(1)
const pageSize = 20
const searchText = ref('')
const sortBy = ref<'read' | 'added'>('read')
const sortOptions = [
  { label: '最近阅读', value: 'read' },
  { label: '最近入库', value: 'added' },
]

const currentPageComics = pageComicsRef('history')
watch(list, (v) => { currentPageComics.value = v }, { immediate: true })
onActivated(() => { currentPageComics.value = list.value })

const coverLoaded = reactive<Record<number, boolean>>({})
const mainScrollRef = ref<HTMLElement | null>(null)
const metaDialogNum = ref(0)
const metaDialogShow = ref(false)
function metaOpen(id: number) { metaDialogNum.value = id; metaDialogShow.value = true }
function filterByAuthor(name: string, ev?: Event) {
  ev?.stopPropagation?.()
  const a = String(name || '').trim()
  if (!a) return
  router.push({ name: 'catalog', query: { author: a, page: '1' } })
}

function onCoverLoad(id: number) { coverLoaded[id] = true }
function onCoverErr(e: Event, id: number) {
  const img = e.target as HTMLImageElement
  if (img && !img.src.includes('data:')) img.style.opacity = '0.25'
  coverLoaded[id] = true
}

const groupedList = computed(() => {
  const groups = new Map<string, { key: string; label: string; items: Comic[] }>()
  const byAdded = sortBy.value === 'added'
  const suffix = byAdded ? ' · 入库' : ' · 阅读'
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000
  for (const c of list.value) {
    const raw = byAdded ? Number((c as any).create_time) : Number((c as any).readTime)
    const t = Number(raw) || 0
    if (!t) {
      const key = byAdded ? 'unknown-added' : 'unknown-read'
      const label = byAdded ? '日期未知 · 入库' : '时间未知 · 阅读'
      const hit = groups.get(key)
      if (hit) hit.items.push(c)
      else groups.set(key, { key, label, items: [c] })
      continue
    }
    const dayStart = new Date(new Date(t * 1000).getFullYear(), new Date(t * 1000).getMonth(), new Date(t * 1000).getDate()).getTime() / 1000
    const diffDays = Math.round((startOfToday - dayStart) / 86400)
    let key: string
    let label: string
    if (diffDays <= 0) { key = 'today'; label = '今天' }
    else if (diffDays === 1) { key = 'yesterday'; label = '昨天' }
    else {
      const d = new Date(t * 1000)
      key = `d-${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
      label = `${d.getMonth() + 1} 月 ${d.getDate()} 日`
    }
    label += suffix
    const hit = groups.get(key)
    if (hit) hit.items.push(c)
    else groups.set(key, { key, label, items: [c] })
  }
  return [...groups.values()]
})

function fmtRelative(ts?: number): string {
  const t = Number(ts) || 0
  if (!t) return ''
  const diff = Date.now() / 1000 - t
  if (diff < 60) return '刚刚'
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`
  if (diff < 86400 * 2) return '昨天'
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} 天前`
  const d = new Date(t * 1000)
  const Y = d.getFullYear()
  const M = String(d.getMonth() + 1).padStart(2, '0')
  const D = String(d.getDate()).padStart(2, '0')
  return `${Y}-${M}-${D}`
}

async function loadHistory(reset = true) {
  if (reset) {
    loading.value = true
    loadError.value = ''
    currentPage.value = 1
    hasMore.value = true
    list.value = []
    for (const k of Object.keys(coverLoaded)) coverLoaded[Number(k)] = false
  } else {
    loadingMore.value = true
    moreError.value = ''
  }
  try {
    const params = new URLSearchParams({
      page: String(currentPage.value),
      pageSize: String(pageSize),
      q: searchText.value.trim(),
      sort: sortBy.value,
    })
    const j = await getJson(`/reads/history?${params}`)
    if (!j.ok) throw new Error(j.msg || j.message || '加载失败')
    const items: Comic[] = j.list || []
    list.value = reset ? items : [...list.value, ...items]
    total.value = j.total ?? list.value.length
    hasMore.value = list.value.length < total.value
  } catch (e: any) {
    if (reset) loadError.value = String(e?.message || e)
    else moreError.value = String(e?.message || e)
  } finally {
    loading.value = false
    loadingMore.value = false
  }
}

function reload() {
  nextTick(() => { mainScrollRef.value?.scrollTo({ top: 0 }) })
  loadHistory(true)
}

function loadMore() {
  if (loading.value || loadingMore.value || !hasMore.value) return
  currentPage.value += 1
  loadHistory(false)
}

function onScroll() {
  const el = mainScrollRef.value
  if (!el || loading.value || loadingMore.value || !hasMore.value || moreError.value) return
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 240) loadMore()
}

function continueRead(c: any) {
  const albumId = Number(c.albumId || c.id)
  const episodeId = Number(c.episodeId || c.id)
  if (!c.canRead) { message.warning('该章节尚未下载，无法阅读'); return }
  readStore.markRead(albumId, episodeId)
  // 本地刷新时间戳，避免整页重排；下次进入页面时按新时间排序
  c.readTime = Math.floor(Date.now() / 1000)
  openComic(albumId, String(episodeId), c.name || `JM${albumId}`)
}

function onRemove(c: any) {
  const albumId = Number(c.albumId || c.id)
  dialog.warning({
    title: '删除阅读记录',
    content: `确定删除「JM${albumId}」的阅读记录吗？（不影响已下载文件）`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      try {
        const j = await delJson(`/reads/history/${albumId}`)
        if (!j.ok) throw new Error(j.msg || j.message || '删除失败')
        message.success('已删除')
        loadHistory()
      } catch (e: any) {
        message.error(String(e?.message || e))
      }
    },
  })
}

function onClearAll() {
  dialog.warning({
    title: '清空阅读历史',
    content: '确定清空全部阅读历史吗？（不影响已下载文件）',
    positiveText: '清空',
    negativeText: '取消',
    onPositiveClick: async () => {
      try {
        const j = await delJson('/reads/history')
        if (!j.ok) throw new Error(j.msg || j.message || '清空失败')
        message.success('已清空')
        currentPage.value = 1
        loadHistory()
      } catch (e: any) {
        message.error(String(e?.message || e))
      }
    },
  })
}

onMounted(() => { loadHistory() })

let _firstActivation = true
onActivated(() => {
  if (_firstActivation) { _firstActivation = false; return }
  loadHistory()
})
</script>

<style scoped>
.jmz-history-page {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.jmz-history-header {
  flex-shrink: 0;
  margin: 12px;
}

.jmz-history-bar {
  position: relative;
}
.jmz-history-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
}
.jmz-history-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--jmz-text);
}
.jmz-history-count {
  font-size: 12px;
  color: var(--jmz-text-3);
  font-variant-numeric: tabular-nums;
}
.jmz-history-clear {
  margin-left: auto;
  color: var(--jmz-text-2) !important;
}

.jmz-history-main {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 12px;
}

.jmz-history-time {
  font-variant-numeric: tabular-nums;
}
.jmz-history-del-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: none;
  color: var(--jmz-text-3);
  cursor: pointer;
  padding: 2px;
  border-radius: 4px;
  transition: color 0.15s, background 0.15s;
}
.jmz-history-del-btn:hover {
  color: #f87171;
  background: rgba(255, 255, 255, 0.05);
}

.jmz-history-continue-btn {
  margin-top: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
  padding: 5px 0;
  border-radius: 6px;
  border: 1px solid rgba(16, 185, 129, 0.5);
  background: rgba(16, 185, 129, 0.12);
  color: #34d399;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.jmz-history-continue-btn:hover:not(:disabled) {
  background: rgba(16, 185, 129, 0.22);
  border-color: rgba(16, 185, 129, 0.8);
}
.jmz-history-continue-btn:disabled {
  border-color: var(--jmz-border);
  background: rgba(255, 255, 255, 0.03);
  color: var(--jmz-text-3);
  cursor: not-allowed;
}

.jmz-history-pagehead {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  padding: 2px 2px 10px;
}
.jmz-history-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.jmz-history-pagehead h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 750;
  color: var(--jmz-text);
}
.jmz-history-pagehead p {
  margin: 5px 0 0;
  font-size: 11.5px;
  color: var(--jmz-text-3);
}
.jmz-history-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.jmz-history-search { flex: 1; max-width: 420px; }
.jmz-history-sort { width: 120px; }
.jmz-history-tip {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--jmz-text-3);
}
.jmz-history-groups {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-bottom: 12px;
}
.jmz-history-group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 2px;
  font-size: 12px;
  font-weight: 650;
  color: var(--jmz-text-2);
}
.jmz-history-group-head span {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--jmz-text-3);
}
.jmz-history-rows {
  border: 1px solid var(--jmz-border);
  border-radius: 8px;
  background: var(--jmz-panel);
  overflow: hidden;
}
.jmz-history-skeleton {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.jmz-history-sk-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 12px;
  border: 1px solid var(--jmz-border);
  border-radius: 8px;
  background: var(--jmz-panel);
}
.jmz-history-sk-cover {
  width: 56px;
  height: 74px;
  flex-shrink: 0;
  border-radius: 5px;
  background: linear-gradient(90deg, #1c2029 0%, #272d3a 50%, #1c2029 100%);
  background-size: 200% 100%;
  animation: jmz-shimmer 1.1s ease-in-out infinite;
}
.jmz-history-sk-lines {
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1;
}
.jmz-history-sk-lines span {
  height: 10px;
  border-radius: 4px;
  background: linear-gradient(90deg, #1c2029 0%, #272d3a 50%, #1c2029 100%);
  background-size: 200% 100%;
  animation: jmz-shimmer 1.1s ease-in-out infinite;
}
.jmz-history-sk-lines span:nth-child(2) { width: 45%; }
.jmz-history-sk-lines span:nth-child(3) { width: 68%; }
.jmz-history-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--jmz-border);
}
.jmz-history-row:last-child { border-bottom: 0; }
.jmz-history-cover {
  width: 40px;
  height: 54px;
  flex: none;
  border-radius: 4px;
  overflow: hidden;
  background: var(--jmz-panel-2);
}
.jmz-history-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.jmz-history-info {
  flex: 1;
  min-width: 0;
}
.jmz-history-name {
  font-size: 13px;
  font-weight: 650;
  color: var(--jmz-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jmz-history-author {
  margin-top: 2px;
  font-size: 11px;
  color: var(--jmz-text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jmz-history-meta {
  margin-top: 3px;
  font-size: 10.5px;
  color: var(--jmz-text-3);
  font-variant-numeric: tabular-nums;
}
.jmz-history-code {
  margin-left: 8px;
  color: #8fa7ff;
}
.jmz-history-row-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
}
.jmz-history-continue-btn {
  width: auto;
  margin-top: 0;
  padding: 4px 10px;
  font-size: 11px;
}
.jmz-history-more {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 10px 0 18px;
  font-size: 11px;
  color: var(--jmz-text-3);
}
</style>
