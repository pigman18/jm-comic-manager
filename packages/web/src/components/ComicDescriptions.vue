<template>
  <div class="jmz-desc">
    <div class="jmz-desc-top">
      <span class="jmz-desc-summary">{{ summaryText }}</span>
      <button v-if="enabledCount" type="button" class="jmz-desc-rec-entry" @click="sheetOpen = !sheetOpen">
        <span class="jmz-desc-rec-ico">☰</span>
        刮削记录
        <span class="jmz-desc-rec-count">{{ recordCount }}</span>
      </button>
      <span class="jmz-desc-top-sp" />
      <n-button size="tiny" type="primary" :loading="busy" :disabled="busy || !enabledCount" @click="emit('scrape')">
        {{ busy ? `刮削中 ${doneCount}/${enabledCount}` : '立即刮削' }}
      </n-button>
      <n-button v-if="active === 'jm'" size="tiny" :disabled="busy" @click="emit('manual')">手动补录</n-button>
    </div>

    <div class="jmz-desc-tabs">
      <button
        v-for="t in tabs"
        :key="t.id"
        type="button"
        :disabled="!t.selectable"
        :title="t.hint"
        :class="['jmz-desc-tab', { on: t.id === active, off: !t.selectable }]"
        @click="selectTab(t)"
      >
        <span class="jmz-desc-dot" :class="t.dot" />
        {{ t.label }}
      </button>
    </div>

    <div v-if="active === 'jm'" class="jmz-desc-pane">
      <template v-if="jmView">
        <div class="jmz-desc-meta">
          <span v-if="jmView.fetchedText" class="jmz-desc-kv">抓取于 {{ jmView.fetchedText }}</span>
          <a v-if="jmView.url" class="jmz-desc-link" :href="jmView.url" target="_blank" rel="noreferrer noopener">原始页面 ↗</a>
          <span class="jmz-desc-quality">{{ qualityLabel(jmView.quality) }}</span>
        </div>
        <div class="jmz-desc-body jmz-desc-text">{{ jmView.content }}</div>
      </template>
      <div v-else class="jmz-desc-empty jmz-desc-empty--inline">
        <div class="jmz-desc-empty-title">JM 主站没有填敘述</div>
        <div class="jmz-desc-empty-hint">
          点「立即刮削」会按标题自动去各源检索，找不到也会留记录；也可以在这里手动补录一条。
        </div>
        <div class="jmz-desc-empty-acts">
          <n-button size="tiny" quaternary :disabled="busy" @click="emit('settings')">去刮削源设置</n-button>
        </div>
      </div>

      <template v-if="manualView">
        <div class="jmz-desc-meta jmz-desc-manual-meta">
          <span class="jmz-desc-kv">手动补录</span>
          <span v-if="manualView.fetchedText" class="jmz-desc-sep">·</span>
          <span v-if="manualView.fetchedText" class="jmz-desc-kv">补录于 {{ manualView.fetchedText }}</span>
          <a v-if="manualView.url" class="jmz-desc-link" :href="manualView.url" target="_blank" rel="noreferrer noopener">原始页面 ↗</a>
        </div>
        <div class="jmz-desc-body jmz-desc-text">{{ manualView.content }}</div>
      </template>
    </div>

    <div v-else-if="activeView" class="jmz-desc-pane">
      <div class="jmz-desc-meta">
        <span v-if="activeView.code" class="jmz-desc-kv">品番 {{ activeView.code }}</span>
        <span v-if="activeView.code && activeView.fetchedText" class="jmz-desc-sep">·</span>
        <span v-if="activeView.fetchedText" class="jmz-desc-kv">抓取于 {{ activeView.fetchedText }}</span>
        <span v-if="activeView.url" class="jmz-desc-sep">·</span>
        <a v-if="activeView.url" class="jmz-desc-link" :href="activeView.url" target="_blank" rel="noreferrer noopener">原始页面 ↗</a>
        <span class="jmz-desc-quality">{{ qualityLabel(activeView.quality) }}</span>
      </div>
      <div class="jmz-desc-body jmz-desc-text">{{ activeView.content }}</div>
    </div>

    <section v-if="sheetOpen" class="jmz-desc-sheet">
      <div class="jmz-desc-sheet-grab" />
      <div class="jmz-desc-sheet-head">
        <span class="jmz-desc-sheet-title">刮削记录</span>
        <span class="jmz-desc-sheet-state">
          <span class="jmz-desc-state-dot is-ok" />{{ okCount }} 完成
          <span v-if="runningCount" class="jmz-desc-state-dot is-run" />{{ runningCount ? `${runningCount} 进行中` : '' }}
        </span>
        <span class="jmz-desc-ws">实时 · WS</span>
      </div>

      <div class="jmz-desc-rows-head">
        <span>来源</span><span>结果</span><span>说明</span><span class="jmz-desc-rows-time">时间</span>
      </div>

      <div class="jmz-desc-row-list">
        <template v-for="row in orderedRows" :key="row.id">
          <button
            type="button"
            :class="['jmz-desc-row', { 'is-active': row.state === 'loading', 'is-open': row.log && openedId === row.log.id }]"
            :disabled="!row.log"
            @click="row.log && toggleLog(row.log.id)"
          >
            <span class="jmz-desc-row-src">
              <span v-if="row.state === 'loading'" class="jmz-desc-spinner" />
              <span v-else class="jmz-desc-row-dot" :class="row.state === 'done' ? (row.log?.status === 'success' ? 'is-ok' : 'is-bad') : 'is-wait'" />
              {{ row.label }}
            </span>
            <span class="jmz-desc-row-res">
              <span v-if="row.state === 'loading'" class="jmz-desc-badge is-run"><span class="jmz-desc-spinner" />刮削中</span>
              <span v-else-if="row.state === 'pending'" class="jmz-desc-badge is-wait">等待</span>
              <span v-else class="jmz-desc-badge" :class="rowBadgeClass(row.log)">
                {{ rowCode(row.log) }}
              </span>
            </span>
            <span class="jmz-desc-row-msg">{{ rowMessage(row) }}</span>
            <span class="jmz-desc-row-time">{{ row.log ? fmtClock(row.log.finished_at) : '—' }}</span>
          </button>
          <div v-if="row.log && openedId === row.log.id" class="jmz-desc-row-detail">
            <div v-if="row.log.url">地址：{{ row.log.url }}</div>
            <div v-if="row.log.code">品番：{{ row.log.code }}</div>
            <div v-if="row.log.detail" class="jmz-desc-row-detail-pre">{{ row.log.detail }}</div>
            <div v-if="!row.log.url && !row.log.code && !row.log.detail">这次没有更多原始信息（属于规则性跳过）。</div>
          </div>
        </template>

        <div v-if="!orderedRows.length" class="jmz-desc-sheet-empty">
          还没有对这本跑过刮削；点「立即刮削」后会按 tab 顺序逐源显示结果。
        </div>
      </div>

      <div class="jmz-desc-sheet-foot">
        <span>每个来源只显示最近一次 · 按 tab 顺序</span>
        <span class="jmz-desc-sheet-sp" />
        <a v-if="orderedRows.length" href="#" @click.prevent="sheetOpen = false">收起</a>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ComicDescription, ComicScrapeLog } from '@/types'

interface ScrapeProgress {
  comicId?: number
  phase?: 'start' | 'done' | 'finished'
  source?: string
  index?: number
  total?: number
  mode?: 'search' | 'code' | 'resolve'
}

const props = withDefaults(defineProps<{
  descriptions?: ComicDescription[]
  checks?: ComicDescription[]
  sources?: { total: number; enabled: number; checked?: number; list?: { id: string; label: string; enabled: boolean }[] }
  logs?: ComicScrapeLog[]
  progress?: ScrapeProgress | null
  running?: string[]
  busy?: boolean
}>(), {
  descriptions: () => [],
  checks: () => [],
  sources: () => ({ total: 0, enabled: 0 }),
  logs: () => [],
  progress: null,
  running: () => [],
  busy: false,
})

const emit = defineEmits<{
  scrape: []
  manual: []
  settings: []
}>()

const SOURCE_LABEL: Record<string, string> = {
  jm: 'JM 主站',
  'hitomi-dojin': 'hitomi-dojin',
  wakusoku: 'わくてか速報',
  hitotumakansatu: 'ツマグイ',
  konyaanto: '今夜あんてな',
  'doujinshi-review': '同人誌レビュー',
  toranoana: 'とらのあな',
  'k-manga': 'まんが王国',
  manual: '手动补录',
}

/** tab 上用的更短名，保证一行放得下所有来源 */
const TAB_LABEL: Record<string, string> = {
  'hitomi-dojin': 'hitomi',
  wakusoku: 'わくてか',
  hitotumakansatu: 'ツマグイ',
  konyaanto: 'あんてな',
  'doujinshi-review': 'レビュー',
  toranoana: 'とら穴',
  'k-manga': '王国',
}

function sourceLabel(id: string, name?: string) {
  // 记录行必须和 tab 用同一个短名，否则用户对不上是哪个源
  return TAB_LABEL[id] || SOURCE_LABEL[id] || name || id
}

function fmtFetched(v: any): string {
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return ''
  const ms = n > 1e12 ? n : n * 1000
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fmtClock(v: any): string {
  const full = fmtFetched(v)
  return full ? full.slice(11) : '—'
}

function qualityLabel(q?: string) {
  if (q === 'full') return '完整简介'
  if (q === 'blurb') return '摘要'
  if (q === 'official') return '主站原文'
  if (q === 'manual') return '手动补录'
  return ''
}

const views = computed(() =>
  (props.descriptions || [])
    .filter((d) => String(d?.content || '').trim())
    .map((d) => ({
      ...d,
      label: d.source_name || SOURCE_LABEL[d.source] || d.source,
      fetchedText: fmtFetched(d.fetched_at),
    })),
)

const jmView = computed(() => views.value.find((d) => d.source === 'jm') || null)
/** 手动补录不再单独占 tab，固定显示在 JM 主站 tab 里 */
const manualView = computed(() => views.value.find((d) => d.source === 'manual') || null)

const checkMap = computed(() => {
  const m = new Map<string, ComicDescription>()
  for (const c of props.checks || []) if (c?.source) m.set(c.source, c)
  return m
})

/** 只给设置里启用的源建 tab；关掉的源不显示 tab，也不显示它的记录 */
const sourceList = computed(() => (props.sources?.list || []).filter((s) => s.enabled !== false))

const tabs = computed(() => {
  const runningSet = new Set(props.running || [])
  const out: { id: string; label: string; kind: 'jm' | 'source'; selectable: boolean; dot: string; hint: string }[] = [
    {
      id: 'jm',
      label: 'JM 主站',
      kind: 'jm',
      selectable: true,
      dot: jmView.value ? 'is-official' : 'is-empty',
      hint: 'JM 主站简介与手动补录',
    },
  ]

  sourceList.value.forEach((s) => {
    const v = views.value.find((d) => d.source === s.id)
    const check = checkMap.value.get(s.id)
    const runLog = latestLogMap.value.get(s.id)
    let dot = 'is-empty'
    let hint = '还没刮削过'
    if (props.busy) {
      if (runLog) {
        dot = runLog.status === 'success' ? 'is-ok' : 'is-bad'
        hint = runLog.message || '本轮已完成'
      } else if (runningSet.has(s.id)) {
        dot = 'is-loading'
        hint = '正在刮削这个来源'
      } else {
        dot = 'is-empty'
        hint = '等待开始'
      }
    } else if (v) {
      // 完整简介和摘要都用绿色：只区分 200 / 404，不再多一个黄色状态
      dot = 'is-ok'
      hint = '查看这个来源的简介'
    } else if (check && (check.checked_status === 'empty' || check.checked_status === 'error')) {
      dot = 'is-bad'
      hint = check.checked_status === 'error' ? '上次连接失败（未获取到）' : '上次搜索没找到（404）'
    } else if (check && (check.checked_status === 'found' || check.checked_status === 'skipped' || check.checked_status === 'unsearchable')) {
      dot = 'is-empty'
      hint = check.checked_message || '跳过'
    }
    out.push({
      id: s.id,
      label: TAB_LABEL[s.id] || s.label || SOURCE_LABEL[s.id] || s.id,
      kind: 'source',
      selectable: !!v,
      dot,
      hint,
    })
  })
  return out
})

/** 每个源只留最近一次，按 tab（来源）顺序排 */
const latestLogMap = computed(() => {
  const allowed = new Set(sourceList.value.map((s) => s.id))
  const latest = new Map<string, ComicScrapeLog>()
  for (const log of props.logs || []) {
    if (!allowed.has(log.source)) continue
    const cur = latest.get(log.source)
    if (!cur || (Number(log.finished_at) || 0) >= (Number(cur.finished_at) || 0)) latest.set(log.source, log)
  }
  return latest
})

const orderedRows = computed(() => {
  const rows: { id: string; label: string; state: 'done' | 'loading' | 'pending'; log?: ComicScrapeLog; place: number }[] = []
  const runningSet = new Set(props.running || [])
  sourceList.value.forEach((s, i) => {
    const log = latestLogMap.value.get(s.id)
    let state: 'done' | 'loading' | 'pending' = 'pending'
    if (log) state = 'done'
    else if (!props.busy) return
    else if (runningSet.has(s.id)) state = 'loading'
    else state = 'pending'
    rows.push({ id: s.id, label: sourceLabel(s.id, s.label), state, log, place: i + 1 })
  })
  return rows
})

const active = ref('jm')
const activeView = computed(() => views.value.find((d) => d.source === active.value) || null)
const enabledCount = computed(() => Number(props.sources?.enabled) || sourceList.value.length || 0)
const okCount = computed(() => [...latestLogMap.value.values()].filter((l) => l.status === 'success').length)
const recordCount = computed(() => orderedRows.value.length)
const runningCount = computed(() => orderedRows.value.filter((row) => row.state === 'loading').length)
/** 本轮已完成的源数（logs 每次带本轮全部记录，取有记录的源数） */
const doneCount = computed(() => latestLogMap.value.size)
const summaryText = computed(() => {
  const total = Number(props.sources?.total) || 0
  const checked = Number(props.sources?.checked) || 0
  if (!total) return props.logs.length ? '这本还没有匹配到简介' : '刮削源还没加载'
  const base = `${total} 个源 · 已启用 ${enabledCount.value} 个`
  if (props.busy) return `${base}，刮削中 ${doneCount.value}/${enabledCount.value}`
  if (checked) return `${base}，已查 ${checked} 个`
  return props.logs.length ? `${base}，都没匹配到这本` : `${base}，还没对这本跑过刮削`
})

function rowMessage(row: { state: string; log?: ComicScrapeLog }) {
  if (row.state === 'loading') return '正在刮削…'
  if (row.state === 'pending') return '等待开始'
  return row.log?.message || '这一来源还没有回到页面'
}

/** 成功统一 200；确认没搜索到是 404；连接失败等异常不能伪装成 404 */
function rowCode(log?: ComicScrapeLog) {
  if (!log) return ''
  if (log.status === 'success') return '200'
  if (log.status === 'empty') return '404'
  return '失败'
}

function rowBadgeClass(log?: ComicScrapeLog) {
  if (log?.status === 'success') return 'is-200'
  if (log?.status === 'empty') return 'is-404'
  return 'is-err'
}

function selectTab(t: { id: string; selectable: boolean }) {
  if (!t.selectable) return
  active.value = t.id
}

// 数据刷新后如果当前 tab 消失/不可选，退回 JM 主站
watch(tabs, (list) => {
  const cur = list.find((t) => t.id === active.value)
  if (!cur || !cur.selectable) active.value = 'jm'
}, { immediate: true })

const sheetOpen = ref(false)
const openedId = ref<number | null>(null)
const openedLog = computed(() => props.logs.find((l) => l.id === openedId.value) || null)

function toggleLog(id: number) {
  openedId.value = openedId.value === id ? null : id
}

watch(() => props.busy, (v) => {
  if (v) {
    sheetOpen.value = true
    openedId.value = null
  }
})
</script>

<style scoped>
.jmz-desc {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  position: relative;
}
.jmz-desc-tabs {
  display: flex;
  align-items: center;
  gap: 18px;
  border-bottom: 1px solid var(--jmz-border);
  padding-top: 4px;
  flex-wrap: wrap;
  flex: none;
}
.jmz-desc-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 0 8px;
  border: 0;
  background: transparent;
  color: var(--jmz-text-2);
  font-size: 13px;
  cursor: pointer;
  position: relative;
}
.jmz-desc-tab.on {
  color: var(--jmz-text);
  font-weight: 650;
}
.jmz-desc-tab.off {
  color: #555b68;
  cursor: not-allowed;
}
.jmz-desc-tab.off.on::after { display: none; }
.jmz-desc-tab.on::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: var(--jmz-accent);
}
.jmz-desc-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--jmz-text-3);
  flex: none;
}
/* 只有三种结果：绿 200 / 红 404 / 灰未查，黄色彻底去掉 */
.jmz-desc-dot.is-ok { background: var(--jmz-ok); }
.jmz-desc-dot.is-bad { background: var(--jmz-err); }
.jmz-desc-dot.is-official { background: var(--jmz-accent-soft); }
.jmz-desc-dot.is-missing { background: var(--jmz-err); }
.jmz-desc-dot.is-loading {
  width: 9px;
  height: 9px;
  background: transparent;
  border: 2px solid rgba(125, 155, 255, .28);
  border-top-color: #7d9bff;
  animation: jmz-spin .8s linear infinite;
}
@keyframes jmz-spin { to { transform: rotate(360deg); } }

.jmz-desc-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 12px;
  font-size: 12.5px;
  color: var(--jmz-text-3);
}
.jmz-desc-sep { color: #3a3f4b; }
.jmz-desc-link {
  color: var(--jmz-accent-soft);
  text-decoration: none;
}
.jmz-desc-link:hover { text-decoration: underline; }
.jmz-desc-quality {
  margin-left: auto;
  color: var(--jmz-text-3);
  font-size: 11.5px;
}

.jmz-desc-text {
  margin-top: 12px;
  font-size: 14px;
  line-height: 1.9;
  color: #c8cedb;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.jmz-desc-body {
  min-height: 0;
}
.jmz-desc-pane {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding-right: 4px;
}
.jmz-desc-empty--inline {
  margin-top: 12px;
  padding: 16px 14px 12px;
}
.jmz-desc-manual-meta {
  margin-top: 18px;
  padding-top: 12px;
  border-top: 1px solid #1e222b;
}

/* --- 工具栏 / 记录入口 --- */
.jmz-desc-top {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  flex: none;
}
.jmz-desc-summary {
  font-size: 12.5px;
  color: #7c8494;
}
.jmz-desc-top-sp { flex: 1; }
.jmz-desc-rec-entry {
  height: 26px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 9px;
  border: 1px solid #2f3542;
  border-radius: 7px;
  background: #161a22;
  color: #b8c2d8;
  font-size: 12px;
  cursor: pointer;
}
.jmz-desc-rec-entry:hover { border-color: #3c465a; color: #dbe4f5; }
.jmz-desc-rec-ico { color: #8fa9f2; font-size: 12px; }
.jmz-desc-rec-count {
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: rgba(79, 124, 255, .16);
  color: #b9c9ff;
  font-size: 10.5px;
  display: grid;
  place-items: center;
}

.jmz-desc-empty {
  margin-top: 10px;
  padding: 18px 16px 14px;
  border: 1px dashed #262b35;
  border-radius: 10px;
  background: #101319;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
}
.jmz-desc-empty-ico {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  border: 1px solid #2b303c;
  background: #161a22;
  display: grid;
  place-items: center;
  color: #59617a;
  font-size: 14px;
}
.jmz-desc-empty-title {
  font-size: 14px;
  font-weight: 600;
  color: #b6bcc9;
}
.jmz-desc-empty-hint {
  max-width: 480px;
  text-align: center;
  font-size: 12.5px;
  line-height: 1.75;
  color: #6a707d;
}
.jmz-desc-empty-acts {
  display: flex;
  gap: 8px;
  margin-top: 2px;
}

/* --- 底部记录抽屉（方案 A） --- */
.jmz-desc-sheet {
  flex: none;
  height: 246px;
  margin: 8px -15px -14px;
  background: #0b0e14;
  border-top: 1px solid #2a2f3a;
  border-radius: 10px 10px 0 0;
  box-shadow: 0 -16px 34px rgba(0, 0, 0, .4);
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.jmz-desc-sheet-grab {
  width: 36px;
  height: 3px;
  border-radius: 2px;
  background: #2c3240;
  margin: 7px auto 0;
  flex: none;
}
.jmz-desc-sheet-head {
  height: 36px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 16px;
}
.jmz-desc-sheet-title {
  font-size: 13px;
  font-weight: 650;
  color: #dfe4ee;
}
.jmz-desc-sheet-state {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: #7c8494;
}
.jmz-desc-state-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  margin-left: 4px;
}
.jmz-desc-state-dot.is-ok { background: var(--jmz-ok); }
.jmz-desc-state-dot.is-run {
  background: #7d9bff;
  animation: jmz-pulse 1s ease-in-out infinite;
}
@keyframes jmz-pulse {
  0%, 100% { opacity: .35; transform: scale(.85); }
  50% { opacity: 1; transform: scale(1.1); }
}
.jmz-desc-ws {
  font-size: 10.5px;
  color: #6f7fae;
  border: 1px solid #2d3854;
  background: rgba(79, 124, 255, .08);
  border-radius: 5px;
  padding: 2px 6px;
}
.jmz-desc-sheet-sp { flex: 1; }

.jmz-desc-rows-head {
  display: grid;
  grid-template-columns: 118px 72px minmax(0, 1fr) 72px;
  gap: 8px;
  padding: 0 16px 6px;
  font-size: 10.5px;
  color: #565c69;
  border-bottom: 1px solid #1b1f28;
  flex: none;
}
.jmz-desc-rows-time { text-align: right; }
.jmz-desc-row-list {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
.jmz-desc-row {
  display: grid;
  grid-template-columns: 118px 72px minmax(0, 1fr) 72px;
  gap: 8px;
  align-items: center;
  width: 100%;
  padding: 9px 16px;
  border: 0;
  border-bottom: 1px solid #161a22;
  background: transparent;
  color: #9aa0ae;
  text-align: left;
  font-size: 12.5px;
  cursor: pointer;
}
.jmz-desc-row:hover:not(:disabled) { background: #11151d; }
.jmz-desc-row.is-active { background: rgba(79, 124, 255, .06); }
.jmz-desc-row.is-open { background: rgba(79, 124, 255, .08); }
.jmz-desc-row:disabled { cursor: default; }
.jmz-desc-row-src {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  color: #d6dceb;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jmz-desc-row-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: none;
  background: #565c69;
}
.jmz-desc-row-dot.is-ok { background: var(--jmz-ok); }
.jmz-desc-row-dot.is-bad { background: var(--jmz-err); }
.jmz-desc-row-dot.is-wait { background: #565c69; }
.jmz-desc-spinner {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 2px solid rgba(125, 155, 255, .28);
  border-top-color: #7d9bff;
  animation: jmz-spin .8s linear infinite;
  flex: none;
}
.jmz-desc-row-res { display: inline-flex; align-items: center; }
.jmz-desc-badge {
  font-size: 11px;
  font-weight: 700;
  border-radius: 5px;
  padding: 2px 6px;
  letter-spacing: .3px;
}
.jmz-desc-badge.is-200 {
  color: #5fd7a6;
  background: rgba(48, 196, 141, .12);
  border: 1px solid rgba(48, 196, 141, .35);
}
.jmz-desc-badge.is-404 {
  color: #ff8d8d;
  background: rgba(240, 96, 96, .12);
  border: 1px solid rgba(240, 96, 96, .35);
}
.jmz-desc-badge.is-err {
  color: #ff8d8d;
  background: rgba(240, 96, 96, .12);
  border: 1px solid rgba(240, 96, 96, .35);
}
.jmz-desc-badge.is-run,
.jmz-desc-badge.is-wait {
  color: #a9b8e6;
  background: rgba(79, 124, 255, .12);
  border: 1px solid rgba(79, 124, 255, .35);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.jmz-desc-badge.is-run .jmz-desc-spinner { width: 10px; height: 10px; border-width: 1.5px; }
.jmz-desc-badge.is-wait {
  color: #6a707d;
  background: #151820;
  border-color: #2a2f3a;
}
.jmz-desc-badge.is-wait::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #565c69;
}
.jmz-desc-row-msg {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #8a93a6;
}
.jmz-desc-row-time {
  text-align: right;
  color: #5f6675;
  font-size: 11.5px;
  font-family: Consolas, monospace;
}
.jmz-desc-row-detail {
  padding: 9px 16px 11px;
  border-bottom: 1px solid #161a22;
  background: #0d1015;
  font-size: 12px;
  line-height: 1.7;
  color: #8d93a2;
  overflow-wrap: anywhere;
}
.jmz-desc-row-detail-pre {
  margin-top: 4px;
  max-height: 90px;
  overflow: auto;
  white-space: pre-wrap;
  color: #6a707d;
  font-family: Consolas, monospace;
}
.jmz-desc-sheet-empty {
  padding: 18px 16px;
  font-size: 12.5px;
  line-height: 1.7;
  color: #6a707d;
}
.jmz-desc-sheet-foot {
  height: 28px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 16px;
  border-top: 1px solid #161a22;
  font-size: 10.5px;
  color: #565c69;
}
.jmz-desc-sheet-foot a {
  color: #7d9bff;
  text-decoration: none;
  font-size: 10.5px;
}
</style>
