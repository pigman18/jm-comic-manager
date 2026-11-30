<template>
  <div class="jmz-page jmz-history-page">
    <div class="jmz-history-header">
      <section class="jmz-panel jmz-panel--pad jmz-history-bar">
        <div class="jmz-history-toolbar">
          <span class="jmz-history-title">阅读历史</span>
          <span v-if="total > 0" class="jmz-history-count">共 {{ total }} 部</span>
          <n-button
              size="tiny"
              quaternary
              class="jmz-history-clear"
              :disabled="!total || loading"
              @click="onClearAll"
          >
            <template #icon><n-icon :component="TrashOutline" /></template>
            <span>清空历史</span>
          </n-button>
        </div>
        <div v-if="loading" class="jmz-cat-bar-track"><div class="jmz-cat-bar-fill" /></div>
        <div v-if="loading" class="jmz-cat-bar-indicator">加载中...</div>
      </section>
    </div>

    <div class="jmz-history-main" ref="mainScrollRef">
      <n-empty v-if="!loading && !list.length" description="暂无阅读记录" />
      <div v-else class="jmz-card-grid-wrap">
        <div v-if="loading" class="jmz-card-grid jmz-skel-grid" aria-hidden="true">
          <div v-for="i in 10" :key="'sk' + i" :class="['jmz-card', 'jmz-skel-card', cardToneClass(i - 1)]">
            <div class="jmz-skel-cover" />
            <div class="jmz-skel-lines" />
          </div>
        </div>
        <div v-else class="jmz-card-grid">
          <ComicCard
              v-for="(c, i) in list"
              :key="c.id"
              :comic="c"
              :tone-class="cardToneClass(i)"
              :cover-ready="coverReady(c.id, c.cover)"
              :meta-open="metaOpen"
              :filter-by-author="filterByAuthor"
              :on-cover-load="() => onCoverLoad(c.id)"
              :on-cover-err="(ev) => onCoverErr(ev, c.id)"
          >
            <template #footer>
              <span class="jmz-history-time">上次阅读 {{ fmtRelative(c.readTime) }}</span>
              <span style="margin-left:auto;display:flex;align-items:center;gap:4px">
                <button class="jmz-history-del-btn" title="删除记录" @click.stop="onRemove(c)">
                  <n-icon :component="TrashOutline" size="14" />
                </button>
              </span>
            </template>
            <template #actions>
              <button
                  class="jmz-history-continue-btn"
                  :disabled="!c.canRead"
                  :title="c.canRead ? '继续阅读上次章节' : '该章节尚未下载'"
                  @click.stop="continueRead(c)"
              >
                <n-icon :component="BookOutline" size="14" />
                <span>{{ c.canRead ? '继续阅读' : '尚未下载' }}</span>
              </button>
            </template>
          </ComicCard>
        </div>
      </div>
    </div>

    <div v-if="total > 0" class="jmz-pager-footer">
      <div class="jmz-pager-pagination">
        <n-pagination
            v-model:page="currentPage"
            :page-count="pageCount"
            :page-slot="5"
            size="small"
            :disabled="loading"
            @update:page="onPageChange"
        />
      </div>
      <div class="jmz-pager-info">共 {{ total }} 条</div>
    </div>
  </div>
  <MetaPageDialog v-model:show="metaDialogShow" :num="metaDialogNum" :fetch-remote="false" />
</template>

<script setup lang="ts">
import { ref, shallowRef, reactive, computed, nextTick, watch, onMounted, onActivated, inject, type Ref } from 'vue'
import { useRouter } from 'vue-router'
import { useMessage, useDialog } from 'naive-ui'
import { BookOutline, TrashOutline } from '@vicons/ionicons5'
import { getJson, delJson } from '@/api'
import type { Comic } from '@/types'
import { pageComicsRef } from '@/utils/pageComics'
import ComicCard from '@/components/ComicCard.vue'
import MetaPageDialog from '@/components/MetaPageDialog.vue'
import { useZipReader } from '@/composables/useZipReader'
import { useReadStore } from '@/stores/reads'

const router = useRouter()
const message = useMessage()
const dialog = useDialog()
const { openComic } = useZipReader()
const readStore = useReadStore()

const loading = ref(false)
const list = shallowRef<Comic[]>([])
const total = ref(0)
const currentPage = ref(1)
const pageSize = 20
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))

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

function cardToneClass(index: number) { return `tone-${(index % 4) + 1}` }

function coverReady(id: number, cover?: string) { return coverLoaded[id] || !String(cover || '').trim() }
function onCoverLoad(id: number) { coverLoaded[id] = true }
function onCoverErr(e: Event, id: number) {
  const img = e.target as HTMLImageElement
  if (img && !img.src.includes('data:')) img.style.opacity = '0.25'
  coverLoaded[id] = true
}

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

async function loadHistory() {
  loading.value = true
  for (const k of Object.keys(coverLoaded)) coverLoaded[Number(k)] = false
  try {
    const j = await getJson(`/reads/history?page=${currentPage.value}&pageSize=${pageSize}`)
    if (!j.ok) throw new Error(j.msg || j.message || '加载失败')
    list.value = j.list || []
    total.value = j.total ?? 0
    if (currentPage.value > pageCount.value) {
      currentPage.value = pageCount.value
    }
  } catch (e: any) {
    message.error(String(e?.message || e))
  } finally {
    loading.value = false
  }
}

function onPageChange(p: number) {
  currentPage.value = p
  nextTick(() => { mainScrollRef.value?.scrollTo({ top: 0 }) })
  loadHistory()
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
</style>
