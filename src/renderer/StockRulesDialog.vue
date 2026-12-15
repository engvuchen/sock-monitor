<script setup lang="ts">
import { ref } from 'vue'
import { Dialog as TDialog } from 'tdesign-vue-next/es/dialog'
import { Form as TForm } from 'tdesign-vue-next/es/form'
import { Popconfirm as TPopconfirm } from 'tdesign-vue-next/es/popconfirm'
import { Space as TSpace } from 'tdesign-vue-next/es/space'
import { validateRules } from '../shared/settings'
import type { AlertRules, StockConfig } from '../shared/types'
import { errorText } from './format'
import RulesFormFields from './RulesFormFields.vue'

const { stock, defaults, name } = defineProps<{ stock: StockConfig; defaults: AlertRules; name?: string }>()
const emit = defineEmits<{ close: [] }>()
const rules = ref({ ...stock.rules })
const busy = ref(false)
const error = ref('')
const api = window.stockMonitor

async function submit(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await action()
    emit('close')
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = false
  }
}

function save() {
  return submit(async () => {
    const overrides = { ...rules.value }
    validateRules(overrides)
    await api.updateRules(stock.symbol, overrides)
  })
}
</script>

<template>
  <t-dialog
    :visible="true" :header="`${name && name !== stock.symbol ? `${name} (${stock.symbol})` : stock.symbol} · 预警规则`" :footer="false" width="560px"
    :close-on-overlay-click="false" @close="!busy && emit('close')"
  >
    <p class="rules-hint muted">选择“继承默认”沿用系统规则，冷却时间留空时也继承默认值。</p>
    <t-form label-align="top" :disabled="busy" @submit="save">
      <RulesFormFields v-model="rules" :defaults="defaults" />
      <t-alert v-if="error" class="form-notice" theme="error" :message="error" />
      <div class="form-actions dialog-actions">
        <t-popconfirm
          theme="danger" content="确认将此股票移出自选列表？"
          :confirm-btn="{ theme: 'danger', content: '确认移出' }"
          @confirm="submit(() => api.removeStock(stock.symbol))"
        >
          <t-button type="button" theme="danger" variant="outline" :disabled="busy">移出自选</t-button>
        </t-popconfirm>
        <t-space size="small">
          <t-button type="button" variant="outline" :disabled="busy" @click="emit('close')">取消</t-button>
          <t-button type="submit" theme="primary" :loading="busy">保存规则</t-button>
        </t-space>
      </div>
    </t-form>
  </t-dialog>
</template>
