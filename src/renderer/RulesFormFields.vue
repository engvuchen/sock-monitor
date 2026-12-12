<script setup lang="ts">
import { computed } from 'vue'
import type { InputNumberValue, SelectValue } from 'tdesign-vue-next'
import { FormItem as TFormItem } from 'tdesign-vue-next/es/form'
import { InputNumber as TInputNumber } from 'tdesign-vue-next/es/input-number'
import { Option as TOption, Select as TSelect } from 'tdesign-vue-next/es/select'
import type { AlertRules } from '../shared/types'

const { defaults } = defineProps<{ defaults?: AlertRules }>()
const rules = defineModel<Partial<AlertRules>>({ required: true })

const fields = [
  { key: 'dailyThreshold', label: '昨收涨跌阈值（%）', min: -100, max: 100 },
  { key: 'stepDown', label: '续跌步长（%）', min: 0.01, max: 99.99 },
  { key: 'cooldownMinutes', label: '冷却时间（分钟）', min: 0, max: 1440 },
] as const

const drawdownMode = computed(() => rules.value.drawdown === null ? 'off' : rules.value.drawdown === undefined && defaults ? 'default' : 'on')

function inputValue(value: number | null | undefined) {
  return value == null || Number.isNaN(value) ? '' : value
}

function updateRule<K extends keyof AlertRules>(key: K, value: AlertRules[K] | undefined) {
  const next = { ...rules.value }
  if (value === undefined) delete next[key]
  else next[key] = value
  rules.value = next
}

function setDrawdownMode(mode: SelectValue) {
  updateRule('drawdown', mode === 'default' ? undefined : mode === 'off' ? null : defaults?.drawdown ?? 2.5)
}

function setNumericRule(key: keyof AlertRules, value: InputNumberValue | undefined) {
  const blank = value === undefined || value === ''
  const inherit = defaults && key !== 'drawdown'
  updateRule(key, blank ? (inherit ? undefined : NaN) : Number(value))
}
</script>

<template>
  <div class="form-grid">
    <t-form-item v-for="field in fields" :key="field.key" :label="field.label" :for="field.key" :required-mark="!defaults">
      <t-input-number
        :value="inputValue(rules[field.key])" :min="field.min" :max="field.max" :step="0.01"
        :placeholder="defaults ? `默认 ${defaults[field.key]}` : undefined" :id="field.key"
        theme="normal" allow-input-over-limit
        @change="setNumericRule(field.key, $event)"
      />
    </t-form-item>
    <t-form-item label="日内高点回落" for="drawdown-mode">
      <div class="input-group">
        <t-select id="drawdown-mode" :value="drawdownMode" @change="setDrawdownMode">
          <t-option v-if="defaults" value="default" label="继承默认" />
          <t-option value="off" label="关闭" />
          <t-option value="on" label="启用" />
        </t-select>
        <t-input-number
          v-if="drawdownMode === 'on'" :value="inputValue(rules.drawdown)" :min="0.01" :max="99.99" :step="0.01"
          aria-label="高点回落百分比" theme="normal" allow-input-over-limit
          @change="setNumericRule('drawdown', $event)"
        />
      </div>
    </t-form-item>
  </div>
</template>
