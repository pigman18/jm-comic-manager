<template>
  <n-modal
    :show="show"
    :mask-closable="!saving"
    :auto-focus="false"
    @update:show="emit('update:show', $event)"
  >
    <div class="jmz-dialog" style="width: 1040px; max-width: 94vw; height: min(640px, 90vh); max-height: min(860px, 92vh)">
      <div class="jmz-dialog__head">
        <span class="jmz-dialog__title">设置</span>
        <span class="jmz-dialog__spacer" />
        <button type="button" class="jmz-dialog__close" title="关闭" :disabled="saving" @click="close">
          <n-icon :component="CloseOutline" size="18" />
        </button>
      </div>

      <div class="jmz-dialog__body jmz-dialog__body--settings">
        <div v-if="loading" class="jmz-settings-loading">
          <n-spin size="medium" />
        </div>

        <template v-else>
          <div v-if="restartDirty.length" class="jmz-restart-banner">
            <div class="jmz-restart-banner-title">以下修改需要重启应用才会生效</div>
            <div class="jmz-restart-banner-fields">{{ restartDirty.map((f) => f.label).join(' / ') }}</div>
          </div>
          <ConfigForm
            ref="formRef"
            :fields="fields"
            :initial-values="values"
            :saving="saving"
            @update:model="onModel"
          >
            <template #ai-test>
              <div class="jmz-ai-test">
                <n-button size="small" :loading="aiTesting" :disabled="saving || loading" @click="testAi">测试连接</n-button>
                <span v-if="aiTestOk === true" class="jmz-ai-test-ok">连接成功 · {{ aiTestMs }} ms<span v-if="latest.aiModel"> · {{ latest.aiModel }}</span></span>
                <span v-else-if="aiTestOk === false" class="jmz-ai-test-err" :title="aiTestMsg">{{ aiTestMsg }}</span>
                <span v-if="aiTestOk === true && aiTestReply" class="jmz-ai-test-reply">回复：{{ aiTestReply }}</span>
              </div>
              <div class="jmz-ai-test-hint">会发一条「你好」的最小请求验证地址与密钥，不消耗检索工具。</div>
            </template>

            <template #automation>
              <AutomationTaskPanel ref="automationRef" />
            </template>

            <template #ingest>
              <IngestTaskPanel ref="ingestRef" />
            </template>
          </ConfigForm>

          <n-alert v-if="errorMsg" type="error" :show-icon="true" closable @close="errorMsg = ''">
            {{ errorMsg }}
          </n-alert>
        </template>
      </div>

      <div class="jmz-dialog__foot">
        <span class="jmz-dialog__spacer" />
        <n-button @click="close">取消</n-button>
        <n-button type="primary" :loading="saving" :disabled="loading" @click="handleSave">
          {{ restartDirty.length ? '保存并重启' : '保存' }}
        </n-button>
      </div>
    </div>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { NIcon } from 'naive-ui'
import { CloseOutline } from '@vicons/ionicons5'
import { getJson, postJson } from '@/api'
import ConfigForm, { type ConfigField } from '@/components/ConfigForm.vue'
import AutomationTaskPanel from '@/components/automation/AutomationTaskPanel.vue'
import IngestTaskPanel from '@/components/ingest/IngestTaskPanel.vue'
import { useMessage } from 'naive-ui'

const props = defineProps<{ show: boolean; tab?: string }>()
const emit = defineEmits<{
  'update:show': [v: boolean]
}>()

const formRef = ref<any>(null)
const automationRef = ref<any>(null)
const ingestRef = ref<any>(null)
const fields = ref<ConfigField[]>([])
const values = ref<Record<string, any>>({})
const originValues = ref<Record<string, any>>({})
const loading = ref(false)
const saving = ref(false)
const errorMsg = ref('')
const message = useMessage()
const aiTesting = ref(false)
const aiTestOk = ref<boolean | null>(null)
const aiTestMsg = ref('')
const aiTestMs = ref(0)
const aiTestReply = ref('')
const latest = ref<Record<string, any>>({})

function sameValue(a: any, b: any) {
  return JSON.stringify(a ?? '') === JSON.stringify(b ?? '')
}

const restartDirty = computed<ConfigField[]>(() => {
  return fields.value.filter((f) => {
    if (!f.requiresRestart || f.type === 'password') return false
    return !sameValue(latest.value[f.key], originValues.value[f.key])
  })
})

function close() {
  if (saving.value) return
  emit('update:show', false)
}

function onModel(v: Record<string, any>) {
  latest.value = v
}

async function loadConfig() {
  loading.value = true
  errorMsg.value = ''
  aiTestOk.value = null
  aiTestMsg.value = ''
  try {
    const cfg = await getJson('/config')
    if (cfg.ok) {
      fields.value = cfg.fields || []
      values.value = cfg.values || {}
      originValues.value = { ...values.value }
      latest.value = { ...values.value }
    } else {
      errorMsg.value = cfg.message || '读取配置失败'
    }
  } catch (e: any) {
    errorMsg.value = String(e?.message || e)
  } finally {
    loading.value = false
  }
}

watch(() => props.show, async (v) => {
  if (!v) return
  await loadConfig()
  await nextTick()
  formRef.value?.setGroup?.(props.tab || 'basic')
})

/** 用当前表单里的值测连接，不要求先保存 */
async function testAi() {
  aiTesting.value = true
  aiTestOk.value = null
  aiTestMsg.value = ''
  aiTestReply.value = ''
  try {
    const j = await postJson('/ai/test', {
      protocol: latest.value.aiProtocol,
      baseUrl: latest.value.aiBaseUrl,
      apiKey: latest.value.aiApiKey,
      model: latest.value.aiModel,
    })
    aiTestOk.value = !!j.ok
    aiTestMs.value = Number(j.durationMs) || 0
    aiTestReply.value = String(j.reply || '').trim()
    if (!j.ok) aiTestMsg.value = String(j.message || '连接失败')
  } catch (e: any) {
    aiTestOk.value = false
    aiTestMsg.value = String(e?.message || e)
  } finally {
    aiTesting.value = false
  }
}

async function handleSave() {
  saving.value = true
  errorMsg.value = ''
  const needRestart = restartDirty.value.length > 0
  const restartLabels = restartDirty.value.map((f) => f.label)
  try {
    // 刮削源视图已并入 AutomatonTaskPanel，且面板常驻挂载：
    // 若用户停在「刮削源」，把当前编辑的源配置一并落盘
    const automationOk = await (automationRef.value?.saveActive?.() ?? true)
    if (!automationOk) return
    const scraperOk = await (automationRef.value?.saveScrapers?.() ?? true)
    if (!scraperOk) return
    const ingestOk = await (ingestRef.value?.saveActive?.() ?? true)
    if (!ingestOk) return
    const j = await postJson('/config', { values: latest.value })
    if (!j.ok) {
      errorMsg.value = j.message || '保存失败'
      return
    }
    if (needRestart) {
      originValues.value = { ...latest.value }
      message.success(`已保存；${restartLabels.join(' / ')} 需要重启生效`)
      const api = (window as any).ewvjs?.api
      if (typeof api?.restartApp === 'function') {
        emit('update:show', false)
        setTimeout(() => api.restartApp(), 300)
      } else {
        errorMsg.value = '配置已保存，请手动重启应用使端口 / 数据目录等改动生效。'
        emit('update:show', false)
      }
      return
    }
    emit('update:show', false)
  } catch (e: any) {
    errorMsg.value = String(e?.message || e)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.jmz-settings-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 180px;
}
/* 设置窗内容由左侧导航撑满，取消 body 的内边距与纵向滚动（内容区自己滚） */
.jmz-dialog__body--settings {
  padding: 0;
  overflow: hidden;
}
.jmz-dialog__body--settings .jmz-cfg--nav { height: 100%; }
.jmz-restart-banner {
  padding: 9px 12px;
  margin-bottom: 10px;
  border: 1px solid #6a5120;
  border-radius: 7px;
  background: rgba(245, 185, 66, 0.08);
}
.jmz-restart-banner-title {
  font-size: 13px;
  font-weight: 650;
  color: #f5c96b;
}
.jmz-restart-banner-fields {
  margin-top: 3px;
  font-size: 12.5px;
  color: #c9a65f;
}
.jmz-ai-test {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 4px;
}
.jmz-ai-test-ok {
  font-size: 12.5px;
  color: var(--jmz-ok);
}
.jmz-ai-test-err {
  font-size: 12.5px;
  color: var(--jmz-err);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jmz-ai-test-reply {
  font-size: 12.5px;
  color: var(--jmz-text-3);
}
.jmz-ai-test-hint {
  grid-column: 1 / -1;
  font-size: 12.5px;
  color: var(--jmz-text-3);
  margin-top: -6px;
  padding-bottom: 2px;
}
</style>
