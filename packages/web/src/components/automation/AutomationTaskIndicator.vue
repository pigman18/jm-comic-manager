<template>
  <n-popover v-model:show="popoverShow" trigger="hover" placement="bottom-end" :width="372" :show-arrow="false" class="jmz-auto-pop-wrap">
    <template #trigger>
      <button
        type="button"
        class="jmz-auto-pill"
        :class="[`is-${auto.status}`, { 'is-idle': auto.status === 'idle' || auto.status === 'paused' || auto.status === 'blocked' }]"
        :title="auto.statusText"
        @click="openDrawer"
      >
        <span class="jmz-auto-pulse" />
        <span>{{ auto.pillText }}</span>
      </button>
    </template>

    <div class="jmz-auto-pop">
      <div class="jmz-auto-pop-head">
        <div>
          <div class="jmz-auto-pop-eyebrow">AUTOMATION</div>
          <div class="jmz-auto-pop-title">作品简介刮削</div>
        </div>
        <span class="jmz-auto-pop-sp" />
        <span class="jmz-auto-pop-status" :class="`is-${auto.status}`">{{ auto.statusText }}</span>
      </div>

      <div class="jmz-auto-pop-task">
        <span>当前队列</span>
        <b>{{ auto.counts.pending.toLocaleString('zh-CN') }}</b>
        <span class="jmz-auto-pop-queue">待处理 · 已完成 {{ auto.counts.complete.toLocaleString('zh-CN') }}</span>
      </div>

      <div v-if="current" class="jmz-auto-pop-current">
        <span class="jmz-auto-pop-code">JM{{ current.comic.id }}</span>
        <span class="jmz-auto-pop-name">{{ current.comic.name }}</span>
        <span class="jmz-auto-pop-meta">{{ current.done }}/{{ current.total }} 来源</span>
      </div>
      <div v-else class="jmz-auto-pop-empty">
        <span class="jmz-auto-pop-ring">✓</span>
        <span>
          <b>{{ auto.status === 'idle' ? '队列已空' : '当前没有处理中的作品' }}</b>
          <i>{{ auto.status === 'idle' ? '所有作品都已刮全，稍后自动检查新作品' : '开启后会自动开始下一本' }}</i>
        </span>
      </div>

      <div v-if="current?.sources?.length" class="jmz-auto-pop-sources">
        <div v-for="src in current.sources" :key="src.id" class="jmz-auto-pop-src">
          <span class="jmz-auto-pop-src-name">{{ src.label }}</span>
          <span class="jmz-auto-pop-src-res" :class="sourceClass(src)">
            <span v-if="src.state === 'running'" class="jmz-auto-pop-spinner" />
            <span v-else class="jmz-auto-pop-dot" />
            {{ src.state === 'running' ? '刮削中' : (src.state === 'done' ? (src.code || '完成') : (src.state === 'error' ? '失败' : '等待')) }}
          </span>
          <span class="jmz-auto-pop-src-msg">{{ src.message || '—' }}</span>
        </div>
      </div>

      <div class="jmz-auto-pop-stats">
        <span>已完成 <b>{{ auto.counts.complete.toLocaleString('zh-CN') }}</b></span>
        <span>冷却 <b>{{ auto.counts.cooling }}</b></span>
        <span class="jmz-auto-pop-sp" />
        <span>WS 实时</span>
      </div>
      <div class="jmz-auto-pop-foot">
        <span class="jmz-auto-pop-sp" />
        <n-button type="primary" @click="openDrawer">打开任务面板</n-button>
      </div>
    </div>
  </n-popover>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAutomationStore } from '@/stores/automation'

const auto = useAutomationStore()
const popoverShow = ref(false)
const current = computed(() => auto.current)

function sourceClass(src: any) {
  const base = `is-${src.state}`
  return src.code === '404' || src.checked_status === 'empty' ? `${base} is-empty` : base
}

function openDrawer() {
  popoverShow.value = false
  auto.openDrawer()
}
</script>

<style scoped>
.jmz-auto-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid #33426d;
  border-radius: 7px;
  background: rgba(79, 124, 255, 0.1);
  color: #c9d7ff;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.jmz-auto-pill.is-idle {
  border-color: #2a2f3a;
  background: #14171e;
  color: #9aa0ae;
}
.jmz-auto-pill.is-cooling {
  border-color: rgba(245, 185, 66, 0.35);
  background: rgba(245, 185, 66, 0.08);
  color: #f5c96b;
}
.jmz-auto-pill.is-blocked {
  border-color: rgba(240, 96, 96, 0.3);
  background: rgba(240, 96, 96, 0.07);
  color: #ff9a9a;
}
.jmz-auto-pulse {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #7d9bff;
  box-shadow: 0 0 0 3px rgba(79, 124, 255, 0.12);
  animation: jmz-auto-pulse 1.2s ease-in-out infinite;
}
.jmz-auto-pill.is-idle .jmz-auto-pulse,
.jmz-auto-pill.is-paused .jmz-auto-pulse {
  background: #5f6675;
  box-shadow: none;
  animation: none;
}
.jmz-auto-pill.is-cooling .jmz-auto-pulse { background: #f5b942; box-shadow: none; animation: none; }
.jmz-auto-pill.is-blocked .jmz-auto-pulse { background: #f06060; box-shadow: none; animation: none; }
@keyframes jmz-auto-pulse {
  0%, 100% { opacity: 0.45; transform: scale(0.9); }
  50% { opacity: 1; transform: scale(1.1); }
}

.jmz-auto-pop { color: #e9ebf0; }
.jmz-auto-pop-head { display: flex; align-items: flex-start; gap: 8px; padding: 2px 2px 8px; }
.jmz-auto-pop-eyebrow { font-size: 9px; letter-spacing: 1.1px; color: #5f6675; }
.jmz-auto-pop-title { margin-top: 2px; font-size: 13px; font-weight: 650; }
.jmz-auto-pop-sp { flex: 1; }
.jmz-auto-pop-status {
  font-size: 10.5px;
  color: #5fd7a6;
  border: 1px solid rgba(48, 196, 141, 0.3);
  border-radius: 4px;
  padding: 2px 6px;
  white-space: nowrap;
}
.jmz-auto-pop-status.is-paused,
.jmz-auto-pop-status.is-blocked { color: #8d93a2; border-color: #2a303c; }
.jmz-auto-pop-status.is-cooling { color: #f5c96b; border-color: rgba(245, 185, 66, 0.3); }
.jmz-auto-pop-task { display: flex; align-items: baseline; gap: 7px; padding: 0 2px 8px; font-size: 11.5px; color: #8d93a2; }
.jmz-auto-pop-task b { color: #cfd6e4; font-weight: 600; }
.jmz-auto-pop-queue { margin-left: auto; font-size: 10.5px; color: #5f6675; }
.jmz-auto-pop-current { padding: 8px 9px; border: 1px solid #222834; border-radius: 7px; background: #0c0f15; }
.jmz-auto-pop-code { font-family: Consolas, monospace; font-size: 10.5px; color: #9fb2d6; }
.jmz-auto-pop-name { margin-left: 8px; font-size: 11.5px; color: #d5dbe8; }
.jmz-auto-pop-meta { float: right; font-size: 10px; color: #5f6675; }
.jmz-auto-pop-empty { display: flex; align-items: center; gap: 9px; padding: 11px 10px; border: 1px solid #222834; border-radius: 7px; background: #0c0f15; }
.jmz-auto-pop-ring {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: 1px solid rgba(48, 196, 141, 0.35);
  border-radius: 50%;
  background: rgba(48, 196, 141, 0.09);
  color: #5fd7a6;
  font-size: 14px;
  flex: none;
}
.jmz-auto-pop-empty b { display: block; font-size: 11.5px; color: #dfe4ee; font-weight: 600; }
.jmz-auto-pop-empty i { display: block; margin-top: 3px; font-size: 10px; color: #6f7686; font-style: normal; line-height: 1.45; }
.jmz-auto-pop-sources { margin-top: 7px; border-top: 1px solid #1b1f28; }
.jmz-auto-pop-src { display: flex; align-items: center; gap: 7px; height: 27px; border-bottom: 1px solid #171b23; font-size: 10.5px; }
.jmz-auto-pop-src:last-child { border-bottom: 0; }
.jmz-auto-pop-src-name { width: 66px; flex: none; color: #b6bcc9; }
.jmz-auto-pop-src-res { display: inline-flex; align-items: center; gap: 4px; min-width: 62px; }
.jmz-auto-pop-dot { width: 5px; height: 5px; border-radius: 50%; background: #30c48d; }
.jmz-auto-pop-src-res.is-error .jmz-auto-pop-dot { background: #f06060; }
.jmz-auto-pop-src-res.is-done .jmz-auto-pop-dot { background: #30c48d; }
.jmz-auto-pop-src-res.is-wait .jmz-auto-pop-dot { background: #5f6675; }
/* 404 / 空结果在 state=done 时也带 is-empty，必须放在 is-done 之后，否则绿点会盖掉红点 */
.jmz-auto-pop-src-res.is-empty { color: #ff8d8d; }
.jmz-auto-pop-src-res.is-empty .jmz-auto-pop-dot { background: #f06060; }
.jmz-auto-pop-src-res.is-running { color: #a9b8e6; }
.jmz-auto-pop-spinner {
  width: 10px;
  height: 10px;
  border: 1.5px solid rgba(125, 155, 255, 0.28);
  border-top-color: #7d9bff;
  border-radius: 50%;
  animation: jmz-auto-spin 0.8s linear infinite;
}
@keyframes jmz-auto-spin { to { transform: rotate(360deg); } }
.jmz-auto-pop-src-msg { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #5f6675; }
.jmz-auto-pop-stats { display: flex; align-items: center; gap: 10px; margin-top: 8px; font-size: 10px; color: #5f6675; }
.jmz-auto-pop-stats b { color: #aeb5c4; font-weight: 600; }
.jmz-auto-pop-foot { display: flex; align-items: center; margin-top: 9px; padding-top: 8px; border-top: 1px solid #1b1f28; }
</style>
