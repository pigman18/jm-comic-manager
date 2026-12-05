<template>
  <div class="jmz-ingest-settings">
    <!-- 概览 / 块编辑 / 添加块 -->
    <section class="jmz-ingest-detail">
      <!-- 概览 -->
      <div v-if="view === 'overview'" class="jmz-ingest-pane">
        <div class="jmz-ingest-head">
          <div>
            <div class="jmz-ingest-title">作品入库</div>
            <div class="jmz-ingest-sub">每个块按自己的方式发现作品，写入本地库；已有作品不覆盖。</div>
          </div>
          <span class="jmz-ingest-head-sp" />
          <span class="jmz-ingest-badge" :class="`is-${auto.status}`">{{ auto.statusText }}</span>
          <span class="jmz-ingest-enable">
            <span>启用</span>
            <n-switch v-model:value="form.enabled" />
          </span>
          <n-button :disabled="auto.running" @click="runNow">立即运行</n-button>
        </div>

        <p v-if="!form.enabled" class="jmz-ingest-off-note">任务当前关闭。打开开关并保存后，才会开始抓取。</p>

        <div class="jmz-ingest-metrics">
          <div class="jmz-ingest-metric"><b class="is-blue">{{ fmt(counts.enabledBlocks) }}</b><span>启用块</span></div>
          <div class="jmz-ingest-metric"><b class="is-green">{{ fmt(counts.totalInserted) }}</b><span>累计入库</span></div>
          <div class="jmz-ingest-metric"><b>{{ current ? `${current.page}/${current.totalPages || '—'}` : '—' }}</b><span>当前页</span></div>
        </div>

        <div v-if="current" class="jmz-ingest-current">
          <div class="jmz-ingest-current-main">
            <span class="jmz-ingest-current-label">{{ current.label }}</span>
            <span class="jmz-ingest-current-meta">已抓 {{ current.scanned }} · 新增 {{ current.inserted }} · 跳过 {{ current.skipped }}</span>
          </div>
          <div class="jmz-ingest-bar"><i :style="{ width: progressPct + '%' }" /></div>
        </div>
        <div v-else class="jmz-ingest-empty">
          {{ auto.status === 'idle' ? '没有启用的块，或本轮已跑完。' : '当前没有正在抓取的块。' }}
        </div>

        <div class="jmz-ingest-sec-head"><span>块</span><span class="jmz-ingest-sec-sp" /><button type="button" class="jmz-ingest-link" @click="openTypePicker">＋ 添加块</button></div>
        <div class="jmz-ingest-block-rows">
          <button
            v-for="b in blocks"
            :key="b.id"
            type="button"
            class="jmz-ingest-block-card"
            :class="{ 'is-off': !b.enabled }"
            @click="selectBlock(b.id)"
          >
            <span class="jmz-ingest-block-card-top">
              <span class="jmz-ingest-block-card-ico">{{ typeIcon(b.type) }}</span>
              <span class="jmz-ingest-row-dot" :class="{ on: b.enabled }" />
            </span>
            <span class="jmz-ingest-block-card-t">{{ b.label }}</span>
            <span class="jmz-ingest-block-card-s">断点 {{ b.cursor || '—' }} · <b>+{{ fmt(b.totalInserted) }}</b> 累计</span>
          </button>
          <div v-if="!blocks.length" class="jmz-ingest-muted">还没有块。</div>
        </div>

        <div class="jmz-ingest-sec-head"><span>最近运行</span><span class="jmz-ingest-sec-sp" /><span class="jmz-ingest-sec-hint">最近 4 条</span></div>
        <div class="jmz-ingest-runs">
          <div v-for="run in (auto.snapshot?.runs || []).slice(0, 4)" :key="run.id" class="jmz-ingest-run-row">
            <span class="jmz-ingest-run-time">{{ clock(run.finishedAt) }}</span>
            <span class="jmz-ingest-run-type">{{ typeLabel(run.blockType) }}</span>
            <span class="jmz-ingest-run-result">
              <span class="is-ok">+{{ run.inserted }}</span>
              <span class="is-dim"> · 跳过 {{ run.skipped }}</span>
              <span v-if="run.failed" class="is-bad"> · 失败 {{ run.failed }}</span>
            </span>
            <span class="jmz-ingest-run-cursor">{{ run.cursorAfter }}</span>
          </div>
          <div v-if="!(auto.snapshot?.runs || []).length" class="jmz-ingest-muted">还没有运行记录。</div>
        </div>
      </div>

      <!-- 块编辑 -->
      <div v-else-if="view === 'edit'" class="jmz-ingest-pane">
        <div class="jmz-ingest-head">
          <button type="button" class="jmz-ingest-back" title="返回总览" @click="backToOverview">←</button>
          <div>
            <div class="jmz-ingest-title">{{ editingBlock ? editingBlock.label : '编辑块' }}</div>
            <div class="jmz-ingest-sub">改动会在下一次跑这个块时生效，断点会保留。</div>
          </div>
          <span class="jmz-ingest-head-sp" />
          <span class="jmz-ingest-enable"><span>启用</span><n-switch v-model:value="blockForm.enabled" /></span>
        </div>

        <div class="jmz-ingest-block">
          <div class="jmz-ingest-label">抓取方式</div>
          <div class="jmz-ingest-type-grid">
            <button
              v-for="t in BLOCK_TYPE_OPTIONS"
              :key="t.value"
              type="button"
              class="jmz-ingest-type-card"
              :class="{ 'is-on': blockForm.type === t.value }"
              @click="onTypeChange(t.value)"
            >
              <span class="jmz-ingest-type-ico">{{ t.icon }}</span>
              <span class="jmz-ingest-type-t">{{ t.label }}</span>
              <span class="jmz-ingest-type-s">{{ t.sub }}</span>
            </button>
          </div>
        </div>

        <!-- 各类型参数 -->
        <div class="jmz-ingest-block">
          <template v-if="blockForm.type === 'search'">
            <div class="jmz-ingest-label">搜索关键词</div>
            <n-input v-model:value="blockForm.params.keyword" placeholder="例如：明日方舟" />
            <div class="jmz-ingest-label" style="margin-top:10px">排序方式</div>
            <div class="jmz-ingest-radio-row">
              <button
                v-for="o in SEARCH_SORTS"
                :key="o.value"
                type="button"
                class="jmz-ingest-radio"
                :class="{ 'is-on': blockForm.params.sort === o.value }"
                @click="blockForm.params.sort = o.value"
              >{{ o.label }}</button>
            </div>
          </template>

          <template v-else-if="blockForm.type === 'latest'">
            <div class="jmz-ingest-hint-block">按站内最新发布抓取。首次抓取抓满「翻页上限」页作为种子；之后每轮从第 1 页开始，遇到比上次更旧的作品就停。</div>
          </template>

          <template v-else-if="blockForm.type === 'serial'">
            <div class="jmz-ingest-label">连载日期</div>
            <div class="jmz-ingest-radio-row">
              <button
                v-for="d in SERIAL_DAYS"
                :key="d.value"
                type="button"
                class="jmz-ingest-radio"
                :class="{ 'is-on': Number(blockForm.params.day) === d.value }"
                @click="blockForm.params.day = d.value"
              >{{ d.label }}</button>
            </div>
          </template>

          <template v-else-if="blockForm.type === 'week'">
            <div class="jmz-ingest-hint-block">
              不用选期数：默认从最旧一期开始，按顺序一期一期追到最新；断点自动缓存，追到最新后每轮只检查有没有新一期。
            </div>
          </template>

          <template v-else-if="blockForm.type === 'category'">
            <div class="jmz-ingest-label">分类</div>
            <n-select
              v-model:value="blockForm.params.category"
              :options="categoryOptions"
              :loading="categoryLoading"
              placeholder="选择分类"
              @update:value="onCategoryChange"
            />
            <template v-if="currentSubs.length">
              <div class="jmz-ingest-label" style="margin-top:10px">子分类</div>
              <n-select
                v-model:value="blockForm.params.sub"
                :options="subOptions"
                placeholder="全部子分类"
                clearable
              />
            </template>
            <div class="jmz-ingest-label" style="margin-top:10px">排序方式</div>
            <div class="jmz-ingest-radio-row">
              <button
                v-for="o in CATEGORY_SORTS"
                :key="o.value"
                type="button"
                class="jmz-ingest-radio"
                :class="{ 'is-on': blockForm.params.sort === o.value }"
                @click="blockForm.params.sort = o.value"
              >{{ o.label }}</button>
            </div>
          </template>
        </div>

        <div class="jmz-ingest-block">
          <div class="jmz-ingest-label">高级 <span class="jmz-ingest-hint">默认即可，一般不用改</span></div>
          <div class="jmz-ingest-adv-row">
            <span class="jmz-ingest-adv-k">{{ blockForm.type === 'week' ? '每轮抓取期数' : '每轮翻页上限' }}</span>
            <n-input-number v-model:value="blockForm.pageLimit" :min="1" :max="50" style="width: 100px" />
            <span class="jmz-ingest-adv-desc">{{ blockForm.type === 'week' ? '每轮最多推进这么多期，跑完歇一下再续。' : '每轮最多抓这么多页，跑完歇一下再续。' }}</span>
          </div>
          <div class="jmz-ingest-adv-note">
            块只写薄快照（id / 名 / 封面 / 时间），不覆盖已有完整元数据；需要系列、标签、评分数时，到详情页或「自动化任务」里补全。
          </div>
        </div>

        <p v-if="error" class="jmz-ingest-error">{{ error }}</p>

        <div class="jmz-ingest-foot">
          <n-button type="error" quaternary @click="removeBlock">删除块</n-button>
          <span class="jmz-ingest-head-sp" />
          <n-button @click="backToOverview">取消</n-button>
          <n-button type="primary" :loading="saving" @click="saveBlock">保存</n-button>
        </div>
      </div>

      <!-- 添加块 -->
      <div v-else class="jmz-ingest-pane">
        <div class="jmz-ingest-head">
          <button type="button" class="jmz-ingest-back" title="返回" @click="backToOverview">←</button>
          <div>
            <div class="jmz-ingest-title">添加块</div>
            <div class="jmz-ingest-sub">选择一种抓取方式。选完再填 1~2 个参数。</div>
          </div>
        </div>
        <div class="jmz-ingest-type-grid jmz-ingest-type-grid--pick">
          <button
            v-for="t in BLOCK_TYPE_OPTIONS"
            :key="t.value"
            type="button"
            class="jmz-ingest-type-card"
            @click="pickType(t.value)"
          >
            <span class="jmz-ingest-type-ico">{{ t.icon }}</span>
            <span class="jmz-ingest-type-t">{{ t.label }}</span>
            <span class="jmz-ingest-type-s">{{ t.sub }}</span>
            <span class="jmz-ingest-type-f">{{ t.route }}</span>
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useIngestStore } from '@/stores/ingest'

const auto = useIngestStore()
const view = ref<'overview' | 'edit' | 'pick'>('overview')
const editId = ref<number | null>(null)
const error = ref('')
const saving = ref(false)
const ready = ref(false)
const dirty = ref(false)
const categoryLoading = ref(false)

const BLOCK_TYPE_OPTIONS = [
  { value: 'search', icon: '搜', label: '关键字搜索', sub: '按关键词抓全部结果', route: '/search · 页码断点' },
  { value: 'latest', icon: '新', label: '最新发布', sub: '抓最新发布前若干页', route: '/latest · 时间水位线' },
  { value: 'serial', icon: '连', label: '每日连载', sub: '按周一~周日抓当日连载', route: '/serialization · 固定集合' },
  { value: 'week', icon: '周', label: '每周必看', sub: '从最旧一期自动追到最新', route: '/week/filter · 期数游标' },
  { value: 'category', icon: '类', label: '分类浏览', sub: '按站内分类分页抓取', route: '/categories/filter · 页码断点' },
]
const SEARCH_SORTS = [
  { value: 'mr', label: '最新' },
  { value: 'tf', label: '最多爱心' },
  { value: 'mp', label: '最多图片' },
  { value: 'tr', label: '总排行' },
  { value: 'mv', label: '最多观看' },
]
const CATEGORY_SORTS = [
  { value: 'mr', label: '最新' },
  { value: 'mv', label: '最多观看' },
  { value: 'mp', label: '最多图片' },
  { value: 'tr', label: '总排行' },
  { value: 'tf', label: '最多爱心' },
]
const SERIAL_DAYS = [
  { value: 1, label: '周一' }, { value: 2, label: '周二' }, { value: 3, label: '周三' },
  { value: 4, label: '周四' }, { value: 5, label: '周五' }, { value: 6, label: '周六' },
  { value: 7, label: '周日' }, { value: 0, label: '已完结' },
]

const form = reactive<{ enabled: boolean; intervalSeconds: number; idleCheckSeconds: number }>({
  enabled: false, intervalSeconds: 20, idleCheckSeconds: 300,
})

const DEFAULT_BLOCK = () => ({
  type: 'search' as string,
  enabled: true,
  pageLimit: 2,
  params: { keyword: '', sort: 'mr', day: 1, category: '', sub: '', time: 'a' } as Record<string, any>,
})
const blockForm = reactive(DEFAULT_BLOCK())

const blocks = computed(() => auto.blocks)
const counts = computed(() => auto.counts)
const current = computed(() => auto.current)
const editingBlock = computed(() => blocks.value.find((b) => b.id === editId.value) || null)
const progressPct = computed(() => {
  const c = current.value
  if (!c || !c.totalPages) return 0
  return Math.min(100, Math.round((c.page / c.totalPages) * 100))
})

const categoryOptions = computed(() => auto.categories.map((c) => ({ label: c.label, value: c.id })))
const currentSubs = computed(() => {
  const cat = auto.categories.find((c) => c.id === blockForm.params.category)
  return cat?.subs || []
})
const subOptions = computed(() => currentSubs.value.map((s) => ({ label: s.label, value: s.id })))

function typeIcon(t: string) {
  return BLOCK_TYPE_OPTIONS.find((o) => o.value === t)?.icon || '?'
}
function typeLabel(t: string) {
  return BLOCK_TYPE_OPTIONS.find((o) => o.value === t)?.label || t
}
function fmt(n: any) {
  const v = Number(n)
  return Number.isFinite(v) ? v.toLocaleString('zh-CN') : '0'
}
function clock(v: any) {
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return '—'
  const d = new Date(n * 1000)
  const pad = (x: number) => String(x).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function syncForm() {
  const s = auto.settings || {}
  form.enabled = !!s.enabled
  form.intervalSeconds = Number(s.intervalSeconds) || 20
  form.idleCheckSeconds = Number(s.idleCheckSeconds) || 300
  dirty.value = false
}
watch(() => auto.settings, () => { if (!dirty.value) syncForm() }, { deep: true })
watch(form, () => { if (ready.value) dirty.value = true }, { deep: true })

onMounted(async () => {
  await auto.load()
  syncForm()
  ready.value = Boolean(auto.loaded)
})

function selectBlock(id: number) {
  const b = blocks.value.find((x) => x.id === id)
  if (!b) return
  editId.value = id
  Object.assign(blockForm, {
    type: b.type,
    enabled: b.enabled,
    pageLimit: b.pageLimit,
    params: { keyword: '', sort: 'mr', day: 1, category: '', sub: '', time: 'a', ...(b.params || {}) },
  })
  if (b.type === 'category') loadCategories()
  view.value = 'edit'
  error.value = ''
}

function openTypePicker() { view.value = 'pick'; error.value = '' }

function pickType(type: string) {
  editId.value = null
  Object.assign(blockForm, DEFAULT_BLOCK(), { type })
  if (type === 'category') loadCategories()
  view.value = 'edit'
  error.value = ''
}

function onTypeChange(type: string) {
  blockForm.type = type
  if (type === 'category') loadCategories()
}

function onCategoryChange() { blockForm.params.sub = '' }

function backToOverview() {
  view.value = 'overview'
  editId.value = null
  error.value = ''
}

async function loadCategories() {
  categoryLoading.value = true
  try { await auto.loadCategories() } finally { categoryLoading.value = false }
}

function buildBlockPayload() {
  const p = blockForm.params
  const params: Record<string, any> = {}
  if (blockForm.type === 'search') { params.keyword = String(p.keyword || '').trim(); params.sort = p.sort || 'mr' }
  else if (blockForm.type === 'serial') { params.day = Number(p.day) || 0 }
  else if (blockForm.type === 'category') {
    params.category = String(p.category || '')
    params.sub = String(p.sub || '')
    params.time = p.time || 'a'
    params.sort = p.sort || 'mv'
  }
  return {
    type: blockForm.type,
    enabled: blockForm.enabled,
    pageLimit: blockForm.pageLimit,
    params,
  }}

async function saveBlock() {
  if (blockForm.type === 'search' && !String(blockForm.params.keyword || '').trim()) {
    error.value = '请填写搜索关键词'
    return
  }
  saving.value = true
  error.value = ''
  try {
    const payload = buildBlockPayload()
    if (editId.value) await auto.updateBlock(editId.value, payload)
    else await auto.createBlock(payload)
    backToOverview()
  } catch (e: any) {
    error.value = String(e?.message || e)
  } finally {
    saving.value = false
  }
}

async function removeBlock() {
  if (!editId.value) { backToOverview(); return }
  saving.value = true
  error.value = ''
  try {
    await auto.deleteBlock(editId.value)
    backToOverview()
  } catch (e: any) {
    error.value = String(e?.message || e)
  } finally {
    saving.value = false
  }
}

async function runNow() {
  error.value = ''
  try {
    const j = await auto.runNow()
    if (j && j.started === false) error.value = '任务正在运行，等这一轮跑完再点'
  } catch (e: any) { error.value = String(e?.message || e) }
}

async function saveActive() {
  if (!ready.value) return true
  saving.value = true
  error.value = ''
  try {
    await auto.saveSettings({ ...form })
    syncForm()
    return true
  } catch (e: any) {
    error.value = String(e?.message || e)
    return false
  } finally {
    saving.value = false
  }
}

defineExpose({ saveActive })
</script>

<style scoped>
.jmz-ingest-settings {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  flex: 1;
  min-height: 0;
}
.jmz-ingest-side {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 12px;
  border-right: 1px solid #232730;
  background: #0c0e13;
}
.jmz-ingest-side-cap { display: flex; align-items: center; padding: 2px 4px 9px; font-size: 12px; color: #7b8292; }
.jmz-ingest-side-cap b { margin-left: auto; font-size: 11px; color: #8fa9f2; }
.jmz-ingest-block-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; }
.jmz-ingest-block-item {
  display: flex; align-items: flex-start; gap: 8px; width: 100%;
  padding: 8px; border: 1px solid transparent; border-radius: 7px;
  background: none; text-align: left; cursor: pointer;
}
.jmz-ingest-block-item.is-on { border-color: rgba(79,124,255,.24); background: rgba(79,124,255,.08); }
.jmz-ingest-block-item.is-off { opacity: .55; }
.jmz-ingest-block-ico {
  width: 20px; height: 20px; flex: none; display: grid; place-items: center;
  border-radius: 5px; background: #1d2737; color: #aebfff; font-size: 10.5px;
}
.jmz-ingest-block-main { min-width: 0; flex: 1; }
.jmz-ingest-block-name { display: block; font-size: 12px; font-weight: 600; color: #dfe4ee; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.jmz-ingest-block-sub { display: block; margin-top: 3px; font-size: 10px; color: #7c8494; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.jmz-ingest-block-dot { width: 6px; height: 6px; margin-top: 6px; border-radius: 50%; background: #4a5160; flex: none; }
.jmz-ingest-block-dot.on { background: #30c48d; box-shadow: 0 0 0 3px rgba(48,196,141,.09); }
.jmz-ingest-empty-hint { padding: 10px 6px; font-size: 11px; color: #565c69; line-height: 1.6; }
.jmz-ingest-add {
  flex: none; height: 30px; margin-top: 8px; border: 1px dashed #3c528f; border-radius: 7px;
  background: rgba(79,124,255,.06); color: #aebfff; font-size: 12px; font-weight: 600; cursor: pointer;
}
.jmz-ingest-side-note { margin-top: 10px; padding: 9px 4px 2px; border-top: 1px solid #1b1f28; font-size: 10.5px; line-height: 1.65; color: #565c69; }
.jmz-ingest-detail { min-width: 0; min-height: 0; overflow-y: auto; }
.jmz-ingest-pane { padding: 12px 16px 14px; }
.jmz-ingest-head { display: flex; align-items: center; gap: 8px; min-height: 32px; }
.jmz-ingest-head-sp { flex: 1; }
.jmz-ingest-title { font-size: 14px; font-weight: 650; color: #e9ebf0; }
.jmz-ingest-sub { margin-top: 3px; font-size: 11.5px; color: #7b8292; line-height: 1.45; }
.jmz-ingest-enable { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; color: #7b8292; white-space: nowrap; flex-shrink: 0; }
.jmz-ingest-badge {
  display: inline-flex; align-items: center; height: 21px; padding: 0 7px; border-radius: 5px;
  border: 1px solid rgba(48,196,141,.28); background: rgba(48,196,141,.08); color: #5fd7a6; font-size: 11px; white-space: nowrap;
}
.jmz-ingest-badge.is-paused { border-color: #2a303c; background: #14171e; color: #8d93a2; }
.jmz-ingest-badge.is-cooling { border-color: rgba(245,185,66,.28); background: rgba(245,185,66,.08); color: #f5c96b; }
.jmz-ingest-off-note { margin: 5px 0 0; font-size: 10.5px; color: #7b8292; }
.jmz-ingest-metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 10px; }
.jmz-ingest-metric { padding: 8px 10px 7px; border: 1px solid #232730; border-radius: 8px; background: #12151c; }
.jmz-ingest-metric b { display: block; font-size: 17px; line-height: 1.15; color: #dfe4ee; }
.jmz-ingest-metric b.is-green { color: #5fd7a6; }
.jmz-ingest-metric b.is-blue { color: #aebfff; }
.jmz-ingest-metric span { display: block; margin-top: 2px; font-size: 11px; color: #6a707d; }
.jmz-ingest-current { margin-top: 10px; padding: 9px 10px; border: 1px solid #252b36; border-radius: 8px; background: #10131a; }
.jmz-ingest-current-main { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.jmz-ingest-current-label { font-size: 11.5px; color: #cfd6e4; }
.jmz-ingest-current-meta { margin-left: auto; font-size: 10.5px; color: #6a707d; }
.jmz-ingest-bar { height: 4px; margin-top: 8px; overflow: hidden; border-radius: 2px; background: #1d222c; }
.jmz-ingest-bar i { display: block; height: 4px; background: linear-gradient(90deg, #3f6df0, #7d9bff); }
.jmz-ingest-empty { margin-top: 10px; padding: 12px; border: 1px dashed #252b36; border-radius: 8px; color: #6f7686; font-size: 11.5px; text-align: center; }
.jmz-ingest-sec-head { display: flex; align-items: center; gap: 8px; margin: 12px 0 6px; font-size: 12px; color: #8d93a2; }
.jmz-ingest-sec-sp { flex: 1; }
.jmz-ingest-sec-hint { font-size: 10.5px; color: #565c69; }
.jmz-ingest-link { padding: 0; border: 0; background: none; color: #7d9bff; font-size: 11px; cursor: pointer; }
.jmz-ingest-block-rows { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.jmz-ingest-block-rows > .jmz-ingest-muted { grid-column: 1 / -1; }
.jmz-ingest-block-card {
  display: flex; flex-direction: column; align-items: flex-start; gap: 6px; width: 100%;
  padding: 10px 11px; border: 1px solid #232730; border-radius: 8px; background: #11141b;
  text-align: left; cursor: pointer;
}
.jmz-ingest-block-card:hover { border-color: #2f3648; background: #141821; }
.jmz-ingest-block-card.is-off { opacity: 0.7; }
.jmz-ingest-block-card-top { display: flex; align-items: center; justify-content: space-between; width: 100%; }
.jmz-ingest-block-card-ico {
  width: 22px; height: 22px; display: grid; place-items: center; border-radius: 5px;
  background: #1d2737; color: #aebfff; font-size: 12px;
}
.jmz-ingest-block-card-t {
  min-width: 0; max-width: 100%; font-size: 13.5px; font-weight: 600; color: #dfe4ee;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.jmz-ingest-block-card-s { font-size: 12.5px; color: #7b8292; }
.jmz-ingest-block-card-s b { color: #5fd7a6; }
.jmz-ingest-row-dot { width: 6px; height: 6px; border-radius: 50%; background: #4a5160; flex: none; }
.jmz-ingest-row-dot.on { background: #30c48d; }
.jmz-ingest-runs { display: flex; flex-direction: column; }
.jmz-ingest-run-row { display: flex; align-items: center; gap: 8px; padding: 5px 0; border-bottom: 1px solid #171b23; font-size: 10.5px; }
.jmz-ingest-run-row:last-child { border-bottom: 0; }
.jmz-ingest-run-time { width: 36px; color: #5f6675; font-family: Consolas, monospace; }
.jmz-ingest-run-type { width: 76px; color: #9fb2d6; }
.jmz-ingest-run-result { min-width: 0; }
.jmz-ingest-run-result .is-ok { color: #5fd7a6; }
.jmz-ingest-run-result .is-dim { color: #6a707d; }
.jmz-ingest-run-result .is-bad { color: #ff8d8d; }
.jmz-ingest-run-cursor { margin-left: auto; color: #5f6675; font-family: Consolas, monospace; font-size: 9.5px; }
.jmz-ingest-muted { font-size: 11px; color: #6f7686; }
.jmz-ingest-back {
  width: 26px; height: 26px; margin-top: 1px; padding: 0; border: 1px solid #2a2f3a;
  border-radius: 6px; background: none; color: #9aa0ae; font-size: 13px; cursor: pointer;
}
.jmz-ingest-block { margin-top: 12px; }
.jmz-ingest-label { display: flex; align-items: baseline; gap: 7px; margin-bottom: 6px; font-size: 12px; color: #8d93a2; }
.jmz-ingest-hint { font-size: 10.5px; color: #565c69; }
.jmz-ingest-type-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; }
.jmz-ingest-type-grid--pick { grid-template-columns: repeat(2, 1fr); gap: 10px; margin-top: 10px; }
.jmz-ingest-type-card {
  display: flex; flex-direction: column; align-items: flex-start; gap: 4px;
  padding: 9px 10px; border: 1px solid #232730; border-radius: 8px; background: #11141b; text-align: left; cursor: pointer;
}
.jmz-ingest-type-card.is-on { border-color: #3c528f; background: rgba(79,124,255,.09); }
.jmz-ingest-type-ico { width: 22px; height: 22px; display: grid; place-items: center; border-radius: 5px; background: #1d2737; color: #aebfff; font-size: 11px; }
.jmz-ingest-type-t { font-size: 12px; font-weight: 600; color: #b6bcc9; }
.jmz-ingest-type-card.is-on .jmz-ingest-type-t { color: #d5e0ff; }
.jmz-ingest-type-s { font-size: 10px; color: #5f6675; line-height: 1.4; }
.jmz-ingest-type-f { font-size: 9.5px; color: #6f7fae; font-family: Consolas, monospace; margin-top: 2px; }
.jmz-ingest-radio-row { display: flex; flex-wrap: wrap; gap: 6px; }
.jmz-ingest-radio {
  height: 28px; padding: 0 11px; border-radius: 6px; border: 1px solid #2a2f3a;
  background: #12151c; color: #9aa0ae; font-size: 11.5px; cursor: pointer;
}
.jmz-ingest-radio.is-on { border-color: #3c528f; background: rgba(79,124,255,.10); color: #c9d7ff; }
.jmz-ingest-hint-block { font-size: 11.5px; color: #6f7686; line-height: 1.6; }
.jmz-ingest-adv-row { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; font-size: 11.5px; color: #8d93a2; }
.jmz-ingest-adv-k { width: 88px; flex: none; color: #7b8292; }
.jmz-ingest-adv-desc { flex: 1; font-size: 10.5px; color: #5f6675; line-height: 1.5; }
.jmz-ingest-adv-note { margin-top: 2px; font-size: 10.5px; color: #5f6675; line-height: 1.6; }
.jmz-ingest-error { margin: 8px 0 0; font-size: 11.5px; color: #ff8d8d; }
.jmz-ingest-foot { display: flex; align-items: center; gap: 8px; margin-top: 14px; padding-top: 10px; border-top: 1px solid #1b1f28; }
/* ── 统一字号：小字≥12px、正文13px、标题15px、大数字18px，避免忽大忽小 ── */
.jmz-ingest-title { font-size: 15px; }
.jmz-ingest-sub { font-size: 12.5px; }
.jmz-ingest-enable,
.jmz-ingest-badge { font-size: 12px; }
.jmz-ingest-off-note { font-size: 12px; }
.jmz-ingest-metric b { font-size: 18px; }
.jmz-ingest-metric span { font-size: 12px; }
.jmz-ingest-current-label { font-size: 12.5px; }
.jmz-ingest-current-meta { font-size: 12px; }
.jmz-ingest-empty { font-size: 12.5px; }
.jmz-ingest-sec-head { font-size: 13px; }
.jmz-ingest-sec-hint,
.jmz-ingest-link { font-size: 12px; }
.jmz-ingest-run-row { font-size: 12px; }
.jmz-ingest-run-cursor { font-size: 12px; }
.jmz-ingest-muted { font-size: 12px; }
.jmz-ingest-label { font-size: 13px; }
.jmz-ingest-hint { font-size: 12px; }
.jmz-ingest-type-t { font-size: 13px; }
.jmz-ingest-type-s { font-size: 12px; }
.jmz-ingest-type-f { font-size: 11.5px; }
.jmz-ingest-type-ico { font-size: 12px; }
.jmz-ingest-hint-block { font-size: 12.5px; }
.jmz-ingest-adv-row { font-size: 12.5px; }
.jmz-ingest-adv-desc,
.jmz-ingest-adv-note { font-size: 12px; }
.jmz-ingest-error { font-size: 12.5px; }
</style>
