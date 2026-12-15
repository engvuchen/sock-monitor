<script setup lang="ts">
import type { InputNumberValue, SelectValue } from 'tdesign-vue-next'
import { FormItem as TFormItem } from 'tdesign-vue-next/es/form'
import { InputNumber as TInputNumber } from 'tdesign-vue-next/es/input-number'
import { Option as TOption, Select as TSelect } from 'tdesign-vue-next/es/select'
import { COOLDOWN, DEFAULT_SETTINGS, RULE_FIELDS as fields } from '../shared/settings'
import type { AlertRules } from '../shared/types'

const { defaults } = defineProps<{ defaults?: AlertRules }>()
const rules = defineModel<Partial<AlertRules>>({ required: true })

type ToggleRule = typeof fields[number]['key']

function ruleMode(key: ToggleRule) {
  const value = rules.value[key]
  if (value === null) return 'off'
  return value === undefined && defaults ? 'default' : 'on'
}

function inputValue(value: number | null | undefined) {
  return value == null || Number.isNaN(value) ? '' : value
}

function updateRule<K extends keyof AlertRules>(key: K, value: AlertRules[K] | undefined) {
  const next = { ...rules.value }
  if (value === undefined) delete next[key]
  else next[key] = value
  rules.value = next
}

function setRuleMode(key: ToggleRule, mode: SelectValue) {
  updateRule(key, mode === 'default' ? undefined : mode === 'off' ? null : defaults?.[key] ?? DEFAULT_SETTINGS.rules[key] ?? 2.5)
}

function setNumericRule(key: keyof AlertRules, value: InputNumberValue | undefined) {
  const blank = value === undefined || value === ''
  const inherit = defaults && key === 'cooldownMinutes'
  updateRule(key, blank ? (inherit ? undefined : NaN) : Number(value))
}
</script>

<template>
  <div class="form-grid">
    <t-form-item v-for="field in fields" :key="field.key" :label="field.label" :for="`${field.key}-mode`">
      <div class="input-group">
        <t-select :id="`${field.key}-mode`" :value="ruleMode(field.key)" @change="setRuleMode(field.key, $event)">
          <t-option v-if="defaults" value="default" label="继承默认" />
          <t-option value="off" label="关闭" />
          <t-option value="on" label="启用" />
        </t-select>
        <t-input-number
          v-if="ruleMode(field.key) === 'on'" :value="inputValue(rules[field.key])" :min="field.min" :max="field.max" :step="0.01"
          :aria-label="field.label" theme="normal" allow-input-over-limit
          @change="setNumericRule(field.key, $event)"
        />
      </div>
    </t-form-item>
    <t-form-item :label="COOLDOWN.label" for="cooldownMinutes" :required-mark="!defaults">
      <t-input-number
        id="cooldownMinutes" :value="inputValue(rules.cooldownMinutes)" :min="COOLDOWN.min" :max="COOLDOWN.max" :step="0.01"
        :placeholder="defaults ? `默认 ${defaults.cooldownMinutes}` : undefined"
        theme="normal" allow-input-over-limit
        @change="setNumericRule('cooldownMinutes', $event)"
      />
    </t-form-item>
  </div>
</template>
