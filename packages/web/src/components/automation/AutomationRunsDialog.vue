<template>
  <n-modal
    :show="auto.runsOpen"
    :mask-closable="true"
    style="width: 760px; max-width: 92vw"
    @update:show="(v: boolean) => (auto.runsOpen = v)"
  >
    <div class="jmz-auto-runs-dialog">
      <div class="jmz-auto-runs-head">
        <span class="jmz-auto-runs-title">自动化运行记录</span>
        <span class="jmz-auto-runs-sub">最近 50 条 · 按完成时间倒序</span>
        <span class="jmz-auto-runs-sp" />
        <button type="button" class="jmz-auto-runs-close" title="关闭" @click="auto.runsOpen = false">✕</button>
      </div>
      <div class="jmz-auto-runs-body">
        <div class="jmz-auto-runs-cols">
          <span class="c-time">时间</span>
          <span class="c-code">编号</span>
          <span class="c-name">标题</span>
          <span class="c-result">结果</span>
          <span class="c-dur">耗时</span>
        </div>
        <div v-if="auto.runsLoading" class="jmz-auto-runs-loading">
          <n-spin size="small" />
        </div>
        <template v-else>
          <div v-for="run in auto.runs" :key="run.id" class="jmz-auto-runs-row">
            <span class="c-time">{{ fmtDateTime(run.finished_at) }}</span>
            <span class="c-code">JM{{ run.comic_id }}</span>
            <span class="c-name">{{ run.name || '—' }}</span>
            <span class="c-result">
              <template v-for="(part, i) in resultParts(run)" :key="i">
                <span v-if="i" class="c-sep"> · </span><span :class="`is-${part.tone}`">{{ part.text }}</span>
              </template>
            </span>
            <span class="c-dur">{{ fmtDuration(Number(run.finished_at) - Number(run.started_at)) }}</span>
          </div>
          <div v-if="!auto.runs.length" class="jmz-auto-runs-empty">还没有自动化运行记录。</div>
        </template>
      </div>
    </div>
  </n-modal>
</template>

<script setup lang="ts">
import { useAutomationStore } from '@/stores/automation'

const auto = useAutomationStore()

function fmtDateTime(v: any) {
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return '—'
  const d = new Date(n * 1000)
  const pad = (x: number) => String(x).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
function fmtDuration(sec: any) {
  const n = Math.max(0, Number(sec) || 0)
  if (!n) return '—'
  if (n < 60) return `${Math.round(n)}s`
  const m = Math.floor(n / 60)
  const s = Math.round(n % 60)
  return s ? `${m}m${s}s` : `${m}m`
}
function resultParts(run: any) {
  const parts: Array<{ text: string; tone: 'ok' | 'bad' }> = []
  if (Number(run.found_count)) parts.push({ text: `${run.found_count}×200`, tone: 'ok' })
  if (Number(run.empty_count)) parts.push({ text: `${run.empty_count}×404`, tone: 'bad' })
  if (Number(run.error_count)) parts.push({ text: `${run.error_count}×失败`, tone: 'bad' })
  if (!parts.length) parts.push({ text: run.outcome || '—', tone: run.outcome === 'complete' ? 'ok' : 'bad' })
  return parts
}
</script>

<style scoped>
.jmz-auto-runs-dialog {
  display: flex;
  flex-direction: column;
  max-height: min(680px, 86vh);
  overflow: hidden;
  border: 1px solid #2a2e38;
  border-radius: 12px;
  background: #0e1015;
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.66);
}
.jmz-auto-runs-head {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 52px;
  flex: none;
  padding: 0 16px;
  border-bottom: 1px solid #1d2028;
}
.jmz-auto-runs-title { font-size: 14px; font-weight: 650; }
.jmz-auto-runs-sub { font-size: 11px; color: #5f6675; }
.jmz-auto-runs-sp { flex: 1; }
.jmz-auto-runs-close {
  width: 26px;
  height: 26px;
  border: 1px solid #23262e;
  border-radius: 6px;
  background: none;
  color: #8a90a0;
  font-size: 12px;
  cursor: pointer;
}
.jmz-auto-runs-body { min-height: 180px; padding: 10px 16px 14px; overflow-y: auto; }
.jmz-auto-runs-cols,
.jmz-auto-runs-row {
  display: grid;
  grid-template-columns: 104px 78px minmax(0, 1fr) 150px 58px;
  align-items: center;
  gap: 8px;
}
.jmz-auto-runs-cols {
  padding-bottom: 6px;
  border-bottom: 1px solid #1b1f28;
  font-size: 10.5px;
  color: #565c69;
}
.jmz-auto-runs-row {
  padding: 7px 0;
  border-bottom: 1px solid #161922;
  font-size: 11px;
  color: #8d93a2;
}
.jmz-auto-runs-row:last-child { border-bottom: 0; }
.c-time { color: #5f6675; font-family: Consolas, monospace; font-size: 10.5px; }
.c-code { color: #a9b8e6; font-family: Consolas, monospace; font-size: 10.5px; }
.c-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #aeb5c4; }
.c-result { color: #8d93a2; white-space: nowrap; }
.c-result .is-ok { color: #5fd7a6; }
.c-result .is-bad { color: #ff8d8d; }
.c-sep { color: #5f6675; }
.c-dur { text-align: right; color: #5f6675; font-size: 10px; }
.jmz-auto-runs-loading { display: flex; align-items: center; justify-content: center; min-height: 160px; }
.jmz-auto-runs-empty { padding: 24px 0; text-align: center; font-size: 12px; color: #6f7686; }
</style>
