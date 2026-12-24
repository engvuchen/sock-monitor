<script setup lang="ts">
import type { InputNumberValue, SelectValue } from 'tdesign-vue-next'
import { FormItem as TFormItem } from 'tdesign-vue-next/es/form'
import { InputNumber as TInputNumber } from 'tdesign-vue-next/es/input-number'
import { Option as TOption, Select as TSelect } from 'tdesign-vue-next/es/select'
import { Switch as TSwitch } from 'tdesign-vue-next/es/switch'
import { COOLDOWN, DEFAULT_SETTINGS, RULE_FIELDS as fields } from '../shared/settings'
import type { AlertRules } from '../shared/types'

const { defaults } = defineProps<{ defaults?: AlertRules }>()
const rules = defineModel<Partial<AlertRules>>({ required: true })

type ToggleRule = typeof fields[number]['key']

const groups = [
  { title: '下跌预警', keys: ['dailyDropThreshold', 'stepDown', 'drawdown'] },
  { title: '上涨预警', keys: ['dailyRiseThreshold', 'stepUp', 'rebound'] },
].map(group => ({ title: group.title, fields: fields.filter(field => group.keys.includes(field.key)) }))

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
  updateRule(key, mode === 'default' ? undefined : mode === 'off' ? null : defaults?.[key] ?? DEFAULT_SETTINGS.rules[key])
}

function setNumericRule(key: keyof AlertRules, value: InputNumberValue | undefined) {
  const blank = value === undefined || value === ''
  const inherit = defaults && key === 'cooldownMinutes'
  updateRule(key, blank ? (inherit ? undefined : NaN) : Number(value))
}
</script>

<template>
  <div v-if="defaults" class="form-grid">
    <t-form-item v-for="field in fields" :key="field.key" :label="field.label" :for="`${field.key}-mode`">
      <div class="input-group">
        <t-select :id="`${field.key}-mode`" :value="ruleMode(field.key)" @change="setRuleMode(field.key, $event)">
          <t-option value="default" label="继承默认" />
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
    <t-form-item :label="COOLDOWN.label" for="cooldownMinutes">
      <t-input-number
        id="cooldownMinutes" :value="inputValue(rules.cooldownMinutes)" :min="COOLDOWN.min" :max="COOLDOWN.max" :step="0.01"
        :placeholder="`默认 ${defaults.cooldownMinutes}`"
        theme="normal" allow-input-over-limit
        @change="setNumericRule('cooldownMinutes', $event)"
      />
    </t-form-item>
  </div>
  <div v-else class="default-rules">
    <section v-for="group in groups" :key="group.title">
      <h3>{{ group.title }}</h3>
      <div v-for="field in group.fields" :key="field.key" class="setting-row">
        <label :for="field.key">{{ field.label }}</label>
        <div class="rule-controls">
          <t-input-number
            v-if="ruleMode(field.key) === 'on'" :value="inputValue(rules[field.key])"
            :min="field.min" :max="field.max" :step="0.01" :aria-label="field.label"
            theme="normal" allow-input-over-limit @change="setNumericRule(field.key, $event)"
          />
          <t-switch
            :id="field.key" :aria-label="field.label" :value="ruleMode(field.key) === 'on'"
            @change="setRuleMode(field.key, $event ? 'on' : 'off')"
          />
        </div>
      </div>
    </section>
    <section>
      <h3>冷却控制</h3>
      <div class="setting-row">
        <div><label for="default-cooldown">{{ COOLDOWN.label }}</label><small>同一只股票同方向预警共用冷却时间，上涨与下跌分别计算。</small></div>
        <t-input-number
          id="default-cooldown" :value="inputValue(rules.cooldownMinutes)" :min="COOLDOWN.min"
          :max="COOLDOWN.max" :step="0.01" theme="normal" allow-input-over-limit
          @change="setNumericRule('cooldownMinutes', $event)"
        />
      </div>
    </section>
  </div>
</template>
