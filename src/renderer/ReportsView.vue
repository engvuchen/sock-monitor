<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import MarkdownIt from 'markdown-it'
import { CopyIcon, LightbulbIcon, MenuFoldIcon, MenuUnfoldIcon, RefreshIcon } from 'tdesign-icons-vue-next'
import { Descriptions as TDescriptions, DescriptionsItem as TDescriptionsItem } from 'tdesign-vue-next/es/descriptions'
import { MessagePlugin } from 'tdesign-vue-next/es/message'
import { RadioGroup as TRadioGroup } from 'tdesign-vue-next/es/radio'
import { Space as TSpace } from 'tdesign-vue-next/es/space'
import { ALERT_LABELS, type AiReport, type AlertEvent } from '../shared/types'
import { displayNumber, displayPercent, displayTime, errorText, isLiveAlert, moveClass } from './format'

const { alerts } = defineProps<{ alerts: AlertEvent[] }>()
const selected = defineModel<string>('selected')
const emit = defineEmits<{ viewAlert: [id: string] }>()
const filters = [
  { value: 'all', label: '全部' },
  { value: 'live', label: '实盘异动' },
  { value: 'manual', label: '手动调研' },
]
const filter = ref('all')
const filteredAlerts = computed(() => {
  if (filter.value === 'live') return alerts.filter(isLiveAlert)
  if (filter.value === 'manual') return alerts.filter((item) => item.kind === 'manual')
  return alerts
})
const currentIndex = computed(() => Math.max(0, filteredAlerts.value.findIndex((item) => item.id === selected.value)))
const alert = computed(() => filteredAlerts.value[currentIndex.value])
const timelineVisible = ref(true)
const toggleLabel = computed(() => timelineVisible.value ? '隐藏时间线' : '显示时间线')
const layout = ref<HTMLElement>()
const linkError = ref('')
const wideScreen = window.matchMedia('(min-width: 1280px)')
const detailColumns = ref(wideScreen.matches ? 4 : 2)

watch([layout, timelineVisible, () => alert.value?.id], ([root, show]) => {
  if (show) root?.querySelector('.timeline-item[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })

function resizeDetails(event: MediaQueryListEvent) {
  detailColumns.value = event.matches ? 4 : 2
}

onMounted(() => wideScreen.addEventListener('change', resizeDetails))
onUnmounted(() => wideScreen.removeEventListener('change', resizeDetails))

const markdown = new MarkdownIt({ html: false, linkify: true }).disable('image')
const reportMarkdown = computed(() => alert.value?.report.markdown)
const rendered = computed(() => reportMarkdown.value ? markdown.render(reportMarkdown.value) : '')
const statuses = {
  pending: { text: '调研进行中', theme: 'primary' },
  completed: { text: '已生成报告', theme: 'success' },
  submitted: { text: '会话已创建', theme: 'primary' },
  failed: { text: '调研失败', theme: 'danger' },
} as const satisfies Record<AiReport['status'], { text: string; theme: string }>

const details = computed(() => {
  if (!alert.value) return []
  const { quote, trend, referencePrice, changePercent, threshold } = alert.value
  return [
    { label: '触发参考价', value: displayNumber(referencePrice) },
    { label: '触发变化', value: displayPercent(changePercent), tone: moveClass(changePercent) },
    { label: '触发阈值', value: threshold === null ? '—' : displayPercent(threshold) },
    { label: '续跌 / 续涨锚点', value: `${displayNumber(trend?.anchor)} / ${displayNumber(trend?.riseAnchor)}` },
    { label: '日内最高 / 最低', value: `${displayNumber(trend?.high ?? quote.high)} / ${displayNumber(trend?.low ?? quote.low)}` },
    { label: '成交量 / 成交额', value: `${displayNumber(quote.volume)} / ${displayNumber(quote.amount)}` },
  ]
})

watch(() => alert.value?.id, () => {
  linkError.value = ''
  layout.value?.closest('.workspace-content')?.scrollTo(0, 0)
})
const visible = ref(!document.hidden)
function updateVisibility() { visible.value = !document.hidden }
onMounted(() => document.addEventListener('visibilitychange', updateVisibility))
onUnmounted(() => document.removeEventListener('visibilitychange', updateVisibility))
watch(() => visible.value && alert.value?.unread ? alert.value.id : undefined, (id) => {
  if (id) emit('viewAlert', id)
}, { immediate: true })

async function retryAlert() {
  if (!alert.value || alert.value.report.status === 'pending') return
  try {
    await window.stockMonitor.retryResearch(alert.value.id)
    MessagePlugin.info('已重新发起调研')
  } catch (error) {
    MessagePlugin.error(errorText(error))
  }
}

async function copyReport() {
  if (!reportMarkdown.value) return
  try {
    await navigator.clipboard.writeText(reportMarkdown.value)
    MessagePlugin.success('已复制调研报告')
  } catch (error) {
    MessagePlugin.error(`复制报告失败：${errorText(error)}`)
  }
}

async function followLink(event: MouseEvent) {
  const link = event.target instanceof Element ? event.target.closest('a') : null
  if (!link) return
  event.preventDefault()
  const id = alert.value?.id
  linkError.value = ''
  try {
    await window.stockMonitor.openSource(link.href)
  } catch (error) {
    if (alert.value?.id === id) linkError.value = errorText(error)
  }
}
</script>

<template>
  <t-card v-if="!alerts.length">
    <t-empty class="panel-empty" title="暂无异动记录" description="触发预警或发起调研后，可在这里查看行情快照和调研报告。" />
  </t-card>
  <div v-else ref="layout" class="report-layout" :class="{ 'timeline-hidden': !timelineVisible }">
    <t-card v-show="timelineVisible" class="timeline-card" header-bordered>
      <template #title><h2>异动时间线</h2></template>
      <template #actions><span class="muted">{{ filteredAlerts.length }} 条</span></template>
      <div class="timeline-filters">
        <t-radio-group v-model="filter" :options="filters" theme="button" variant="default-filled" size="small" aria-label="筛选异动时间线" />
      </div>
      <div v-if="filteredAlerts.length" class="timeline-list narrow-scrollbar">
        <button
          v-for="item in filteredAlerts" :key="item.id" class="timeline-item" type="button"
          :aria-pressed="alert?.id === item.id" @click="selected = item.id"
        >
          <span class="timeline-info">
            <strong><span v-if="item.unread" class="up">● </span>{{ item.quote.name }}</strong>
            <small>{{ item.simulated ? '模拟 · ' : '' }}{{ ALERT_LABELS[item.kind] }}</small>
            <time>{{ displayTime(item.createdAt) }}</time>
          </span>
          <span class="timeline-state">
            <strong class="number" :class="moveClass(item.changePercent)">{{ displayPercent(item.changePercent) }}</strong>
            <small class="muted" :data-status="item.report.status">{{ statuses[item.report.status].text }}</small>
          </span>
        </button>
      </div>
      <t-empty v-else class="panel-empty" :description="filter === 'all' ? '暂无异动记录' : '当前筛选下暂无记录'" />
    </t-card>

    <t-card v-if="alert" class="report-card" header-bordered>
      <template #header>
        <div class="card-heading report-heading">
          <div class="report-identity">
            <div class="report-title">
              <t-button
                size="small" shape="square" variant="outline" :title="toggleLabel" :aria-label="toggleLabel"
                :aria-expanded="timelineVisible" @click="timelineVisible = !timelineVisible"
              >
                <template #icon><MenuFoldIcon v-if="timelineVisible" /><MenuUnfoldIcon v-else /></template>
              </t-button>
              <h2>{{ alert.quote.name }}</h2>
            </div>
            <p class="muted">{{ alert.quote.symbol }} · {{ displayTime(alert.quote.timestamp) }} · {{ ALERT_LABELS[alert.kind] }}</p>
            <div class="report-badges">
              <t-tag v-if="alert.simulated" variant="outline" size="small">模拟</t-tag>
              <t-tag :theme="statuses[alert.report.status].theme" variant="light" size="small">{{ statuses[alert.report.status].text }}</t-tag>
            </div>
          </div>
          <dl class="report-metrics">
            <div><dt>触发时现价</dt><dd class="number" :class="moveClass(alert.quote.percent)">{{ displayNumber(alert.quote.current) }}</dd></div>
            <div><dt>较昨收涨跌幅</dt><dd class="number" :class="moveClass(alert.quote.percent)">{{ displayPercent(alert.quote.percent) }}</dd></div>
          </dl>
        </div>
      </template>

      <t-descriptions class="quote-details" :column="detailColumns" size="small" item-layout="vertical" :colon="false" bordered>
        <t-descriptions-item v-for="item in details" :key="item.label" :label="item.label">
          <span class="number" :class="item.tone">{{ item.value }}</span>
        </t-descriptions-item>
      </t-descriptions>
      <t-alert
        v-if="alert.kind === 'step_down' || alert.kind === 'step_up'" class="trend-note" theme="info"
        :message="`较上一次${alert.kind === 'step_up' ? '续涨锚点拉升' : '续跌锚点下探'} ${Math.abs(alert.changePercent).toFixed(2)}%，本次触发价成为下一次监测的锚点。`"
      />

      <section class="report-body">
        <div class="report-body-heading">
          <h3><LightbulbIcon />调研报告</h3>
          <t-space size="small">
            <t-button
              size="small"
              :theme="alert.report.status === 'failed' ? 'primary' : 'default'"
              :variant="alert.report.status === 'failed' ? 'base' : 'outline'"
              :loading="alert.report.status === 'pending'"
              @click="retryAlert"
            >
              <template #icon><RefreshIcon /></template>重新调研
            </t-button>
            <t-button size="small" variant="outline" :disabled="!reportMarkdown" @click="copyReport">
              <template #icon><CopyIcon /></template>复制报告
            </t-button>
          </t-space>
        </div>
        <div v-if="alert.report.status === 'pending'" class="report-pending" role="status">
          <t-loading loading size="small" />
          <span>正在等待 Antigravity 返回结果…</span>
        </div>
        <div v-if="alert.report.conversationId" class="conversation">
          <p>会话 ID <code>{{ alert.report.conversationId }}</code></p>
          <p v-if="alert.report.conversationStatus">状态 {{ alert.report.conversationStatus }}</p>
          <p v-if="!rendered" class="muted">请在 Antigravity 中打开会话查看后续结果。</p>
        </div>
        <t-alert v-if="alert.report.error" class="form-notice" theme="error" :message="alert.report.error" />
        <t-alert v-if="linkError" class="form-notice" theme="error" :message="linkError" />
        <div v-if="rendered" class="markdown" @click="followLink" @auxclick.middle="followLink" v-html="rendered" />
      </section>
      <nav class="report-navigation" aria-label="切换调研报告">
        <t-button variant="outline" :disabled="currentIndex === 0" @click="selected = filteredAlerts[currentIndex - 1].id">上一篇</t-button>
        <t-button variant="outline" :disabled="currentIndex === filteredAlerts.length - 1" @click="selected = filteredAlerts[currentIndex + 1].id">下一篇</t-button>
      </nav>
    </t-card>
    <t-card v-else>
      <t-empty class="panel-empty" title="暂无调研报告" :description="filter === 'all' ? '触发预警后，行情快照和调研报告会显示在这里。' : '切换筛选可查看其他调研记录。'" />
    </t-card>
  </div>
</template>
