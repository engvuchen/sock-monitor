<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { ActivityIcon, DesktopIcon, CheckCircleIcon, LinkIcon, NotificationIcon, PlayCircleIcon } from 'tdesign-icons-vue-next'
import { Form as TForm } from 'tdesign-vue-next/es/form'
import { InputNumber as TInputNumber } from 'tdesign-vue-next/es/input-number'
import { MessagePlugin } from 'tdesign-vue-next/es/message'
import { Option as TOption, Select as TSelect } from 'tdesign-vue-next/es/select'
import { Switch as TSwitch } from 'tdesign-vue-next/es/switch'
import { Textarea as TTextarea } from 'tdesign-vue-next/es/textarea'
import { DEFAULT_SETTINGS, validateAi, validateSettings } from '../shared/settings'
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
const saveError = ref('')
const testResult = ref<ConnectionResult>()
const api = window.stockMonitor

watch([ai, args, timeoutSeconds], () => { testResult.value = undefined }, { deep: true })

function applyForm(value: AppSettings) {
  const { ai: connection, ...general } = value
  const { cliArgs, ...fields } = connection
  Object.assign(draft, general, { rules: { ...general.rules } })
  Object.assign(ai, fields)
  savedArgs = [...cliArgs]
  pollSeconds.value = general.pollSeconds
  timeoutSeconds.value = connection.timeoutSeconds
  args.value = JSON.stringify(cliArgs)
  saveError.value = ''
  testResult.value = undefined
}

function restoreDefaults() {
  applyForm(DEFAULT_SETTINGS)
}

const groups = [
  { id: 'monitor', title: '监控与通知', icon: NotificationIcon },
  { id: 'tray', title: '托盘与快捷盯盘', icon: DesktopIcon },
  { id: 'rules', title: '默认预警规则', icon: ActivityIcon },
  { id: 'connection', title: 'AI 调研连接', icon: LinkIcon },
]
const traySwitches = [
  { key: 'trayTooltip', title: '悬停显示行情', help: '鼠标停在托盘图标上时显示行情摘要。' },
  { key: 'trayClick', title: '单击显示迷你面板', help: '单击托盘图标查看自选股行情。' },
  { key: 'trayAlertsFirst', title: '异动优先显示', help: '在迷你面板中优先显示有异动的股票。' },
  { key: 'closeToTray', title: '关闭窗口时留在系统托盘', help: '关闭主窗口后继续监控行情。' },
  { key: 'startInTray', title: '有自选股时启动到托盘', help: '启动后在后台监控，不打开主窗口。' },
] as const
const codeAttrs = { spellcheck: 'false', autocorrect: 'off', autocapitalize: 'none' } as const
const nav = ref<HTMLElement>()
const active = ref(groups[0].id)
let workspace: HTMLElement
const observer = new ResizeObserver(syncGroup)

function syncGroup() {
  const top = workspace.getBoundingClientRect().top
  const atEnd = workspace.scrollTop + workspace.clientHeight >= workspace.scrollHeight - 1
  const current = groups.filter(({ id }) => {
    const card = document.getElementById(id)!
    return card.getBoundingClientRect().top <= top + parseFloat(getComputedStyle(card).scrollMarginTop) + 1
  })
  active.value = (atEnd ? groups[groups.length - 1] : current.at(-1) ?? groups[0]).id
}

function navigate(id: string) {
  active.value = id
  document.getElementById(id)!.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

onMounted(() => {
  workspace = nav.value!.closest('.workspace-content')!
  workspace.addEventListener('scroll', syncGroup)
  observer.observe(workspace)
  observer.observe(nav.value!.parentElement!)
})
onUnmounted(() => {
  workspace.removeEventListener('scroll', syncGroup)
  observer.disconnect()
})

const saved = ref(settings)
const parsedArgs = computed<string[] | null>(() => {
  try {
    const value: unknown = JSON.parse(args.value)
    return Array.isArray(value) && value.every(arg => typeof arg === 'string') ? value : null
  } catch {
    return null
  }
})
const hasChanges = computed(() => {
  const { ai: savedAi, rules, pollSeconds: poll, ...general } = saved.value
  const { timeoutSeconds: timeout, cliArgs, ...connection } = savedAi
  const argsChanged = parsedArgs.value === null
    ? args.value !== JSON.stringify(cliArgs)
    : parsedArgs.value.length !== cliArgs.length || parsedArgs.value.some((arg, i) => arg !== cliArgs[i])
  return pollSeconds.value !== poll || timeoutSeconds.value !== timeout
    || argsChanged
    || (Object.keys(general) as (keyof typeof general)[]).some(key => draft[key] !== general[key])
    || (Object.keys(rules) as (keyof typeof rules)[]).some(key => draft.rules[key] !== rules[key])
    || (Object.keys(connection) as (keyof typeof connection)[]).some(key => ai[key] !== connection[key])
})

// 行情快照也会替换 settings 对象，仅在配置内容变化时重新填表。
watch(() => JSON.stringify(settings), () => loadSettings(settings))

function loadSettings(value: AppSettings) {
  saved.value = value
  applyForm(value)
}
const argsError = 'CLI 参数须为有效的 JSON 字符串数组，例如 ["--model", "模型名"]。'
const modelHint = computed(() => {
  const list = parsedArgs.value
  if (!list) return '参数格式无效'
  const index = list.findIndex(arg => arg === '--model' || arg.startsWith('--model='))
  if (index < 0) return '未指定 --model'
  const model = list[index] === '--model' ? list[index + 1] : list[index].slice('--model='.length)
  return model && !model.startsWith('--') ? `模型：${model}` : '--model 缺少模型名'
})

function formatArgs() {
  if (!parsedArgs.value) return MessagePlugin.error(argsError)
  args.value = JSON.stringify(parsedArgs.value, null, 2)
}

function currentAi(): AiSettings {
  const cliArgs = ai.mode === 'sdk_cli' ? parsedArgs.value : savedArgs
  if (!cliArgs) throw new Error(argsError)
  return { ...ai, timeoutSeconds: Number(timeoutSeconds.value), cliArgs }
}

async function save() {
  if (!hasChanges.value || saving.value || testing.value) return
  saving.value = true
  saveError.value = ''
  try {
    const next = { ...draft, pollSeconds: Number(pollSeconds.value), rules: { ...draft.rules }, ai: currentAi() }
    validateSettings(next)
    await api.saveSettings(next)
    loadSettings(next)
    MessagePlugin.success('设置已保存')
  } catch (error) {
    saveError.value = errorText(error)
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
  <t-form class="settings-layout" :disabled="saving || testing" @submit="save">
    <nav ref="nav" class="settings-nav narrow-scrollbar" aria-label="设置分组">
      <button
        v-for="group in groups" :key="group.id" type="button" :aria-controls="group.id"
        :aria-current="active === group.id ? 'location' : undefined" @click="navigate(group.id)"
      >
        <component :is="group.icon" />{{ group.title }}
      </button>
    </nav>

    <div class="settings-content">
      <t-card id="monitor" header-bordered>
        <template #title><h2 class="settings-card-title"><component :is="groups[0].icon" />{{ groups[0].title }}</h2></template>
        <template #subtitle><span class="settings-card-subtitle">管理行情刷新频率和系统通知。</span></template>
        <div class="settings-list">
          <div class="setting-row">
            <div><label for="poll-seconds">轮询间隔（秒）</label><small>每 5 至 3600 秒刷新一次行情。</small></div>
            <t-input-number
              v-model="pollSeconds" :min="5" :max="3600" theme="normal" allow-input-over-limit
              id="poll-seconds"
            />
          </div>
          <div class="setting-row">
            <div><label for="skip-off-hours">非交易时段休市待机</label><small>全部自选股休市时，每分钟检查开市状态，仍可手动刷新。</small></div>
            <t-switch id="skip-off-hours" v-model="draft.skipOffHours" aria-label="非交易时段休市待机" />
          </div>
          <div class="setting-row">
            <div><label for="manual-cookie">雪球 Cookie</label><small>可选。留空时自动获取 Cookie。</small></div>
            <t-input :spell-check="false" id="manual-cookie" v-bind="codeAttrs" v-model="draft.manualCookie" type="password" autocomplete="off" placeholder="使用自动获取" />
          </div>
          <div class="setting-row">
            <div><label for="notifications">发送系统通知</label><small>触发预警时发送桌面通知。</small></div>
            <t-switch id="notifications" v-model="draft.notifications" aria-label="发送系统通知" />
          </div>
        </div>
      </t-card>

      <t-card id="tray" header-bordered>
        <template #title><h2 class="settings-card-title"><component :is="groups[1].icon" />{{ groups[1].title }}</h2></template>
        <template #subtitle><span class="settings-card-subtitle">双击打开主界面，右键查看快捷菜单。涨跌幅用红涨绿跌表示方向。</span></template>
        <div class="settings-list">
          <div class="setting-row">
            <div><label for="tray-mode">托盘图标模式</label><small>选择托盘图标显示的内容。</small></div>
            <t-select id="tray-mode" v-model="draft.trayMode">
              <t-option value="unread" label="未读异动数量" />
              <t-option value="percent" label="关注股票涨跌幅" />
              <t-option value="status" label="运行状态" />
            </t-select>
          </div>
          <div class="setting-row">
            <div><label for="tray-symbol">关注股票（优先显示）</label><small>优先展示所选股票的行情。</small></div>
            <t-select id="tray-symbol" v-model="draft.traySymbol" filterable placeholder="自选列表第一只">
              <t-option value="" label="自选列表第一只" />
              <t-option v-for="{ symbol } in stocks" :key="symbol" :value="symbol" :label="[quotes[symbol]?.name, symbol].join(' ').trim()" />
            </t-select>
          </div>
          <div class="setting-row">
            <div><label for="tray-rows">面板显示行数</label><small>显示 1 至 8 行，超出部分可滚动查看。</small></div>
            <t-input-number id="tray-rows" v-model="draft.trayRows" :min="1" :max="8" :decimal-places="0" />
          </div>
          <div v-for="item in traySwitches" :key="item.key" class="setting-row">
            <div><label :for="item.key">{{ item.title }}</label><small>{{ item.help }}</small></div>
            <t-switch :id="item.key" v-model="draft[item.key]" :aria-label="item.title" />
          </div>
        </div>
      </t-card>

      <t-card id="rules" header-bordered>
        <template #title><h2 class="settings-card-title"><component :is="groups[2].icon" />{{ groups[2].title }}</h2></template>
        <template #subtitle><span class="settings-card-subtitle">自选股未单独设置的规则会继承这里的值。</span></template>
        <RulesFormFields :model-value="draft.rules" @update:model-value="Object.assign(draft.rules, $event)" />
        <p class="rules-hint muted">各项幅度均填写正数，可独立关闭。</p>
      </t-card>

      <t-card id="connection" header-bordered>
        <template #title><h2 class="settings-card-title"><component :is="groups[3].icon" />{{ groups[3].title }}</h2></template>
        <template #subtitle><span class="settings-card-subtitle">选择调研方式，并验证当前连接配置。</span></template>
        <template #actions>
          <t-button variant="outline" type="button" :loading="testing" :disabled="saving" @click="test">
            <template #icon><PlayCircleIcon /></template>{{ testing ? '测试中' : '测试连接' }}
          </t-button>
        </template>

        <div class="settings-list">
          <div class="setting-row">
            <div><label for="ai-mode">连接模式</label><small>选择获取报告或创建会话。</small></div>
            <t-select id="ai-mode" v-model="ai.mode">
              <t-option value="codex" label="Codex CLI · Astra 中等推理" />
              <t-option value="sdk_cli" label="agy CLI · 获取调研报告" />
              <t-option value="conversation_api" label="会话 API · 创建调研会话" />
            </t-select>
          </div>
          <div class="setting-row">
            <div><label for="ai-timeout">超时（秒）</label><small>等待连接响应的时间，范围为 5 至 900 秒。</small></div>
            <t-input-number
              v-model="timeoutSeconds" :min="5" :max="900" theme="normal" allow-input-over-limit
              id="ai-timeout"
            />
          </div>

          <template v-if="ai.mode === 'sdk_cli'">
            <div class="setting-row">
              <div><label for="cli-command">agy 可执行文件</label><small>先在终端运行 agy 完成登录。</small></div>
              <t-input :spell-check="false" id="cli-command" v-bind="codeAttrs" v-model="ai.cliCommand" />
            </div>
            <div class="setting-row setting-wide">
              <div class="cli-heading">
                <div><label for="cli-args">CLI 参数模板</label><small>用 JSON 字符串数组逐项填写参数。{prompt} 会替换为调研内容，省略时通过 stdin 传入。</small></div>
                <div class="form-actions">
                  <small>{{ modelHint }}</small>
                  <t-button type="button" variant="outline" size="small" :disabled="saving || testing" @click="formatArgs">格式化 JSON</t-button>
                </div>
              </div>
              <t-textarea class="cli-editor" id="cli-args" v-bind="codeAttrs" v-model="args" :autosize="{ minRows: 2, maxRows: 12 }" />
            </div>
          </template>

          <div v-else-if="ai.mode === 'codex'" class="setting-row">
            <div>GPT-6.3-Astra · 中等推理<small>使用只读模式和实时搜索。优先使用 npm 全局安装的 Codex CLI，也可自动识别桌面版。</small></div>
          </div>
          <template v-else>
            <div class="setting-row">
              <div><label for="ai-address">本地语言服务地址</label><small>留空时读取 ANTIGRAVITY_LS_ADDRESS。</small></div>
              <t-input :spell-check="false" id="ai-address" v-bind="codeAttrs" v-model="ai.address" placeholder="127.0.0.1:端口" />
            </div>
            <div class="setting-row">
              <div><label for="csrf-token">CSRF Token</label><small>留空时读取 ANTIGRAVITY_CSRF_TOKEN。</small></div>
              <t-input :spell-check="false" id="csrf-token" v-bind="codeAttrs" v-model="ai.csrfToken" type="password" autocomplete="off" placeholder="使用环境变量" />
            </div>
            <div class="setting-row">
              <div><label for="ai-model">模型</label><small>填写语言服务支持的模型名称。</small></div>
              <t-input :spell-check="false" id="ai-model" v-bind="codeAttrs" v-model="ai.model" placeholder="语言服务所接受的模型名称" />
            </div>
            <div class="setting-row">
              <div><label for="project-id">项目 ID（可选）</label><small>指定会话所属的项目。</small></div>
              <t-input :spell-check="false" id="project-id" v-bind="codeAttrs" v-model="ai.projectId" />
            </div>
            <div class="setting-row">
              <div><label for="get-conversation">查询会话状态</label><small>创建会话后查询一次状态或摘要。</small></div>
              <t-switch id="get-conversation" v-model="ai.getConversation" aria-label="查询会话状态" />
            </div>
          </template>

          <div class="setting-row setting-wide">
            <div><label for="system-instruction">补充调研指令（可选）</label><small>将额外要求加入调研提示词。</small></div>
            <t-textarea id="system-instruction" v-model="ai.systemInstruction" :autosize="{ minRows: 2, maxRows: 6 }" />
          </div>
        </div>
        <t-alert v-if="testResult" class="form-notice" :theme="testResult.ok ? 'success' : 'error'" :message="testResult.message" />
      </t-card>
    </div>

    <div class="settings-save">
      <t-alert v-if="saveError" theme="error" :message="saveError" />
      <div class="settings-bar">
        <span role="status" :class="{ 'settings-dirty': hasChanges }">{{ hasChanges ? '有未保存的更改' : '当前无未保存更改' }}</span>
        <div class="form-actions">
          <t-button type="button" variant="outline" :disabled="saving || testing" @click="restoreDefaults">恢复默认</t-button>
          <t-button type="submit" theme="primary" :loading="saving" :disabled="!hasChanges || saving || testing">
            <template #icon><CheckCircleIcon /></template>{{ saving ? '保存中' : '保存设置' }}
          </t-button>
        </div>
      </div>
    </div>
  </t-form>
</template>
