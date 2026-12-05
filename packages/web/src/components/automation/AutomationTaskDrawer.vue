<template>
  <teleport to="body">
  <transition name="jmz-auto-fade">
    <div v-if="auto.drawerOpen" class="jmz-auto-mask" @click.self="auto.closeDrawer()">
      <aside class="jmz-auto-panel" role="dialog" aria-label="自动化任务">
        <div class="jmz-auto-panel-head">
          <span class="jmz-auto-panel-title">自动化任务</span>
          <span class="jmz-auto-panel-badge" :class="`is-${auto.status}`">{{ auto.statusText }}</span>
          <span class="jmz-auto-panel-sp" />
          <button type="button" class="jmz-auto-panel-close" title="关闭" @click="auto.closeDrawer()">✕</button>
        </div>

        <div class="jmz-auto-panel-body">
          <div class="jmz-auto-panel-task">
            <div>
              <div class="jmz-auto-panel-task-name">作品简介刮削</div>
              <div class="jmz-auto-panel-task-rule">{{ ruleText }}</div>
            </div>
            <span class="jmz-auto-panel-sp" />
            <n-button quaternary :loading="toggling" @click="toggleTask">
              {{ auto.settings.enabled ? '暂停' : '继续' }}
            </n-button>
            <n-switch :value="auto.settings.enabled" :loading="toggling" @update:value="onToggle" />
          </div>

          <div v-if="current" class="jmz-auto-panel-current">
            <div class="jmz-auto-panel-current-head">
              <div class="jmz-auto-panel-cover">
                <img v-if="current.comic.cover" :src="current.comic.cover" class="xxx-img" alt="" />
              </div>
              <div class="jmz-auto-panel-current-main">
                <div class="jmz-auto-panel-code">JM{{ current.comic.id }}</div>
                <div class="jmz-auto-panel-name">{{ current.comic.name }}</div>
                <div class="jmz-auto-panel-meta">
                  {{ current.comic.addtime ? `站内 ${current.comic.addtime} · ` : '' }}第 {{ fmt(current.ordinal) }} 本
                </div>
              </div>
            </div>
            <div class="jmz-auto-panel-progress">
              <span>来源进度</span>
              <div class="jmz-auto-panel-bar"><i :style="{ width: `${current.percent}%` }" /></div>
              <b>{{ current.done }} / {{ current.total }}</b>
            </div>
            <div class="jmz-auto-panel-sources">
              <div v-for="src in current.sources" :key="src.id" class="jmz-auto-panel-src">
                <span class="jmz-auto-panel-src-name">{{ src.label }}</span>
                <span class="jmz-auto-panel-src-res" :class="sourceClass(src)">
                  <span v-if="src.state === 'running'" class="jmz-auto-panel-spinner" />
                  <span v-else class="jmz-auto-panel-dot" />
                  {{ src.state === 'running' ? '刮削中' : (src.state === 'done' ? (src.code || '完成') : (src.state === 'error' ? '失败' : '等待')) }}
                </span>
                <span class="jmz-auto-panel-src-msg">{{ src.message || '—' }}</span>
                <span class="jmz-auto-panel-src-time">{{ src.duration ? fmtDuration(src.duration) : '—' }}</span>
              </div>
            </div>
          </div>
          <div v-else class="jmz-auto-panel-empty">
            <span class="jmz-auto-panel-empty-ring">✓</span>
            <b>{{ emptyTitle }}</b>
            <span>{{ emptyHint }}</span>
          </div>

          <div class="jmz-auto-panel-sec">
            <div class="jmz-auto-panel-sec-head">接下来 <span>队列按规则实时计算，不是固定名单</span></div>
            <div v-for="(item, idx) in auto.queue.slice(0, 3)" :key="item.id" class="jmz-auto-panel-queue">
              <span class="jmz-auto-panel-qno">{{ String(idx + 1).padStart(2, '0') }}</span>
              <span class="jmz-auto-panel-qcode">JM{{ item.id }}</span>
              <span class="jmz-auto-panel-qname">{{ item.name }}</span>
              <span class="jmz-auto-panel-qtime">{{ queueMeta(item) }}</span>
            </div>
            <div v-if="!auto.queue.length" class="jmz-auto-panel-muted">队列已空。</div>
          </div>

          <div class="jmz-auto-panel-sec">
            <div class="jmz-auto-panel-sec-head">最近完成 <span>只显示最近 4 本</span></div>
            <div v-for="run in auto.recentRuns.slice(0, 4)" :key="run.id" class="jmz-auto-panel-run">
              <span class="jmz-auto-panel-r-time">{{ clock(run.finishedAt) }}</span>
              <span class="jmz-auto-panel-r-code">JM{{ run.comicId }}</span>
              <span class="jmz-auto-panel-r-dots">
                <i v-for="n in run.found" :key="`f${n}`" class="is-ok" />
                <i v-for="n in run.empty" :key="`e${n}`" class="is-bad" />
                <i v-for="n in run.error" :key="`x${n}`" class="is-bad" />
              </span>
              <span class="jmz-auto-panel-r-sum">{{ runSummary(run) }}</span>
            </div>
            <div v-if="!auto.recentRuns.length" class="jmz-auto-panel-muted">还没有运行记录。</div>
          </div>

          <div class="jmz-auto-panel-sec">
            <div class="jmz-auto-panel-sec-head">任务概况 <span>持续运行，不占用前台</span></div>
            <div class="jmz-auto-panel-metrics">
              <div class="jmz-auto-panel-metric"><b>{{ fmt(auto.counts.pending) }}</b><span>待处理</span></div>
              <div class="jmz-auto-panel-metric"><b>{{ fmt(auto.counts.complete) }}</b><span>已完成</span></div>
              <div class="jmz-auto-panel-metric"><b>{{ fmtDuration(auto.snapshot?.avgDuration || 0) }}</b><span>平均耗时</span></div>
            </div>
          </div>

          <div class="jmz-auto-panel-foot">
            <n-button @click="goSettings">任务设置</n-button>
            <n-button @click="openRuns">运行日志</n-button>
            <span class="jmz-auto-panel-sp" />
            <n-button quaternary @click="openRuns">全部历史 →</n-button>
          </div>
        </div>
      </aside>
    </div>
  </transition>
</teleport>
</template>

<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, ref } from 'vue'
import { useAutomationStore } from '@/stores/automation'

const auto = useAutomationStore()
const toggling = ref(false)
const now = ref(Date.now())
const openSettings = inject<(tab?: string) => void>('jmzOpenSettings', () => {})
const current = computed(() => auto.current)
let clockTimer: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  clockTimer = setInterval(() => { now.value = Date.now() }, 1000)
})
onUnmounted(() => {
  if (clockTimer) clearInterval(clockTimer)
  clockTimer = null
})

const waitSeconds = computed(() => {
  const target = Number(auto.snapshot?.nextCheckAt) || 0
  if (!target) return 0
  return Math.max(0, Math.ceil(target - now.value / 1000))
})

const emptyTitle = computed(() => {
  if (auto.status === 'idle') return auto.counts.pending > 0 ? '暂无可取目标' : '队列已空'
  if (auto.status === 'paused' || !auto.settings.enabled) return '任务已暂停'
  if (auto.status === 'cooling') return '失败冷却中'
  return '正在等待下一本'
})

const emptyHint = computed(() => {
  if (auto.status === 'idle') {
    return auto.counts.pending > 0
      ? `仍有 ${fmt(auto.counts.pending)} 本待处理，稍后重新检查`
      : `全部 ${fmt(auto.counts.total)} 本均已刮全`
  }
  if (auto.status === 'paused' || !auto.settings.enabled) return '打开开关后开始运行'
  if (waitSeconds.value > 0) {
    return `${auto.status === 'cooling' ? '冷却中' : '运行中，不会停'} · 下一本约 ${waitSeconds.value} 秒后`
  }
  return '正在取下一本…'
})

const ruleText = computed(() => {
  const s = auto.settings
  const label = { id: '编号', addtime: '本子更新时间', create_time: '本地入库时间', random: '随机' }[s.sortBy] || '本地入库时间'
  const dir = s.sortBy === 'random' ? '' : ` · ${s.direction === 'desc' ? '最新优先' : '最早优先'}`
  return `按${label}${dir} · 每轮 ${s.batchSize} 本`
})

function fmt(n: any) {
  const v = Number(n)
  return Number.isFinite(v) ? v.toLocaleString('zh-CN') : '0'
}
function fmtDuration(sec: any) {
  const n = Math.max(0, Number(sec) || 0)
  if (!n) return '—'
  if (n < 60) return `${Math.round(n)}s`
  const m = Math.floor(n / 60)
  const s = Math.round(n % 60)
  return s ? `${m}m${s}s` : `${m}m`
}
function clock(v: any) {
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return '—'
  const d = new Date(n * 1000)
  const pad = (x: number) => String(x).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}
function queueMeta(item: any) {
  const n = Number(item.create_time)
  if (!n) return '入库 —'
  const d = new Date(n * 1000)
  const pad = (x: number) => String(x).padStart(2, '0')
  return `入库 ${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function sourceClass(src: any) {
  const base = `is-${src.state}`
  return src.code === '404' || src.checked_status === 'empty' ? `${base} is-empty` : base
}
function runSummary(run: any) {
  const parts: string[] = []
  if (run.found) parts.push(`${run.found}×200`)
  if (run.empty) parts.push(`${run.empty}×404`)
  if (run.error) parts.push(`${run.error}×失败`)
  return parts.join(' · ') || '—'
}
async function onToggle(v: boolean) {
  toggling.value = true
  try { await auto.toggle(v) } catch { /* 失败保留原状态，错误由下一次 load 修正 */ } finally { toggling.value = false }
}
async function toggleTask() {
  await onToggle(!auto.settings.enabled)
}
function goSettings() {
  auto.closeDrawer()
  openSettings('automation')
}
function openRuns() {
  auto.runsOpen = true
  auto.loadRuns()
}
</script>

<style scoped>
.jmz-auto-mask {
  position: fixed;
  inset: 50px 0 0;
  z-index: 80;
  background: rgba(3, 4, 6, 0.42);
}
.jmz-auto-panel {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  width: 468px;
  max-width: 94vw;
  border-left: 1px solid #252a34;
  background: #0d0f14;
  box-shadow: -24px 0 60px rgba(0, 0, 0, 0.55);
}
.jmz-auto-panel-head {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 52px;
  flex: none;
  padding: 0 14px;
  border-bottom: 1px solid #1d2028;
}
.jmz-auto-panel-title { font-size: 14px; font-weight: 650; }
.jmz-auto-panel-badge {
  padding: 2px 6px;
  border: 1px solid rgba(48, 196, 141, 0.3);
  border-radius: 4px;
  background: rgba(48, 196, 141, 0.08);
  color: #5fd7a6;
  font-size: 10.5px;
}
.jmz-auto-panel-badge.is-paused,
.jmz-auto-panel-badge.is-blocked { color: #8d93a2; border-color: #2a303c; background: #14171e; }
.jmz-auto-panel-badge.is-cooling { color: #f5c96b; border-color: rgba(245, 185, 66, 0.3); background: rgba(245, 185, 66, 0.08); }
.jmz-auto-panel-sp { flex: 1; }
.jmz-auto-panel-close {
  width: 26px;
  height: 26px;
  border: 1px solid #23262e;
  border-radius: 6px;
  background: none;
  color: #8a90a0;
  font-size: 12px;
  cursor: pointer;
}
.jmz-auto-panel-body {
  flex: 1;
  min-height: 0;
  padding: 12px 16px 14px;
  overflow-y: auto;
}
.jmz-auto-panel-task {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 10px;
  border-bottom: 1px solid #1b1f28;
}
.jmz-auto-panel-task-name { font-size: 13px; font-weight: 650; color: #dfe4ee; }
.jmz-auto-panel-task-rule { margin-top: 3px; font-size: 10.5px; color: #5f6675; }
.jmz-auto-panel-current {
  margin-top: 12px;
  padding: 10px;
  border: 1px solid #252b36;
  border-radius: 9px;
  background: #10131a;
}
.jmz-auto-panel-current-head { display: flex; align-items: flex-start; gap: 10px; }
.jmz-auto-panel-cover {
  width: 54px;
  height: 76px;
  flex: none;
  overflow: hidden;
  border: 1px solid #313747;
  border-radius: 5px;
  background: linear-gradient(150deg, #42516f, #78526c 48%, #1c2432);
}
.jmz-auto-panel-cover img { width: 100%; height: 100%; object-fit: cover; }
.jmz-auto-panel-current-main { min-width: 0; flex: 1; }
.jmz-auto-panel-code { font-family: Consolas, monospace; font-size: 11px; color: #a9b8e6; }
.jmz-auto-panel-name {
  display: -webkit-box;
  margin-top: 4px;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  font-size: 12px;
  line-height: 1.45;
  color: #d5dbe8;
}
.jmz-auto-panel-meta { margin-top: 4px; font-size: 10px; color: #5f6675; }
.jmz-auto-panel-progress {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 9px;
  font-size: 10.5px;
  color: #6a707d;
}
.jmz-auto-panel-bar { flex: 1; height: 4px; overflow: hidden; border-radius: 2px; background: #1d222c; }
.jmz-auto-panel-bar i { display: block; height: 4px; background: linear-gradient(90deg, #3f6df0, #7d9bff); }
.jmz-auto-panel-progress b { color: #a9b8e6; font-weight: 500; }
.jmz-auto-panel-sources { margin-top: 8px; border-top: 1px solid #1b1f28; }
.jmz-auto-panel-src {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 28px;
  border-bottom: 1px solid #171b23;
  font-size: 10.5px;
  color: #8d93a2;
}
.jmz-auto-panel-src:last-child { border-bottom: 0; }
.jmz-auto-panel-src-name { width: 66px; flex: none; color: #b6bcc9; }
.jmz-auto-panel-src-res { display: inline-flex; align-items: center; gap: 4px; min-width: 64px; }
.jmz-auto-panel-dot { width: 5px; height: 5px; border-radius: 50%; background: #5f6675; }
.jmz-auto-panel-src-res.is-done .jmz-auto-panel-dot { background: #30c48d; }
.jmz-auto-panel-src-res.is-empty { color: #ff8d8d; }
.jmz-auto-panel-src-res.is-empty .jmz-auto-panel-dot { background: #f06060; }
.jmz-auto-panel-src-res.is-error .jmz-auto-panel-dot { background: #f06060; }
.jmz-auto-panel-src-res.is-running { color: #a9b8e6; }
.jmz-auto-panel-spinner {
  width: 10px;
  height: 10px;
  border: 1.5px solid rgba(125, 155, 255, 0.28);
  border-top-color: #7d9bff;
  border-radius: 50%;
  animation: jmz-auto-panel-spin 0.8s linear infinite;
}
@keyframes jmz-auto-panel-spin { to { transform: rotate(360deg); } }
.jmz-auto-panel-src-msg { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #5f6675; }
.jmz-auto-panel-src-time { min-width: 42px; text-align: right; color: #5f6675; }
.jmz-auto-panel-empty {
  margin-top: 12px;
  padding: 16px 12px;
  border: 1px solid #222834;
  border-radius: 8px;
  background: #0c0f15;
  text-align: center;
}
.jmz-auto-panel-empty-ring {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  margin: 0 auto 9px;
  border: 1px solid rgba(48, 196, 141, 0.35);
  border-radius: 50%;
  background: rgba(48, 196, 141, 0.09);
  color: #5fd7a6;
  font-size: 17px;
}
.jmz-auto-panel-empty b { display: block; color: #dfe4ee; font-size: 13.5px; font-weight: 650; }
.jmz-auto-panel-empty span:last-child { display: block; margin-top: 4px; color: #6f7686; font-size: 10.5px; }
.jmz-auto-panel-sec { margin-top: 12px; }
.jmz-auto-panel-sec-head { display: flex; align-items: center; gap: 8px; margin-bottom: 5px; font-size: 11.5px; color: #8d93a2; }
.jmz-auto-panel-sec-head span { margin-left: auto; font-size: 10px; color: #565c69; }
.jmz-auto-panel-queue {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  border-bottom: 1px solid #171b23;
  font-size: 10.5px;
  color: #8d93a2;
}
.jmz-auto-panel-queue:last-child { border-bottom: 0; }
.jmz-auto-panel-qno { width: 16px; color: #565c69; font-family: Consolas, monospace; }
.jmz-auto-panel-qcode { width: 70px; color: #9fb2d6; font-family: Consolas, monospace; }
.jmz-auto-panel-qname { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #aeb5c4; }
.jmz-auto-panel-qtime { color: #5f6675; font-size: 9.5px; }
.jmz-auto-panel-run {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 0;
  border-bottom: 1px solid #171b23;
  font-size: 10.5px;
}
.jmz-auto-panel-run:last-child { border-bottom: 0; }
.jmz-auto-panel-r-time { width: 34px; color: #5f6675; font-family: Consolas, monospace; font-size: 9.5px; }
.jmz-auto-panel-r-code { width: 70px; color: #9fb2d6; font-family: Consolas, monospace; }
.jmz-auto-panel-r-dots { display: flex; align-items: center; gap: 3px; }
.jmz-auto-panel-r-dots i { width: 5px; height: 5px; border-radius: 50%; }
.jmz-auto-panel-r-dots i.is-ok { background: #30c48d; }
.jmz-auto-panel-r-dots i.is-bad { background: #f06060; }
.jmz-auto-panel-r-sum { margin-left: auto; color: #5f6675; font-size: 9.5px; white-space: nowrap; }
.jmz-auto-panel-metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.jmz-auto-panel-metric { padding: 7px 9px; border: 1px solid #232730; border-radius: 7px; background: #12151c; }
.jmz-auto-panel-metric b { display: block; color: #cfd6e4; font-size: 14px; line-height: 1.2; }
.jmz-auto-panel-metric span { display: block; margin-top: 2px; color: #6a707d; font-size: 9.5px; }
.jmz-auto-panel-foot { display: flex; align-items: center; gap: 8px; margin-top: 12px; padding-top: 10px; border-top: 1px solid #1b1f28; }
.jmz-auto-panel-muted { padding: 6px 0; color: #6f7686; font-size: 11px; }
.jmz-auto-fade-enter-active,
.jmz-auto-fade-leave-active { transition: opacity 0.18s ease; }
.jmz-auto-fade-enter-from,
.jmz-auto-fade-leave-to { opacity: 0; }
</style>
