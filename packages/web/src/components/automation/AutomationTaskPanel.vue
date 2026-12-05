<template>
  <div class="jmz-auto-settings">
    <section class="jmz-auto-detail">
      <div v-if="view === 'overview'" class="jmz-auto-pane">
        <div class="jmz-auto-head">
          <div>
            <div class="jmz-auto-title">作品简介刮削</div>
            <div class="jmz-auto-sub">按启用源自动补齐简介，已保存的简介不会被清掉。</div>
          </div>
          <span class="jmz-auto-head-sp" />
          <span class="jmz-auto-badge" :class="`is-${auto.status}`">{{ auto.statusText }}</span>
          <span class="jmz-auto-enable">
            <span>启用</span>
            <n-switch v-model:value="form.enabled" />
          </span>
          <n-button :disabled="!auto.settings.enabled" @click="runNow">立即运行</n-button>
          <n-button type="primary" @click="view = 'rules'">运行规则</n-button>
        </div>

        <p v-if="!form.enabled" class="jmz-auto-off-note">任务当前关闭。打开上方开关并保存后，才会开始取本。</p>

        <div class="jmz-auto-metrics">
          <div class="jmz-auto-metric">
            <b>{{ fmt(activeCounts.pending) }}</b>
            <span>待处理</span>
          </div>
          <div class="jmz-auto-metric">
            <b class="is-green">{{ fmt(activeCounts.complete) }}</b>
            <span>已刮全</span>
          </div>
          <div class="jmz-auto-metric">
            <b class="is-blue">{{ current ? current.ordinal : '—' }}</b>
            <span>当前轮次</span>
          </div>
        </div>

        <div class="jmz-auto-current" v-if="current">
          <div class="jmz-auto-current-main">
            <span class="jmz-auto-code">JM{{ current.comic.id }}</span>
            <span class="jmz-auto-current-name">{{ current.comic.name }}</span>
            <span class="jmz-auto-current-meta">来源进度 {{ current.done }}/{{ current.total }}</span>
          </div>
          <div class="jmz-auto-bar"><i :style="{ width: `${current.percent}%` }" /></div>
        </div>
        <div v-else class="jmz-auto-empty">
          {{ auto.status === 'idle' ? '队列已空，全部作品均已刮全。' : '当前没有正在处理的作品。' }}
        </div>

        <div class="jmz-auto-sec-head">
          <span>规则摘要</span>
          <span class="jmz-auto-sec-sp" />
          <button type="button" class="jmz-auto-link" @click="view = 'rules'">调整</button>
        </div>
        <div class="jmz-auto-rule-grid">
          <div><span class="k">目标范围</span><span class="v">只取尚未刮全的作品</span></div>
          <div><span class="k">排序</span><span class="v">{{ sortSummary }}</span></div>
          <div><span class="k">每轮取</span><span class="v">{{ form.batchSize }} 本</span></div>
          <div><span class="k">失败冷却</span><span class="v">{{ form.cooldownMinutes }} 分钟</span></div>
        </div>

        <div class="jmz-auto-sec-head">
          <span>已启用来源</span>
          <span class="jmz-auto-sec-sp" />
          <span class="jmz-auto-sec-hint">{{ auto.sources.enabled }} 个</span>
        </div>
        <div class="jmz-auto-source-line">
          <span v-for="s in auto.sources.list" :key="s.id" class="jmz-auto-source-chip">
            <i />
            {{ s.label }}
          </span>
          <span v-if="!auto.sources.list.length" class="jmz-auto-muted">还没有启用任何简介源</span>
          <button v-if="!auto.sources.list.length" type="button" class="jmz-auto-link" @click="view = 'rules'">去配置来源</button>
        </div>

        <div class="jmz-auto-sec-head">
          <span>最近运行</span>
          <span class="jmz-auto-sec-sp" />
          <button type="button" class="jmz-auto-link" @click="openRuns">全部历史 →</button>
        </div>
        <div class="jmz-auto-runs">
          <div v-for="run in auto.recentRuns.slice(0, 4)" :key="run.id" class="jmz-auto-run-row">
            <span class="jmz-auto-run-time">{{ clock(run.finishedAt) }}</span>
            <span class="jmz-auto-run-code">JM{{ run.comicId }}</span>
            <span class="jmz-auto-run-name">{{ run.name }}</span>
            <span class="jmz-auto-run-result">
              <span class="is-ok">{{ run.found }}×200</span><span v-if="run.empty" class="is-bad"> · {{ run.empty }}×404</span><span v-if="run.error" class="is-bad"> · {{ run.error }}×失败</span>
            </span>
          </div>
          <div v-if="!auto.recentRuns.length" class="jmz-auto-muted jmz-auto-runs-empty">还没有运行记录。</div>
        </div>
      </div>

      <div v-else-if="view === 'rules'" class="jmz-auto-pane">
        <div class="jmz-auto-head">
          <button type="button" class="jmz-auto-back" title="返回总览" @click="view = 'overview'">←</button>
          <div>
            <div class="jmz-auto-title">作品简介刮削 · 运行规则</div>
            <div class="jmz-auto-sub">只决定下一本挑谁；已经保存的简介不会被清掉。</div>
          </div>
          <span class="jmz-auto-head-sp" />
          <n-button quaternary @click="resetDefaults">恢复默认</n-button>
        </div>

        <div class="jmz-auto-block">
          <div class="jmz-auto-label">目标范围 <span class="jmz-auto-hint">自动排除已经刮全的作品</span></div>
          <div class="jmz-auto-target">
            <div class="jmz-auto-check">✓</div>
            <div class="jmz-auto-target-main">
              <div class="jmz-auto-target-title">只取尚未刮全的作品</div>
              <div class="jmz-auto-target-sub">
                一本书的 {{ auto.sources.enabled || 0 }} 个启用源都拿到
                <b class="is-green">200</b> 或 <b class="is-red">404</b> 才算完成；网络失败不算完成，冷却后重试，不会一直卡住队首。
              </div>
            </div>
            <div class="jmz-auto-target-count">
              <b>{{ fmt(activeCounts.pending) }}</b>
              待处理 / {{ fmt(activeCounts.total) }}
            </div>
          </div>
        </div>

        <div class="jmz-auto-block">
          <div class="jmz-auto-label">排序依据 <span class="jmz-auto-hint">{{ form.sortBy === 'random' ? '每轮从待处理里随机抽取，没有方向' : '值相同时按编号升序兜底' }}</span></div>
          <div class="jmz-auto-sort-grid">
            <button
              v-for="opt in sortOptions"
              :key="opt.value"
              type="button"
              class="jmz-auto-sort-card"
              :class="{ 'is-on': form.sortBy === opt.value }"
              @click="form.sortBy = opt.value"
            >
              <span class="jmz-auto-radio" />
              <span class="jmz-auto-sort-title">{{ opt.label }}</span>
              <span class="jmz-auto-sort-sub">{{ opt.sub }}</span>
            </button>
          </div>

          <div class="jmz-auto-controls">
            <div v-if="form.sortBy !== 'random'" class="jmz-auto-control">
              <span class="jmz-auto-control-k">方向</span>
              <n-radio-group v-model:value="form.direction">
                <n-radio-button value="asc">最早优先</n-radio-button>
                <n-radio-button value="desc">最新优先</n-radio-button>
              </n-radio-group>
            </div>
            <div class="jmz-auto-control">
              <span class="jmz-auto-control-k">每轮取</span>
              <n-input-number v-model:value="form.batchSize" :min="1" :max="5" style="width: 92px" />
              <span class="jmz-auto-control-suffix">本</span>
            </div>
            <div class="jmz-auto-control">
              <span class="jmz-auto-control-k">失败冷却</span>
              <n-select v-model:value="form.cooldownMinutes" :options="cooldownOptions" style="width: 116px" />
            </div>
          </div>
        </div>

        <div class="jmz-auto-block">
          <div class="jmz-auto-label">刮削来源 <span class="jmz-auto-hint">只启用你信任、能补简介的源，未启用的不参与</span></div>
          <div class="jmz-auto-scr jmz-auto-scr--embed">
            <div v-if="scrLoading" class="jmz-scr-loading"><n-spin size="small" /></div>
            <template v-else>
              <div class="jmz-scr-body">
                <div class="jmz-scr-side">
                  <div class="jmz-scr-side-head">
                    <span>刮削源</span>
                    <em>已启用 {{ scrEnabledCount }} / {{ scrList.length }}</em>
                  </div>
                  <div class="jmz-scr-items">
                    <button
                      v-for="s in scrList"
                      :key="s.id"
                      type="button"
                      :class="['jmz-scr-item', { on: s.id === scrActiveId }]"
                      @click="scrActiveId = s.id"
                    >
                      <span class="jmz-scr-dot" :class="{ off: !s.enabled }" />
                      <span class="jmz-scr-item-label">{{ scrShortLabel(s.label) }}</span>
                      <span class="jmz-scr-item-key" :class="{ muted: !s.fields.length }">{{ scrKeyHint(s) }}</span>
                      <span class="jmz-scr-item-count" :class="{ muted: !s.success }">成功 {{ s.success || 0 }}</span>
                    </button>
                  </div>
                </div>

                <div v-if="scrCurrent" class="jmz-scr-main">
                  <div class="jmz-scr-head">
                    <div class="jmz-scr-title">
                      {{ scrShortLabel(scrCurrent.label) }}
                      <span class="jmz-scr-cap" :class="`is-${scrCurrent.capabilities?.synopsis || 'none'}`">{{ scrCapLabel(scrCurrent.capabilities?.synopsis) }}</span>
                    </div>
                    <n-switch
                      :value="scrCurrent.enabled"
                      size="small"
                      :loading="scrSavingId === scrCurrent.id"
                      @update:value="scrToggle(scrCurrent, $event)"
                    />
                  </div>

                  <div class="jmz-scr-desc">{{ scrCurrent.description || scrCurrent.baseUrl }}</div>
                  <div class="jmz-scr-meta">
                    <span>{{ scrCurrent.baseUrl }}</span>
                    <span class="jmz-sep">·</span>
                    <span>并发 {{ scrCurrent.rateLimit?.concurrency ?? '—' }} · 间隔 {{ scrCurrent.rateLimit?.delayMs ?? '—' }}ms</span>
                  </div>

                  <div v-if="scrCurrent.fields.length" class="jmz-scr-form">
                    <label v-for="f in scrCurrent.fields" :key="f.key" class="jmz-scr-field">
                      <span class="jmz-scr-field-label">{{ f.label }}</span>
                      <n-input
                        v-model:value="scrCurrent.values[f.key]"
                        size="small"
                        :type="f.secret ? 'password' : 'text'"
                        :show-password-on="f.secret ? 'click' : undefined"
                        :placeholder="f.placeholder || ''"
                        :disabled="scrSavingId === scrCurrent.id"
                      />
                      <span v-if="f.hint" class="jmz-scr-field-hint">{{ f.hint }}</span>
                    </label>
                  </div>
                  <div v-else class="jmz-scr-empty">
                    这个源不需要额外配置，启用后直接参与刮削。需要鉴权或单独代理的源才会在这里出现输入框。
                  </div>
                </div>
              </div>

              <n-alert v-if="scrErrorMsg" type="error" :show-icon="true" closable style="margin-top: 10px" @close="scrErrorMsg = ''">
                {{ scrErrorMsg }}
              </n-alert>
            </template>
          </div>
        </div>

        <div v-if="SHARE_ENABLED" class="jmz-auto-block">
          <div class="jmz-auto-label">共享简介库 <span class="jmz-auto-hint">导出为每个源一个 JSONL，放进 git 后其他机器导入就能跳过重复刮削</span></div>
          <div class="jmz-auto-share">
            <n-input
              v-model:value="share.dir"
              size="small"
              placeholder="选择或输入共享目录（如仓库里的 shared/descriptions）"
              :disabled="!!share.busy"
            />
            <n-button v-if="canBrowseDir" size="small" :disabled="!!share.busy" @click="browseShareDir">浏览</n-button>
            <n-button size="small" :loading="share.busy === 'export'" :disabled="!!share.busy" @click="shareExport">导出</n-button>
            <n-button size="small" type="primary" :loading="share.busy === 'import'" :disabled="!!share.busy" @click="shareImport">导入</n-button>
          </div>
          <div class="jmz-auto-share-foot">
            {{ share.msg || '只包含刮削到的简介和「确认没有」的结果，不含账号、令牌或代理；git commit / push 仍由你手动执行。' }}
          </div>
        </div>
        <p v-if="error" class="jmz-auto-error">{{ error }}</p>
      </div>

    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useAutomationStore } from '@/stores/automation'
import { getJson, postJson } from '@/api'
import { useMessage } from 'naive-ui'
import type { AutomationSettings } from '@/types'

const message = useMessage()

const auto = useAutomationStore()
const view = ref<'overview' | 'rules'>('overview')
const error = ref('')
const saving = ref(false)
const ready = ref(false)
const syncing = ref(false)
const dirty = ref(false)

const DEFAULT_FORM: AutomationSettings = {
  enabled: false,
  sortBy: 'create_time',
  direction: 'asc',
  batchSize: 1,
  cooldownMinutes: 30,
  intervalSeconds: 20,
  idleCheckSeconds: 300,
}

const form = reactive<AutomationSettings>({ ...DEFAULT_FORM })

function syncForm() {
  syncing.value = true
  Object.assign(form, DEFAULT_FORM, auto.settings || {})
  dirty.value = false
  syncing.value = false
}
watch(() => auto.settings, () => {
  if (!dirty.value) syncForm()
}, { deep: true })
watch(form, () => {
  if (!syncing.value && ready.value) dirty.value = true
}, { deep: true })

onMounted(async () => {
  await auto.load()
  syncForm()
  ready.value = Boolean(auto.loaded)
})

const activeCounts = computed(() => auto.counts || { total: 0, complete: 0, pending: 0, todayComplete: 0, cooling: 0 })
const current = computed(() => auto.current)

const sortOptions = [
  { label: '编号', value: 'id', sub: 'JM 编号，从小到大' },
  { label: '本子更新时间', value: 'addtime', sub: '站内时间，最近更新的优先' },
  { label: '本地入库时间', value: 'create_time', sub: '最早进入本地的优先' },
  { label: '随机', value: 'random', sub: '每轮从待处理里随机抽取，不看顺序' },
]
const cooldownOptions = [
  { label: '10 分钟', value: 10 },
  { label: '30 分钟', value: 30 },
  { label: '60 分钟', value: 60 },
  { label: '120 分钟', value: 120 },
]

const sortLabel = computed(() => sortOptions.find((o) => o.value === form.sortBy)?.label || '本地入库时间')
const directionLabel = computed(() => (form.direction === 'desc' ? '最新优先' : '最早优先'))
const sortSummary = computed(() => (form.sortBy === 'random' ? sortLabel.value : `${sortLabel.value} · ${directionLabel.value}`))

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
function resetDefaults() {
  Object.assign(form, DEFAULT_FORM)
  error.value = ''
}

async function saveActive() {
  if (!ready.value) return true
  if (saving.value) return true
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

function openRuns() {
  auto.runsOpen = true
  auto.loadRuns()
}

// ── 刮削源（原独立 ScraperSourcesPanel 收编为任务内「刮削源」视图）──
interface ScrField { key: string; label: string; placeholder?: string; hint?: string; secret?: boolean }
interface ScrSource {
  id: string; label: string; baseUrl: string; description?: string
  capabilities?: { synopsis?: string; byCode?: boolean }
  rateLimit?: { concurrency?: number; delayMs?: number }
  fields: ScrField[]; enabled: boolean; values: Record<string, string>
  success?: number
}
const scrList = ref<ScrSource[]>([])
const scrActiveId = ref('')
const scrLoading = ref(true)
const scrSavingId = ref('')
const scrErrorMsg = ref('')
const scrCurrent = computed(() => scrList.value.find((s) => s.id === scrActiveId.value) || null)
const scrEnabledCount = computed(() => scrList.value.filter((s) => s.enabled).length)

function scrCapLabel(v?: string) {
  if (v === 'full') return '完整简介'
  if (v === 'blurb') return '摘要'
  return '仅作映射'
}
function scrKeyHint(s: ScrSource) {
  if (!s.fields.length) return '—'
  return s.fields.map((f) => f.label).join(' / ')
}
function scrShortLabel(label: string) {
  const s = String(label || '').replace(/（[^）]*）/g, '').trim()
  return s || String(label || '')
}

async function scrLoad() {
  scrLoading.value = true
  scrErrorMsg.value = ''
  try {
    const j = await getJson('/scrapers')
    if (!j.ok) throw new Error(j.message || '读取刮削源失败')
    scrList.value = (j.list || []).map((s: ScrSource) => ({
      ...s,
      fields: Array.isArray(s.fields) ? s.fields : [],
      values: { ...(s.values || {}) },
    }))
    if (!scrList.value.some((s) => s.id === scrActiveId.value)) scrActiveId.value = scrList.value[0]?.id || ''
  } catch (e: any) {
    scrErrorMsg.value = String(e?.message || e)
  } finally {
    scrLoading.value = false
  }
}
type ScrTarget = ScrSource
async function scrSend(id: string, body: Record<string, any>) {
  const j = await postJson('/scrapers/config', { id, ...body })
  if (!j.ok) throw new Error(j.message || '保存失败')
}
async function scrToggle(s: ScrSource, v: boolean) {
  scrSavingId.value = s.id
  try {
    await scrSend(s.id, { enabled: v })
    s.enabled = v
    message.success(`${s.label} 已${v ? '启用' : '停用'}`)
  } catch (e: any) {
    scrErrorMsg.value = String(e?.message || e)
  } finally {
    scrSavingId.value = ''
  }
}
async function scrSaveCurrent() {
  if (!scrCurrent.value) return true
  scrSavingId.value = scrCurrent.value.id
  try {
    await scrSend(scrCurrent.value.id, { values: { ...scrCurrent.value.values } })
    message.success(`${scrCurrent.value.label} 配置已保存`)
    return true
  } catch (e: any) {
    scrErrorMsg.value = String(e?.message || e)
    return false
  } finally {
    scrSavingId.value = ''
  }
}

// ── 共享简介库（导出 / 导入 JSONL，多台机器复用刮削结果）──
// 暂时隐藏：简介按需手动搜本即可，不默认做跨机共享。后端接口保留，改回 true 即可恢复入口。
const SHARE_ENABLED = false
const share = reactive({ dir: '', busy: '' as '' | 'export' | 'import', msg: '' })
const canBrowseDir = computed(() => typeof (window as any).ewvjs?.api?.browseDir === 'function')

async function shareLoad() {
  try {
    const j = await getJson('/scrapers/share')
    if (j.ok) share.dir = j.dir || ''
  } catch {
    // 共享目录只影响这块面板，读不到不影响刮削源本身
  }
}

async function shareSaveDir() {
  const j = await postJson('/scrapers/share', { dir: share.dir })
  if (!j.ok) throw new Error(j.message || '保存共享目录失败')
  share.dir = j.dir || share.dir
}

async function browseShareDir() {
  const api = (window as any).ewvjs?.api
  if (typeof api?.browseDir !== 'function') return
  const picked = await api.browseDir(share.dir || undefined).catch(() => '')
  if (picked) share.dir = picked
}

async function shareExport() {
  share.busy = 'export'
  share.msg = ''
  try {
    await shareSaveDir()
    const j = await postJson('/scrapers/share/export', {})
    if (!j.ok) throw new Error(j.message || '导出失败')
    share.msg = `已导出 ${j.sources} 个源 / ${fmt(j.total)} 条到 ${j.dir}`
    message.success('刮削记录已导出，可放进 git 提交')
  } catch (e: any) {
    share.msg = String(e?.message || e)
  } finally {
    share.busy = ''
  }
}

async function shareImport() {
  share.busy = 'import'
  share.msg = ''
  try {
    await shareSaveDir()
    const j = await postJson('/scrapers/share/import', {})
    if (!j.ok) throw new Error(j.message || '导入失败')
    const ignored = (Number(j.invalid) || 0) + (Number(j.unknown) || 0)
    const extra = ignored ? `，忽略 ${fmt(ignored)} 条无效或已下架的源` : ''
    share.msg = `已导入 ${j.files} 个文件：新增 ${fmt(j.inserted)}，补全 ${fmt(j.upgraded)}，跳过 ${fmt(j.skipped)}${extra}`
    message.success('共享简介已合并')
    await scrLoad()
    await auto.load()
  } catch (e: any) {
    share.msg = String(e?.message || e)
  } finally {
    share.busy = ''
  }
}

watch(() => view.value, async (v, old) => {
  // 第一次切进「运行规则」（内含刮削来源）才加载；顺手把源列表同步给自动化 store 的 sources
  if (v === 'rules' && old !== 'rules') {
    await scrLoad()
    if (SHARE_ENABLED) await shareLoad()
    if (scrList.value.length) auto.sources = { ...(auto.sources || {}), list: scrList.value, enabled: scrList.value.filter((s) => s.enabled).length }
  }
})

async function runNow() {
  if (!auto.settings.enabled) return
  error.value = ''
  try {
    await auto.runNow()
  } catch (e: any) {
    error.value = String(e?.message || e)
  }
}

defineExpose({
  saveActive,
  /** 设置弹窗点「保存」时，把当前选中的刮削源配置一起落盘（若停在该视图） */
  saveScrapers: scrSaveCurrent,
})
</script>

<style scoped>
.jmz-auto-settings {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  flex: 1;
  min-height: 0;
}
.jmz-auto-side {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 12px;
  border-right: 1px solid #232730;
  background: #0c0e13;
}
.jmz-auto-side-cap {
  display: flex;
  align-items: center;
  padding: 2px 4px 9px;
  font-size: 12px;
  color: #7b8292;
}
.jmz-auto-side-cap b {
  margin-left: auto;
  font-size: 11px;
  color: #8fa9f2;
}
.jmz-auto-task-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  padding: 9px 8px;
  border: 1px solid rgba(79, 124, 255, 0.2);
  border-radius: 7px;
  background: rgba(79, 124, 255, 0.08);
  text-align: left;
}
.jmz-auto-dot {
  width: 6px;
  height: 6px;
  margin-top: 6px;
  border-radius: 50%;
  background: #30c48d;
  flex: none;
}
.jmz-auto-dot.is-paused,
.jmz-auto-dot.is-blocked { background: #6a707d; box-shadow: none; }
.jmz-auto-dot.is-cooling { background: #f5b942; }
.jmz-auto-task-main { min-width: 0; }
.jmz-auto-task-name {
  display: block;
  font-size: 13px;
  font-weight: 600;
  color: #dfe4ee;
  line-height: 1.35;
}
.jmz-auto-task-sub {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  color: #7c8494;
  line-height: 1.4;
}
.jmz-auto-detail {
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
}
.jmz-auto-pane {
  padding: 12px 16px 14px;
}
/* 刮削源视图占满详情高度，源列表与配置区另作滚动 */
.jmz-auto-scr {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
/* 嵌进「运行规则」的刮削来源：不定满高，给内部固定高度让其自身滚动 */
.jmz-auto-scr--embed {
  height: auto;
}
.jmz-auto-scr--embed .jmz-scr-body {
  flex: none;
  height: 300px;
}
.jmz-auto-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
}
.jmz-auto-head-sp { flex: 1; }
.jmz-auto-enable {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: #7b8292;
  white-space: nowrap;
  flex-shrink: 0;
}
.jmz-auto-off-note {
  margin: 5px 0 0;
  font-size: 10.5px;
  color: #7b8292;
}
.jmz-auto-title {
  font-size: 14px;
  font-weight: 650;
  color: #e9ebf0;
}
.jmz-auto-sub {
  margin-top: 3px;
  font-size: 11.5px;
  color: #7b8292;
  line-height: 1.45;
}
.jmz-auto-badge {
  display: inline-flex;
  align-items: center;
  height: 21px;
  padding: 0 7px;
  border: 1px solid rgba(48, 196, 141, 0.28);
  border-radius: 5px;
  background: rgba(48, 196, 141, 0.08);
  color: #5fd7a6;
  font-size: 11px;
  white-space: nowrap;
}
.jmz-auto-badge.is-paused,
.jmz-auto-badge.is-blocked {
  border-color: #2a303c;
  background: #14171e;
  color: #8d93a2;
}
.jmz-auto-badge.is-cooling {
  border-color: rgba(245, 185, 66, 0.28);
  background: rgba(245, 185, 66, 0.08);
  color: #f5c96b;
}
.jmz-auto-metrics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 10px;
}
.jmz-auto-metric {
  padding: 8px 10px 7px;
  border: 1px solid #232730;
  border-radius: 8px;
  background: #12151c;
}
.jmz-auto-metric b { display: block; font-size: 17px; line-height: 1.15; color: #dfe4ee; }
.jmz-auto-metric b.is-green { color: #5fd7a6; }
.jmz-auto-metric b.is-blue { color: #aebfff; }
.jmz-auto-metric span { display: block; margin-top: 2px; font-size: 11px; color: #6a707d; }
.jmz-auto-current {
  margin-top: 10px;
  padding: 9px 10px;
  border: 1px solid #252b36;
  border-radius: 8px;
  background: #10131a;
}
.jmz-auto-current-main { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.jmz-auto-code { font-family: Consolas, monospace; font-size: 11px; color: #a9b8e6; flex: none; }
.jmz-auto-current-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: #cfd6e4;
}
.jmz-auto-current-meta { margin-left: auto; flex: none; font-size: 10.5px; color: #6a707d; }
.jmz-auto-bar {
  height: 4px;
  margin-top: 8px;
  overflow: hidden;
  border-radius: 2px;
  background: #1d222c;
}
.jmz-auto-bar i { display: block; height: 4px; background: linear-gradient(90deg, #3f6df0, #7d9bff); }
.jmz-auto-empty {
  margin-top: 10px;
  padding: 12px;
  border: 1px dashed #252b36;
  border-radius: 8px;
  color: #6f7686;
  font-size: 11.5px;
  text-align: center;
}
.jmz-auto-sec-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 12px 0 6px;
  font-size: 12px;
  color: #8d93a2;
}
.jmz-auto-sec-sp { flex: 1; }
.jmz-auto-sec-hint { font-size: 10.5px; color: #565c69; }
.jmz-auto-link {
  padding: 0;
  border: 0;
  background: none;
  color: #7d9bff;
  font-size: 11px;
  cursor: pointer;
}
.jmz-auto-rule-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 5px 20px;
}
.jmz-auto-rule-grid > div {
  display: flex;
  gap: 8px;
  font-size: 11.5px;
  line-height: 1.55;
}
.jmz-auto-rule-grid .k { width: 58px; flex: none; color: #6a707d; }
.jmz-auto-rule-grid .v { color: #b6bcc9; }
.jmz-auto-source-line { display: flex; flex-wrap: wrap; gap: 6px; }
.jmz-auto-source-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 20px;
  padding: 0 7px;
  border: 1px solid #2a3140;
  border-radius: 4px;
  background: #151820;
  color: #9aa0ae;
  font-size: 10.5px;
}
.jmz-auto-source-chip i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #30c48d;
}
.jmz-auto-runs { display: flex; flex-direction: column; }
.jmz-auto-run-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 0;
  border-bottom: 1px solid #171b23;
  font-size: 10.5px;
}
.jmz-auto-run-row:last-child { border-bottom: 0; }
.jmz-auto-run-time { width: 36px; color: #5f6675; font-family: Consolas, monospace; }
.jmz-auto-run-code { width: 72px; color: #9fb2d6; font-family: Consolas, monospace; }
.jmz-auto-run-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #aeb5c4;
}
.jmz-auto-run-result { margin-left: auto; color: #8d93a2; white-space: nowrap; }
.jmz-auto-run-result .is-ok { color: #5fd7a6; }
.jmz-auto-run-result .is-bad { color: #ff8d8d; }
.jmz-auto-muted { font-size: 11px; color: #6f7686; }
.jmz-auto-runs-empty { padding: 6px 0; }
.jmz-auto-back {
  width: 26px;
  height: 26px;
  margin-top: 1px;
  padding: 0;
  border: 1px solid #2a2f3a;
  border-radius: 6px;
  background: none;
  color: #9aa0ae;
  font-size: 13px;
  cursor: pointer;
}
.jmz-auto-block { margin-top: 10px; }
.jmz-auto-label {
  display: flex;
  align-items: baseline;
  gap: 7px;
  margin-bottom: 6px;
  font-size: 12px;
  color: #8d93a2;
}
.jmz-auto-hint { font-size: 10.5px; color: #565c69; }
.jmz-auto-target {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 9px 10px;
  border: 1px solid #2a3140;
  border-radius: 7px;
  background: #12151c;
}
.jmz-auto-check {
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  margin-top: 1px;
  border: 1px solid #3c528f;
  border-radius: 4px;
  background: rgba(79, 124, 255, 0.15);
  color: #b9c9ff;
  font-size: 10px;
  flex: none;
}
.jmz-auto-target-main { min-width: 0; }
.jmz-auto-target-title { font-size: 12px; font-weight: 600; color: #cfd6e4; line-height: 1.4; }
.jmz-auto-target-sub { margin-top: 3px; font-size: 11px; line-height: 1.55; color: #6f7686; }
.jmz-auto-target-sub b.is-green { color: #5fd7a6; font-weight: 600; }
.jmz-auto-target-sub b.is-red { color: #ff8d8d; font-weight: 600; }
.jmz-auto-target-count {
  margin-left: auto;
  flex: none;
  text-align: right;
  font-size: 10.5px;
  color: #6a707d;
}
.jmz-auto-target-count b { display: block; font-size: 13px; color: #a9b8e6; }
.jmz-auto-sort-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}
.jmz-auto-sort-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  height: 58px;
  padding: 8px 9px;
  border: 1px solid #232730;
  border-radius: 7px;
  background: #11141b;
  text-align: left;
  cursor: pointer;
}
.jmz-auto-sort-card.is-on {
  border-color: #3c528f;
  background: rgba(79, 124, 255, 0.09);
}
.jmz-auto-radio {
  width: 7px;
  height: 7px;
  border: 1px solid #4a5160;
  border-radius: 50%;
}
.jmz-auto-sort-card.is-on .jmz-auto-radio {
  border-color: #7d9bff;
  background: #7d9bff;
  box-shadow: 0 0 0 2px rgba(79, 124, 255, 0.16);
}
.jmz-auto-sort-title { font-size: 11.5px; font-weight: 600; color: #b6bcc9; }
.jmz-auto-sort-card.is-on .jmz-auto-sort-title { color: #d5e0ff; }
.jmz-auto-sort-sub { font-size: 10px; color: #5f6675; line-height: 1.4; }
.jmz-auto-sort-card.is-on .jmz-auto-sort-sub { color: #8fa9f2; }
.jmz-auto-controls {
  display: flex;
  align-items: center;
  gap: 22px;
  margin-top: 9px;
}
.jmz-auto-control { display: inline-flex; align-items: center; gap: 7px; }
.jmz-auto-control-k { font-size: 11px; color: #7b8292; }
.jmz-auto-control-suffix { font-size: 11px; color: #7b8292; }
.jmz-auto-share { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
.jmz-auto-share :deep(.n-input) { flex: 1; min-width: 0; }
.jmz-auto-share-foot { margin-top: 7px; font-size: 12px; line-height: 1.6; color: #6a707d; word-break: break-all; }
.jmz-auto-preview {
  padding: 8px 10px 9px;
  border: 1px solid #252b36;
  border-radius: 7px;
  background: #0b0e14;
}
.jmz-auto-sql {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: Consolas, monospace;
    font-size: 10px;
    color: #6f7fae;
}
.jmz-auto-preview-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 7px;
  font-size: 10.5px;
  color: #8d93a2;
}
.jmz-auto-preview-code { color: #a9b8e6; font-family: Consolas, monospace; flex: none; }
.jmz-auto-preview-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #b6bcc9;
}
.jmz-auto-preview-meta { margin-left: auto; flex: none; color: #5f6675; }
.jmz-auto-preview-empty { padding: 3px 0 1px; }
.jmz-auto-error { margin: 8px 0 0; font-size: 11.5px; color: #ff8d8d; }

/* ── 刮削源视图（原 ScraperSourcesPanel 样式收编于此）── */
.jmz-auto-scr .jmz-scr-loading { padding: 30px 0; display: flex; justify-content: center; }
.jmz-auto-scr .jmz-scr-body { display: flex; gap: 12px; flex: 1; min-height: 0; }
.jmz-auto-scr .jmz-scr-side {
  width: 208px; flex: none; height: 100%; border: 1px solid var(--jmz-border);
  border-radius: 8px; background: #101218; display: flex; flex-direction: column; overflow: hidden;
}
.jmz-auto-scr .jmz-scr-side-head { padding: 11px 12px 8px; font-size: 12.5px; color: var(--jmz-text-2); display: flex; align-items: baseline; gap: 6px; }
.jmz-auto-scr .jmz-scr-side-head em { font-style: normal; font-size: 11.5px; color: var(--jmz-text-3); margin-left: auto; }
.jmz-auto-scr .jmz-scr-items { padding: 0 6px 6px; display: flex; flex-direction: column; gap: 2px; overflow: auto; }
.jmz-auto-scr .jmz-scr-item {
  display: flex; align-items: center; gap: 7px; width: 100%; padding: 8px 8px;
  border: 1px solid transparent; border-radius: 7px; background: transparent;
  color: var(--jmz-text-2); font-size: 13px; text-align: left; cursor: pointer; min-width: 0;
}
.jmz-auto-scr .jmz-scr-item:hover { background: #161922; }
.jmz-auto-scr .jmz-scr-item.on { background: rgba(79, 124, 255, 0.12); border-color: rgba(79, 124, 255, 0.28); color: var(--jmz-text); }
.jmz-auto-scr .jmz-scr-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--jmz-ok); box-shadow: 0 0 8px rgba(48, 196, 141, 0.7); }
.jmz-auto-scr .jmz-scr-dot.off { background: #4a4f5c; box-shadow: none; }
.jmz-auto-scr .jmz-scr-item-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.jmz-auto-scr .jmz-scr-item-key { margin-left: auto; flex: none; font-size: 11px; color: var(--jmz-accent-soft); }
.jmz-auto-scr .jmz-scr-item-key.muted { color: #4d525f; }
.jmz-auto-scr .jmz-scr-item-count { flex: none; font-size: 11px; color: var(--jmz-ok); font-variant-numeric: tabular-nums; }
.jmz-auto-scr .jmz-scr-item-count.muted { color: #4d525f; }
.jmz-auto-scr .jmz-scr-main {
  flex: 1; min-width: 0; height: 100%; padding: 14px 16px; border: 1px solid var(--jmz-border);
  border-radius: 8px; background: #101218; display: flex; flex-direction: column; overflow: auto;
}
.jmz-auto-scr .jmz-scr-head { display: flex; align-items: center; gap: 10px; }
.jmz-auto-scr .jmz-scr-title { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 650; color: var(--jmz-text); min-width: 0; }
.jmz-auto-scr .jmz-scr-head :deep(.n-switch) { margin-left: auto; flex: none; }
.jmz-auto-scr .jmz-scr-cap { font-size: 11px; padding: 1px 6px; border-radius: 5px; border: 1px solid var(--jmz-border); color: var(--jmz-text-3); flex: none; }
.jmz-auto-scr .jmz-scr-cap.is-full { color: #5fd7a6; background: rgba(48, 196, 141, 0.1); border-color: rgba(48, 196, 141, 0.28); }
.jmz-auto-scr .jmz-scr-cap.is-blurb { color: #f0c069; background: rgba(245, 185, 66, 0.1); border-color: rgba(245, 185, 66, 0.26); }
.jmz-auto-scr .jmz-scr-desc { margin-top: 8px; font-size: 12.5px; line-height: 1.7; color: var(--jmz-text-2); }
.jmz-auto-scr .jmz-scr-meta { margin-top: 5px; font-size: 11.5px; color: var(--jmz-text-3); display: flex; gap: 6px; flex-wrap: wrap; }
.jmz-auto-scr .jmz-sep { color: #3a3f4b; }
.jmz-auto-scr .jmz-scr-form { margin-top: 14px; display: flex; flex-direction: column; gap: 12px; }
.jmz-auto-scr .jmz-scr-field { display: flex; flex-direction: column; gap: 5px; }
.jmz-auto-scr .jmz-scr-field-label { font-size: 12.5px; color: var(--jmz-text-2); }
.jmz-auto-scr .jmz-scr-field-hint { font-size: 11.5px; line-height: 1.6; color: var(--jmz-text-3); }
.jmz-auto-scr .jmz-scr-empty {
  margin-top: 14px; padding: 10px 12px; border: 1px dashed #2b303c; border-radius: 8px;
  background: #0f1218; font-size: 12.5px; line-height: 1.7; color: var(--jmz-text-3);
}

/* ── 统一字号：小字≥12px、正文13px、标题15px、大数字18px，避免忽大忽小 ── */
.jmz-auto-title { font-size: 15px; }
.jmz-auto-sub { font-size: 12.5px; }
.jmz-auto-enable,
.jmz-auto-badge { font-size: 12px; }
.jmz-auto-sec-head,
.jmz-auto-label { font-size: 13px; }
.jmz-auto-hint,
.jmz-auto-sec-hint,
.jmz-auto-off-note,
.jmz-auto-link { font-size: 12px; }
.jmz-auto-metric b { font-size: 18px; }
.jmz-auto-metric span { font-size: 12px; }
.jmz-auto-rule-grid > div { font-size: 12.5px; }
.jmz-auto-source-chip { font-size: 12px; }
.jmz-auto-code,
.jmz-auto-current-meta { font-size: 12px; }
.jmz-auto-current-name { font-size: 12.5px; }
.jmz-auto-run-row,
.jmz-auto-run-time,
.jmz-auto-run-code { font-size: 12px; }
.jmz-auto-empty { font-size: 12.5px; }
.jmz-auto-muted { font-size: 12px; }
.jmz-auto-target-title { font-size: 13px; }
.jmz-auto-target-sub,
.jmz-auto-target-count { font-size: 12px; }
.jmz-auto-sort-title { font-size: 13px; }
.jmz-auto-sort-sub { font-size: 12px; }
.jmz-auto-control-k,
.jmz-auto-control-suffix { font-size: 12px; }
.jmz-auto-error { font-size: 12.5px; }
.jmz-auto-scr .jmz-scr-side-head { font-size: 13px; }
.jmz-auto-scr .jmz-scr-item { font-size: 13px; }
.jmz-auto-scr .jmz-scr-item-key { font-size: 12px; }
.jmz-auto-scr .jmz-scr-item-count { font-size: 12px; }
.jmz-auto-scr .jmz-scr-title { font-size: 15px; }
.jmz-auto-scr .jmz-scr-cap { font-size: 12px; }
.jmz-auto-scr .jmz-scr-desc,
.jmz-auto-scr .jmz-scr-empty { font-size: 13px; }
.jmz-auto-scr .jmz-scr-meta,
.jmz-auto-scr .jmz-scr-field-hint { font-size: 12px; }
.jmz-auto-scr .jmz-scr-field-label { font-size: 13px; }
</style>
