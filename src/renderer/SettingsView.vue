<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { ActivityIcon, CheckCircleIcon, LinkIcon, NotificationIcon, PlayCircleIcon } from 'tdesign-icons-vue-next'
import { Form as TForm, FormItem as TFormItem } from 'tdesign-vue-next/es/form'
import { InputNumber as TInputNumber } from 'tdesign-vue-next/es/input-number'
import { MessagePlugin } from 'tdesign-vue-next/es/message'
import { Option as TOption, Select as TSelect } from 'tdesign-vue-next/es/select'
import { Switch as TSwitch } from 'tdesign-vue-next/es/switch'
import { Textarea as TTextarea } from 'tdesign-vue-next/es/textarea'
import { validateAi, validateSettings } from '../shared/settings'
import type { AiSettings, AppSettings, ConnectionResult, MonitorSnapshot } from '../shared/types'
import { errorText } from './format'
import RulesFormFields from './RulesFormFields.vue'

const { settings, stocks, quotes } = defineProps<{ settings: AppSettings } & Pick<MonitorSnapshot, 'stocks' | 'quotes'>>()
const { ai: initialAi, ...initialSettings } = settings
const { cliArgs, ...aiFields } = initialAi
const draft = reactive({ ...initialSettings, rules: { ...initialSettings.rules } })
const ai = reactive(aiFields)
let savedArgs = [...cliArgs]
const pollSeconds = ref<number | string>(settings.pollSeconds)
const timeoutSeconds = ref<number | string>(settings.ai.timeoutSeconds)
const args = ref(JSON.stringify(cliArgs))
const saving = ref(false)
const testing = ref(false)
const saveResult = ref<ConnectionResult>()
const testResult = ref<ConnectionResult>()
const api = window.stockMonitor

watch([ai, args, timeoutSeconds], () => { testResult.value = undefined }, { deep: true })

function reset() {
  const { ai: savedAi, ...savedSettings } = settings
  const { cliArgs: savedCliArgs, ...savedFields } = savedAi
  Object.assign(draft, savedSettings, { rules: { ...savedSettings.rules } })
  Object.assign(ai, savedFields)
  savedArgs = [...savedCliArgs]
  pollSeconds.value = savedSettings.pollSeconds
  timeoutSeconds.value = savedAi.timeoutSeconds
  args.value = JSON.stringify(savedCliArgs)
  saveResult.value = undefined
  testResult.value = undefined
}

function currentAi(): AiSettings {
  const next = { ...ai, timeoutSeconds: Number(timeoutSeconds.value), cliArgs: savedArgs }
  if (next.mode === 'sdk_cli') {
    let parsed: unknown
    try {
      parsed = JSON.parse(args.value)
    } catch {
      throw new Error('CLI 参数须为有效的 JSON 字符串数组。')
    }
    if (!Array.isArray(parsed) || parsed.some((arg: unknown) => typeof arg !== 'string')) {
      throw new Error('CLI 参数须为 JSON 字符串数组。')
    }
    next.cliArgs = parsed
  }
  return next
}

async function save() {
  if (saving.value || testing.value) return
  saving.value = true
  saveResult.value = undefined
  try {
    const next = { ...draft, pollSeconds: Number(pollSeconds.value), rules: { ...draft.rules }, ai: currentAi() }
    validateSettings(next)
    await api.saveSettings(next)
    savedArgs = next.ai.cliArgs
    saveResult.value = { ok: true, message: '设置已保存。' }
    MessagePlugin.success('设置已保存')
  } catch (error) {
    saveResult.value = { ok: false, message: errorText(error) }
  } finally {
    saving.value = false
  }
}

async function test() {
  if (testing.value || saving.value) return
  testing.value = true
  testResult.value = undefined
  try {
    const next = currentAi()
    validateAi(next)
    testResult.value = await api.testConnection(next)
  } catch (error) {
    testResult.value = { ok: false, message: errorText(error) }
  } finally {
    testing.value = false
  }
  if (testResult.value.ok) MessagePlugin.success('连接测试成功')
  else MessagePlugin.error('连接测试失败，详情见连接设置')
}
</script>

<template>
  <section class="page-heading">
    <div><h1>系统设置</h1><p>配置行情刷新、默认预警规则和 Antigravity 连接。</p></div>
  </section>

  <t-form class="settings-layout" label-align="top" :disabled="saving || testing" @submit="save">
    <t-card header-bordered>
      <template #title><h2 class="settings-card-title"><NotificationIcon />监控与通知</h2></template>
      <template #subtitle><span class="settings-card-subtitle">管理行情刷新频率和系统通知。</span></template>
      <div class="form-grid">
        <t-form-item label="轮询间隔（秒）" for="poll-seconds" required-mark>
          <t-input-number
            v-model="pollSeconds" :min="5" :max="3600" theme="normal" allow-input-over-limit
            id="poll-seconds"
          />
        </t-form-item>
        <t-form-item label="雪球 Cookie" for="manual-cookie" help="可选。留空时自动获取 Cookie。">
          <t-input id="manual-cookie" v-model="draft.manualCookie" type="password" autocomplete="off" placeholder="使用自动获取" />
        </t-form-item>
        <t-form-item label="发送系统通知" for="notifications">
          <t-switch id="notifications" v-model="draft.notifications" />
        </t-form-item>
      </div>
    </t-card>

    <t-card header-bordered>
      <template #title><h2 class="settings-card-title"><NotificationIcon />托盘与快捷盯盘</h2></template>
      <template #subtitle><span class="settings-card-subtitle">双击打开主界面，右键查看快捷菜单。涨跌幅用红涨绿跌表示方向。</span></template>
      <div class="form-grid">
        <t-form-item label="托盘图标模式">
          <t-select v-model="draft.trayMode">
            <t-option value="unread" label="未读异动数量" />
            <t-option value="percent" label="关注股票涨跌幅" />
            <t-option value="status" label="运行状态" />
          </t-select>
        </t-form-item>
        <t-form-item label="关注股票（优先显示）">
          <t-select v-model="draft.traySymbol" filterable placeholder="自选列表第一只">
            <t-option value="" label="自选列表第一只" />
            <t-option v-for="{ symbol } in stocks" :key="symbol" :value="symbol" :label="[quotes[symbol]?.name, symbol].join(' ').trim()" />
          </t-select>
        </t-form-item>
        <t-form-item label="面板显示行数（超出可滚动）">
          <t-input-number v-model="draft.trayRows" :min="1" :max="8" :decimal-places="0" />
        </t-form-item>
        <t-form-item label="悬停显示行情"><t-switch v-model="draft.trayTooltip" /></t-form-item>
        <t-form-item label="单击显示迷你面板"><t-switch v-model="draft.trayClick" /></t-form-item>
        <t-form-item label="异动优先显示"><t-switch v-model="draft.trayAlertsFirst" /></t-form-item>
        <t-form-item label="关闭窗口时留在系统托盘"><t-switch v-model="draft.closeToTray" /></t-form-item>
        <t-form-item label="有自选股时启动到托盘"><t-switch v-model="draft.startInTray" /></t-form-item>
      </div>
    </t-card>

    <t-card header-bordered>
      <template #title><h2 class="settings-card-title"><ActivityIcon />默认预警规则</h2></template>
      <template #subtitle><span class="settings-card-subtitle">自选股未单独设置的规则会继承这里的值。</span></template>
      <RulesFormFields :model-value="draft.rules" @update:model-value="Object.assign(draft.rules, $event)" />
      <p class="rules-hint muted">昨收阈值填写负数监控下跌，填写正数监控上涨。续跌步长和回落幅度填写正数。</p>
    </t-card>

    <t-card header-bordered>
      <template #title><h2 class="settings-card-title"><LinkIcon />Antigravity 连接</h2></template>
      <template #subtitle><span class="settings-card-subtitle">选择调研方式，并验证当前连接配置。</span></template>
      <template #actions>
        <t-button variant="outline" type="button" :loading="testing" :disabled="saving" @click="test">
          <template #icon><PlayCircleIcon /></template>{{ testing ? '测试中' : '测试连接' }}
        </t-button>
      </template>

      <div class="form-grid">
        <t-form-item label="连接模式" for="ai-mode">
          <t-select id="ai-mode" v-model="ai.mode">
            <t-option value="sdk_cli" label="agy CLI · 获取调研报告" />
            <t-option value="conversation_api" label="会话 API · 创建调研会话" />
          </t-select>
        </t-form-item>
        <t-form-item label="超时（秒）" for="ai-timeout" required-mark>
          <t-input-number
            v-model="timeoutSeconds" :min="5" :max="900" theme="normal" allow-input-over-limit
            id="ai-timeout"
          />
        </t-form-item>

        <template v-if="ai.mode === 'sdk_cli'">
          <t-form-item label="agy 可执行文件" for="cli-command" help="先在终端运行 agy 完成登录。" required-mark>
            <t-input id="cli-command" v-model="ai.cliCommand" />
          </t-form-item>
          <t-form-item class="form-wide" label="CLI 参数模板" for="cli-args" help="用 JSON 字符串数组逐项填写参数。{prompt} 会替换为调研内容，省略时通过 stdin 传入。">
            <t-textarea id="cli-args" v-model="args" :autosize="{ minRows: 2, maxRows: 6 }" />
          </t-form-item>
        </template>

        <template v-else>
          <t-form-item label="本地语言服务地址" for="ai-address" help="留空时读取 ANTIGRAVITY_LS_ADDRESS。">
            <t-input id="ai-address" v-model="ai.address" placeholder="127.0.0.1:端口" />
          </t-form-item>
          <t-form-item label="CSRF Token" for="csrf-token" help="留空时读取 ANTIGRAVITY_CSRF_TOKEN。">
            <t-input id="csrf-token" v-model="ai.csrfToken" type="password" autocomplete="off" placeholder="使用环境变量" />
          </t-form-item>
          <t-form-item label="模型" for="ai-model">
            <t-input id="ai-model" v-model="ai.model" placeholder="语言服务所接受的模型名称" />
          </t-form-item>
          <t-form-item label="项目 ID（可选）" for="project-id">
            <t-input id="project-id" v-model="ai.projectId" />
          </t-form-item>
          <t-form-item label="创建后查询一次会话状态或摘要" for="get-conversation">
            <t-switch id="get-conversation" v-model="ai.getConversation" />
          </t-form-item>
        </template>

        <t-form-item class="form-wide" label="补充调研指令（可选）" for="system-instruction">
          <t-textarea id="system-instruction" v-model="ai.systemInstruction" :autosize="{ minRows: 2, maxRows: 6 }" />
        </t-form-item>
      </div>
      <t-alert v-if="testResult" class="form-notice" :theme="testResult.ok ? 'success' : 'error'" :message="testResult.message" />
    </t-card>

    <div class="form-actions settings-save">
      <t-alert v-if="saveResult" :theme="saveResult.ok ? 'success' : 'error'" :message="saveResult.message" />
      <t-button type="button" variant="outline" :disabled="saving || testing" @click="reset">重置</t-button>
      <t-button type="submit" theme="primary" :loading="saving" :disabled="testing">
        <template #icon><CheckCircleIcon /></template>{{ saving ? '保存中' : '保存设置' }}
      </t-button>
    </div>
  </t-form>
</template>
