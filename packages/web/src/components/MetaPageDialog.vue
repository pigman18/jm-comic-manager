<template>
  <n-modal :show="show" @update:show="emit('update:show', $event)">
    <n-card class="jmt-meta-dialog" content-style="flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;padding:0" :bordered="false" role="dialog" closable @close="close">
      <template #header>
        <div class="jmt-dlg-head">
          <span class="jmt-dlg-head-badge">评</span>
          <span class="jmt-dlg-head-num">JM{{ num }}</span>
          <span class="jmt-dlg-head-title xxx-text">{{ dlgTitle }}</span>
        </div>
      </template>
      <OnlineMetaPage v-if="fetchRemote" :num="String(num)" :dialog="true" @close="close" @title-changed="onTitleChanged" />
      <MetaPage v-else :num="String(num)" :dialog="true" :fetch-remote="false" @close="close" @title-changed="onTitleChanged" />
    </n-card>
  </n-modal>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import MetaPage from '@/pages/MetaPage.vue'
import OnlineMetaPage from '@/pages/OnlineMetaPage.vue'

const props = withDefaults(defineProps<{
  show: boolean
  num: number
  fetchRemote?: boolean
}>(), {
  fetchRemote: true
})
const emit = defineEmits<{
  'update:show': [v: boolean]
}>()

const dlgTitle = ref('漫画元数据')

function onTitleChanged(title: string) { dlgTitle.value = title }
function close() { emit('update:show', false) }
</script>

<style scoped>
.jmt-meta-dialog {
  width: min(960px, calc(100vw - 32px));
  height: min(720px, calc(100vh - 32px));
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  overflow: hidden;
  background: #0e1015;
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.55), inset 0 0 0 1px #2a2e38;
}
.jmt-meta-dialog :deep(.n-card-header) {
  height: 52px;
  padding: 0 48px 0 18px;
  display: flex;
  align-items: center;
  border-bottom: 0;
}
.jmt-meta-dialog :deep(.n-card-header__main) {
  min-width: 0;
  flex: 1;
}
.jmt-meta-dialog :deep(.n-card__content) {
  padding: 0;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.jmt-dlg-head {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  height: 100%;
}
.jmt-dlg-head-badge {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #dce6ff;
  font-size: 10.5px;
  font-weight: 650;
  background: linear-gradient(145deg, #4f7cff, #3559cc);
  box-shadow: inset 0 1px rgba(255, 255, 255, 0.18);
}
.jmt-dlg-head-num {
  flex-shrink: 0;
  font-size: 10.5px;
  color: #6a707d;
  letter-spacing: 0.04em;
}
.jmt-dlg-head-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13.5px;
  font-weight: 650;
  color: #e9ebf0;
}
:deep(.n-card-header .n-base-close) {
  position: absolute;
  right: 12px;
  top: 12px;
  width: 28px;
  height: 28px;
}
</style>
