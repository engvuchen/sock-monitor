<script setup lang="ts">
import { computed, defineAsyncComponent, ref, shallowRef } from 'vue'
import { ActivityIcon, AddIcon, ChartLineIcon, SearchIcon, TrendingDownIcon, TrendingUpIcon } from 'tdesign-icons-vue-next'
import type { BaseTableCol } from 'tdesign-vue-next'
import { MessagePlugin } from 'tdesign-vue-next/es/message'
import { Space as TSpace } from 'tdesign-vue-next/es/space'
import TTable from 'tdesign-vue-next/es/table/base-table'
import 'tdesign-vue-next/es/table/style/index.css'
import { Tooltip as TTooltip } from 'tdesign-vue-next/es/tooltip'
import type { MonitorSnapshot, StockConfig, StockQuote, TrendState } from '../shared/types'
import { displayChange, displayNumber, displayPercent, displayTime, isLiveAlert, marketOf, moveClass, moveTheme } from './format'

const StockRulesDialog = defineAsyncComponent(() => import('./StockRulesDialog.vue'))

const { snapshot, run } = defineProps<{
  snapshot: MonitorSnapshot
  run: (work: () => Promise<unknown>) => Promise<void>
}>()
const emit = defineEmits<{ openAlert: [id: string] }>()
const api = window.stockMonitor
const symbol = ref('')
const search = defineModel<string>('search', { required: true })
const adding = ref(false)
const editing = shallowRef<StockConfig>()

const stats = computed(() => {
  const quotes = Object.values(snapshot.quotes)
  return [
    { label: '监控标的', value: snapshot.stocks.length, icon: ChartLineIcon, tone: 'accent' },
    { label: '上涨标的', value: quotes.filter((quote) => quote.percent > 0).length, icon: TrendingUpIcon, tone: 'up' },
    { label: '下跌标的', value: quotes.filter((quote) => quote.percent < 0).length, icon: TrendingDownIcon, tone: 'down' },
    { label: '异动记录', value: snapshot.alerts.filter(isLiveAlert).length, icon: ActivityIcon, tone: 'alert' },
  ]
})

interface WatchlistRow {
  symbol: string
  stock: StockConfig
  quote?: StockQuote
  trend?: TrendState
  steps: { label: string; value: number; anchor?: number | null; change?: number }[]
}

const query = computed(() => search.value.trim().toLowerCase())
const rows = computed<WatchlistRow[]>(() => snapshot.stocks.flatMap((stock) => {
  const { symbol } = stock
  const quote = snapshot.quotes[symbol]
  if (!symbol.toLowerCase().includes(query.value) && !quote?.name.toLowerCase().includes(query.value)) return []
  const trend = snapshot.trends[symbol]
  const rules = { ...snapshot.settings.rules, ...stock.rules }
  const steps = [
    { label: '续跌', value: rules.stepDown, anchor: trend?.anchor },
    { label: '续涨', value: rules.stepUp, anchor: trend?.riseAnchor },
  ].flatMap(({ label, value, anchor }) => value === null ? [] : [{
    label, value, anchor, change: quote && anchor ? (quote.current / anchor - 1) * 100 : undefined,
  }])
  return [{
    symbol, stock, quote, trend,
    steps,
  }]
}))

const columns: BaseTableCol[] = [
  { colKey: 'stock', title: '股票', minWidth: 125 },
  { colKey: 'price', title: '现价 / 昨收', minWidth: 98 },
  { colKey: 'change', title: '涨跌幅', minWidth: 95 },
  { colKey: 'range', title: '日高 / 日低', minWidth: 98 },
  { colKey: 'trend', title: '涨跌锚点', minWidth: 145 },
  { colKey: 'actions', title: '操作', width: 153 },
]

async function addStock() {
  const code = symbol.value.trim()
  if (!code || adding.value) return
  adding.value = true
  try {
    await run(async () => {
      await api.addStock(code)
      symbol.value = ''
      MessagePlugin.success('已添加自选股')
    })
  } finally {
    adding.value = false
  }
}

function research(stockSymbol: string, simulated: boolean) {
  return run(async () => {
    const id = await api.research(stockSymbol, simulated)
    MessagePlugin.info(simulated ? '已提交模拟调研' : '已提交调研')
    emit('openAlert', id)
  })
}
</script>

<template>
  <section class="overview" aria-label="自选股监控概览">
    <div class="overview-title">
      <h1>监控概览</h1>
      <span>{{ snapshot.lastUpdatedAt ? `最近刷新 ${displayTime(snapshot.lastUpdatedAt)}` : '等待首次刷新' }}</span>
    </div>
    <dl class="stats">
      <div v-for="stat in stats" :key="stat.label" :class="stat.tone">
        <dt><component :is="stat.icon" size="17px" />{{ stat.label }}</dt>
        <dd>{{ stat.value }}</dd>
      </div>
    </dl>
    <svg class="overview-chart" viewBox="0 0 360 160" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 40H360M0 80H360M0 120H360M60 0V160M120 0V160M180 0V160M240 0V160M300 0V160"
        stroke="currentColor" opacity=".12" />
      <g fill="currentColor" opacity=".22">
        <rect v-for="(height, i) in [18, 24, 32, 19, 28, 39, 54, 32, 43, 61, 49, 66, 82, 63, 74, 96]"
          :key="i" :x="i * 22" :y="160 - height" width="13" :height="height" rx="2" />
      </g>
      <path d="M0 122 55 94 76 107 137 68 167 91 211 58 236 73 272 38 297 54 336 23"
        fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" />
      <circle cx="336" cy="23" r="5" fill="#bde9ff" stroke="#60a5fa" stroke-opacity=".28" stroke-width="10" />
    </svg>
  </section>

  <t-alert v-if="snapshot.error" class="notice" theme="error" :message="snapshot.error" />
  <t-card class="watchlist-card" :bordered="true">
    <div class="watchlist-tools">
      <h2>自选列表 <small>{{ rows.length }}</small></h2>
      <t-input v-model="search" class="stock-search" aria-label="搜索自选股" placeholder="搜索代码或名称" clearable>
        <template #prefix-icon><SearchIcon /></template>
      </t-input>
      <form class="add-form" aria-label="添加自选股" @submit.prevent="addStock">
        <t-input v-model="symbol" aria-label="添加股票代码" placeholder="601138 / 00700 / AAPL" :disabled="adding" clearable />
        <t-button theme="primary" type="submit" :disabled="!symbol.trim()" :loading="adding">
          <template #icon><AddIcon /></template>添加股票
        </t-button>
      </form>
    </div>

    <t-table row-key="symbol" :data="rows" :columns="columns" hover table-layout="auto">
      <template #stock="{ row }: { row: WatchlistRow }">
        <div class="stock-name">
          <strong>{{ row.quote?.name ?? row.symbol }}</strong>
          <t-tag size="small" variant="light">{{ marketOf(row.symbol) }}</t-tag>
        </div>
        <small class="cell-meta number">{{ row.symbol }}</small>
      </template>
      <template #price="{ row }: { row: WatchlistRow }">
        <strong class="number" :class="row.quote && moveClass(row.quote.percent)">{{ displayNumber(row.quote?.current) }}</strong>
        <small class="cell-meta">昨收 <span class="number">{{ displayNumber(row.quote?.lastClose) }}</span></small>
      </template>
      <template #change="{ row }: { row: WatchlistRow }">
        <template v-if="row.quote">
          <t-tag class="number" :theme="moveTheme(row.quote.percent)" variant="light" size="small">
            {{ displayPercent(row.quote.percent) }}
          </t-tag>
          <small class="cell-meta"><span class="number" :class="moveClass(row.quote.percent)">{{ displayChange(row.quote.change) }}</span> · {{ row.quote.marketStatus || '—' }}</small>
        </template>
        <small v-else class="muted">等待行情</small>
      </template>
      <template #range="{ row }: { row: WatchlistRow }">
        <strong class="number">{{ displayNumber(row.quote?.high) }}</strong>
        <small class="cell-meta number">{{ displayNumber(row.quote?.low) }}</small>
      </template>
      <template #trend="{ row }: { row: WatchlistRow }">
        <small class="cell-meta">{{ row.trend?.tradingDay ?? '未建立' }}</small>
        <small v-for="step in row.steps" :key="step.label" class="cell-meta">
          {{ step.label }} {{ step.value }}% · {{ displayNumber(step.anchor) }}
          <span v-if="step.change !== undefined" class="number" :class="moveClass(step.change)">{{ displayPercent(step.change) }}</span>
        </small>
        <t-tag v-if="row.trend?.dailyDropTriggered || row.trend?.dailyRiseTriggered" class="trend-tag" theme="primary" variant="light" size="small">已触发昨收阈值</t-tag>
      </template>
      <template #actions="{ row }: { row: WatchlistRow }">
        <t-space :size="2" align="center">
          <t-tooltip content="编辑单股预警规则">
            <t-button size="small" variant="text" @click="editing = row.stock">规则</t-button>
          </t-tooltip>
          <t-tooltip :content="row.quote ? '使用当前行情发起调研' : '等待行情后可发起调研'">
            <span class="action-trigger"><t-button size="small" variant="text" :disabled="!row.quote" @click="research(row.symbol, false)">调研</t-button></span>
          </t-tooltip>
          <t-tooltip content="模拟触发昨收阈值并发起调研">
            <t-button size="small" variant="text" @click="research(row.symbol, true)">模拟</t-button>
          </t-tooltip>
        </t-space>
      </template>
      <template #empty>
        <t-empty v-if="query" title="未找到匹配的股票" description="试试其他股票代码或名称" />
        <div v-else class="first-stock">
          <ChartLineIcon size="32px" />
          <h3>添加第一只自选股</h3>
          <p>输入 A 股、港股或美股代码，开始监控行情</p>
          <div class="examples">
            <t-button v-for="code in ['601138', '00700', 'AAPL']" :key="code" size="small" variant="outline" @click="symbol = code">
              {{ code }}
            </t-button>
          </div>
        </div>
      </template>
    </t-table>
  </t-card>

  <StockRulesDialog
    v-if="editing" :stock="editing" :name="snapshot.quotes[editing.symbol]?.name"
    :defaults="snapshot.settings.rules" @close="editing = undefined"
  />
</template>
