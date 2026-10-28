<template>
  <footer class="tm-statusbar">
    <n-tag v-for="(t, i) in items" :key="i" :type="t.type" size="small">{{ t.text }}</n-tag>
  </footer>
</template>

<script setup lang="ts">
import { computed, inject, type Ref } from 'vue'
import type { StatusDef, TaskItem } from '@/types'
import { formatSize } from '@/utils/format'

const props = defineProps<{ tasks: TaskItem[] }>()

const statuses = inject<Ref<StatusDef[]>>('statuses', { value: [] } as unknown as Ref<StatusDef[]>)

const items = computed(() => {
  const total = props.tasks.length
  const downSpeed = props.tasks.reduce((s, t) => s + (t.status === 'downloading' ? Number(t.speed) || 0 : 0), 0)
  const counts: Record<string, number> = {}
  for (const t of props.tasks) counts[t.status] = (counts[t.status] || 0) + 1

  const out: { text: string; type: 'default' | 'info' | 'success' | 'warning' | 'error' }[] = [
    { text: `共 ${total} 个任务`, type: 'info' },
    { text: `下载速度 ${formatSize(downSpeed)}/s`, type: 'success' },
  ]
  for (const s of statuses.value) {
    const c = counts[s.status] || 0
    if (c > 0) out.push({ text: `${s.label} ${c}`, type: 'info' })
  }
  return out
})
</script>

<style scoped>
.tm-statusbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 4px 10px;
  height: 100%;
  overflow: hidden;
}
</style>
