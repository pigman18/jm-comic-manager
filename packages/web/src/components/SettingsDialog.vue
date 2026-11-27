<template>
  <n-modal
    :show="show"
    :mask-closable="!saving"
    style="width: 680px; max-width: 92vw"
    @update:show="emit('update:show', $event)"
  >
    <div class="jmz-dialog" style="height: auto; max-height: min(700px, 88vh)">
      <div class="jmz-dialog__head">
        <span class="jmz-dialog__title">设置</span>
        <span class="jmz-dialog__spacer" />
        <button type="button" class="jmz-dialog__close" title="关闭" :disabled="saving" @click="close">
          <n-icon :component="CloseOutline" size="18" />
        </button>
      </div>

      <div class="jmz-dialog__body jmz-dialog__body--scroll">
        <div v-if="loading" class="jmz-settings-loading">
          <n-spin size="medium" />
        </div>

        <template v-else>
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
          </ConfigForm>

          <div class="jmz-settings-extra">
            <div class="jmz-settings-row">
              <div>
                <div class="jmz-settings-label">和谐模式</div>
                <div class="jmz-settings-hint">遮挡封面上的敏感文字，仅影响本地显示</div>
              </div>
              <n-switch v-model:value="localHarmony" />
            </div>
          </div>

          <n-alert v-if="errorMsg" type="error" :show-icon="true" closable @close="errorMsg = ''">
            {{ errorMsg }}
          </n-alert>
        </template>
      </div>

      <div class="jmz-dialog__foot">
        <span class="jmz-dialog__spacer" />
        <n-button @click="close">取消</n-button>
        <n-button type="primary" :loading="saving" :disabled="loading" @click="handleSave">保存</n-button>
      </div>
    </div>
  </n-modal>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { NIcon } from 'naive-ui'
import { CloseOutline } from '@vicons/ionicons5'
import { getJson, postJson, putJson } from '@/api'
import ConfigForm, { type ConfigField } from '@/components/ConfigForm.vue'

const props = defineProps<{ show: boolean }>()
const emit = defineEmits<{
  'update:show': [v: boolean]
  'harmony-changed': [v: boolean]
}>()

const formRef = ref<any>(null)
const fields = ref<ConfigField[]>([])
const values = ref<Record<string, any>>({})
const loading = ref(false)
const saving = ref(false)
const errorMsg = ref('')
const localHarmony = ref(false)
const aiTesting = ref(false)
const aiTestOk = ref<boolean | null>(null)
const aiTestMsg = ref('')
const aiTestMs = ref(0)
const aiTestReply = ref('')
let latest: Record<string, any> = {}

function close() {
  if (saving.value) return
  emit('update:show', false)
}

function onModel(v: Record<string, any>) {
  latest = v
}

async function loadConfig() {
  loading.value = true
  errorMsg.value = ''
  aiTestOk.value = null
  aiTestMsg.value = ''
  try {
    const [cfg, settings] = await Promise.all([
      getJson('/config'),
      getJson('/settings'),
    ])
    if (cfg.ok) {
      fields.value = cfg.fields || []
      values.value = cfg.values || {}
      latest = { ...values.value }
    } else {
      errorMsg.value = cfg.message || '读取配置失败'
    }
    if (settings.ok && settings.bundleConfig) {
      localHarmony.value = !!settings.bundleConfig.harmony
    }
  } catch (e: any) {
    errorMsg.value = String(e?.message || e)
  } finally {
    loading.value = false
  }
}

watch(() => props.show, (v) => { if (v) loadConfig() })

/** 用当前表单里的值测连接，不要求先保存 */
async function testAi() {
  aiTesting.value = true
  aiTestOk.value = null
  aiTestMsg.value = ''
  aiTestReply.value = ''
  try {
    const j = await postJson('/ai/test', {
      protocol: latest.aiProtocol,
      baseUrl: latest.aiBaseUrl,
      apiKey: latest.aiApiKey,
      model: latest.aiModel,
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

async function handleSave() {  saving.value = true
  errorMsg.value = ''
  try {
    const j = await postJson('/config', { values: latest })
    if (!j.ok) {
      errorMsg.value = j.message || '保存失败'
      return
    }
    await putJson('/settings', { bundleConfig: { harmony: localHarmony.value } })
    emit('harmony-changed', localHarmony.value)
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
.jmz-settings-extra {
  margin-top: 8px;
  padding-top: 16px;
  border-top: 1px solid var(--jmz-border);
}
.jmz-settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.jmz-settings-label {
  font-size: 13px;
  font-weight: 500;
  color: #c4c4d6;
}
.jmz-settings-hint {
  margin-top: 4px;
  font-size: 11px;
  color: var(--jmz-text-3);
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
  font-size: 11px;
  color: var(--jmz-ok);
}
.jmz-ai-test-err {
  font-size: 11px;
  color: var(--jmz-err);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jmz-ai-test-reply {
  font-size: 11px;
  color: var(--jmz-text-3);
}
.jmz-ai-test-hint {
  grid-column: 1 / -1;
  font-size: 11px;
  color: var(--jmz-text-3);
  margin-top: -6px;
  padding-bottom: 2px;
}
</style>
