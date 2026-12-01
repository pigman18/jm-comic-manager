<template>
  <div class="jmz-region-error" role="alert">
    <span class="jmz-region-error__msg">{{ friendlyMessage }}</span>
    <button type="button" class="jmz-region-error__retry" :disabled="loading" @click="$emit('retry')">
      <n-spin v-if="loading" size="small" class="jmz-region-error__spin" />
      <n-icon v-else :component="RefreshOutline" size="14" />
      <span>{{ loading ? '重试中' : '重试' }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { NIcon, NSpin } from 'naive-ui'
import { RefreshOutline } from '@vicons/ionicons5'
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  message?: string
  loading?: boolean
}>(), {
  message: '加载失败',
  loading: false,
})

const friendlyMessage = computed(() => {
  const raw = String(props.message || '').trim()
  if (!raw || /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(raw)) return '网络请求失败，请稍后重试'
  return raw
})
defineEmits<{ retry: [] }>()
</script>

<style scoped>
.jmz-region-error {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 96px;
  padding: 20px 16px;
  color: var(--jmz-text-3);
  font-size: 12px;
}
.jmz-region-error__msg {
  max-width: 360px;
  line-height: 1.6;
  color: var(--jmz-text-2);
}
.jmz-region-error__retry {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 11px;
  border: 1px solid var(--jmz-border);
  border-radius: 6px;
  background: transparent;
  color: var(--jmz-text-2);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}
.jmz-region-error__retry:hover:not(:disabled) {
  border-color: var(--jmz-border-hi);
  background: rgba(255, 255, 255, 0.04);
  color: var(--jmz-text);
}
.jmz-region-error__retry:disabled { opacity: 0.55; cursor: not-allowed; }
.jmz-region-error__spin { transform: scale(0.55); transform-origin: center; }
</style>
