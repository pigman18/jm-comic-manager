<template>
  <n-modal v-model:show="model" title="批量下载" preset="card" style="width:90vw;max-width:700px;max-height:85vh" :bordered="false" closable>
    <div v-if="state === 'select'" class="jm-bd-list">
      <div class="jm-bd-head">
        <n-checkbox v-model:checked="allChecked" :indeterminate="someChecked" :disabled="pendingComics.length === 0" />全选
        <span class="jm-bd-count">已选 {{ checkedIds.length }} / {{ pendingComics.length }} 待下载</span>
      </div>
      <div class="jm-bd-body">
        <div v-for="c in uniqueComics" :key="c.id" class="jm-bd-row" :class="{ 'jm-bd-row--done': c.canRead }">
          <n-checkbox v-model:checked="selected[c.id]" :disabled="!!c.canRead" />
          <span class="jm-bd-num">JM{{ c.id }}</span>
          <span class="jm-bd-title xxx-text">{{ c.name || '未知标题' }}</span>
          <span v-if="c.canRead" class="jm-bd-tag jm-bd-tag--read">可读</span>
          <span v-else-if="c.inStore" class="jm-bd-tag jm-bd-tag--store">已收录</span>
        </div>
      </div>
    </div>
    <div v-else class="jm-bd-progress">
      <div class="jm-bd-progress-text">{{ progressDone }} / {{ progressTotal }} 已提交<span v-if="progressFail" class="jm-bd-fail"> · 失败 {{ progressFail }}</span></div>
      <n-progress type="line" :percentage="progressPct" :indicator-placement="'inside'" :status="progressFail ? 'error' : 'default'" />
      <div v-if="failures.length" class="jm-bd-fail-list">
        <div v-for="f in failures" :key="f.id" class="jm-bd-fail-row"><b>JM{{ f.id }}</b><span>{{ f.message }}</span></div>
      </div>
    </div>
    <template #footer>
      <n-space justify="end">
        <template v-if="state === 'select'">
          <n-button @click="model = false">取消</n-button>
          <n-button type="primary" :disabled="checkedIds.length === 0" @click="startDownload">开始下载</n-button>
        </template>
        <template v-else-if="state === 'done'">
          <n-button v-if="failures.length" :disabled="progressTotal === 0" @click="retryFailures">重试失败项</n-button>
          <n-button type="primary" @click="model = false">完成</n-button>
        </template>
      </n-space>
    </template>
  </n-modal>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { postJson } from '@/api'
import type { Comic } from '@/types'

const model = defineModel<boolean>('show', { required: true })

const props = defineProps<{
  comics: Comic[]
}>()

const state = ref<'select' | 'submitting' | 'done'>('select')
const selected = ref<Record<number, boolean>>({})
const progressDone = ref(0)
const progressTotal = ref(0)
const progressFail = ref(0)
const failures = ref<{ id: number; message: string }[]>([])

/** 待下载 = 还没有可读 zip 的；已可读的行复选框禁用，不参与勾选/统计 */
const uniqueComics = computed(() => {
  const seen = new Set<number>()
  const out: Comic[] = []
  for (const c of props.comics) {
    const id = Number(c?.id)
    if (!Number.isFinite(id) || seen.has(id)) continue
    seen.add(id)
    out.push(c)
  }
  return out
})
const pendingComics = computed(() => uniqueComics.value.filter((c) => !c.canRead))

watch(() => props.comics, () => {
  const s: Record<number, boolean> = {}
  for (const c of uniqueComics.value) s[c.id] = !c.canRead
  selected.value = s
}, { immediate: true })

watch(model, (v) => {
  if (v) state.value = 'select'
})

const checkedIds = computed(() => {
  return pendingComics.value
    .filter((c) => selected.value[c.id])
    .map((c) => c.id)
})

const allChecked = computed({
  get: () => pendingComics.value.length > 0 && checkedIds.value.length === pendingComics.value.length,
  set: (v) => {
    const s: Record<number, boolean> = {}
    for (const c of uniqueComics.value) s[c.id] = c.canRead ? false : v
    selected.value = s
  },
})
const someChecked = computed(() => checkedIds.value.length > 0 && checkedIds.value.length < pendingComics.value.length)
const progressPct = computed(() => progressTotal.value > 0 ? Math.round((progressDone.value + progressFail.value) / progressTotal.value * 100) : 0)

async function startDownload(ids?: number[]) {
  const targetIds = ids?.length ? ids : checkedIds.value
  if (!targetIds.length) return
  state.value = 'submitting'
  progressDone.value = 0
  progressTotal.value = targetIds.length
  progressFail.value = 0
  failures.value = []
  const failed: { id: number; message: string }[] = []
  for (const id of targetIds) {
    try {
      const j = await postJson(`/comics/${id}/batch-add`, { withMeta: true })
      if (!j?.ok) throw new Error(j?.message || j?.msg || '添加失败')
      progressDone.value++
    } catch (e: any) {
      failed.push({ id, message: String(e?.message || e || '添加失败') })
      progressFail.value = failed.length
    }
  }
  failures.value = failed
  state.value = 'done'
}

function retryFailures() {
  const ids = failures.value.map((f) => f.id)
  if (ids.length) startDownload(ids)
}
</script>

<style scoped>
.jm-bd-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 0 12px;
  border-bottom: 1px solid var(--jmz-border);
}
.jm-bd-count {
  font-size: 12px;
  color: var(--jmz-text-3);
  margin-left: auto;
}
.jm-bd-body {
  max-height: 60vh;
  overflow-y: auto;
  margin: 0 -16px;
  padding: 0 16px;
}
.jm-bd-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  font-size: 13px;
  border-bottom: 1px solid var(--jmz-border);
}
.jm-bd-row:last-child {
  border-bottom: none;
}
.jm-bd-row--done {
  opacity: 0.5;
}
.jm-bd-num {
  font-weight: 700;
  color: var(--jmz-text-2);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.jm-bd-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #c4c4d6;
}
.jm-bd-tag {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  flex-shrink: 0;
}
.jm-bd-tag--read {
  background: rgba(16, 185, 129, 0.2);
  color: #10b981;
}
.jm-bd-tag--store {
  background: rgba(37, 99, 235, 0.2);
  color: #7d9bff;
}
.jm-bd-progress {
  padding: 24px 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.jm-bd-progress-text {
  font-size: 14px;
  color: #c4c4d6;
  text-align: center;
}
.jm-bd-fail { color: #f87171; font-weight: 650; }
.jm-bd-fail-list {
  max-height: 180px;
  overflow-y: auto;
  border: 1px solid rgba(248, 113, 113, 0.24);
  border-radius: 6px;
  background: rgba(248, 113, 113, 0.06);
  padding: 6px 10px;
}
.jm-bd-fail-row {
  display: flex;
  gap: 10px;
  padding: 3px 0;
  font-size: 11px;
  color: #e7a6a6;
}
.jm-bd-fail-row b { flex: none; color: #ffb4b4; }
</style>
