<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { ActivityIcon, AddIcon, ChartLineIcon, SearchIcon, TrendingDownIcon, TrendingUpIcon } from 'tdesign-icons-vue-next'
import type { PrimaryTableCol } from 'tdesign-vue-next'
import { MessagePlugin } from 'tdesign-vue-next/es/message'
import { Space as TSpace } from 'tdesign-vue-next/es/space'
import { Tooltip as TTooltip } from 'tdesign-vue-next/es/tooltip'
import type { MonitorSnapshot, StockConfig, StockQuote, TrendState } from '../shared/types'
import { displayChange, displayNumber, displayPercent, displayTime, isLiveAlert, marketOf, moveClass, moveTheme } from './format'
import StockRulesDialog from './StockRulesDialog.vue'

const { snapshot, run } = defineProps<{
  snapshot: MonitorSnapshot
  run: (work: () => Promise<unknown>) => Promise<void>
}>()
const emit = defineEmits<{ openAlert: [id: string] }>()
const api = window.stockMonitor
const symbol = ref('')
const search = ref('')
const adding = ref(false)
const editing = shallowRef<StockConfig>()

const stats = computed(() => {
  const quotes = Object.values(snapshot.quotes)
  return [
    { label: '监控标的', value: snapshot.stocks.length, icon: ChartLineIcon, tone: 'accent' },
    { label: '上涨标的', value: quotes.filter((quote) => quote.percent > 0).length, icon: TrendingUpIcon, tone: 'up', color: 'var(--td-error-color)' },
    { label: '下跌标的', value: quotes.filter((quote) => quote.percent < 0).length, icon: TrendingDownIcon, tone: 'down', color: 'var(--td-success-color)' },
    { label: '异动记录', value: snapshot.alerts.filter(isLiveAlert).length, icon: ActivityIcon, tone: 'accent' },
  ]
})

interface WatchlistRow {
  symbol: string
  stock: StockConfig
  quote?: StockQuote
  trend?: TrendState
  step: number
  anchorChange?: number
}

const query = computed(() => search.value.trim().toLowerCase())
const rows = computed<WatchlistRow[]>(() => snapshot.stocks.flatMap((stock) => {
  const { symbol } = stock
  const quote = snapshot.quotes[symbol]
  if (!symbol.toLowerCase().includes(query.value) && !quote?.name.toLowerCase().includes(query.value)) return []
  const trend = snapshot.trends[symbol]
  const anchor = trend?.anchor
  return [{
    symbol, stock, quote, trend,
    step: stock.rules.stepDown ?? snapshot.settings.rules.stepDown,
    anchorChange: quote && anchor ? (quote.current / anchor - 1) * 100 : undefined,
  }]
}))

const columns: PrimaryTableCol[] = [
  { colKey: 'stock', title: '股票', minWidth: 125 },
  { colKey: 'price', title: '现价 / 昨收', minWidth: 98 },
  { colKey: 'change', title: '涨跌幅', minWidth: 95 },
  { colKey: 'range', title: '日高 / 日低', minWidth: 98 },
  { colKey: 'trend', title: '续跌锚点', minWidth: 145 },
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
  <section class="page-heading">
    <div><h1>自选股监控</h1><p>跟踪 A 股、港股和美股，捕捉价格异动。</p></div>
    <t-tag :theme="snapshot.error ? 'warning' : 'success'" variant="outline" shape="round">
      <span class="status-dot" />雪球行情
    </t-tag>
  </section>

  <div class="stats">
    <t-card v-for="stat in stats" :key="stat.label" class="stat-card" :bordered="true">
      <t-statistic :title="stat.label" :value="stat.value" :color="stat.color" />
      <span class="stat-icon" :class="stat.tone"><component :is="stat.icon" size="20px" /></span>
    </t-card>
  </div>

  <t-alert v-if="snapshot.error" class="notice" theme="error" :message="snapshot.error" />
  <t-card class="watchlist-card" :bordered="true">
    <template #header>
      <div class="card-heading">
        <div>
          <h2>自选列表</h2>
          <p class="muted">{{ snapshot.lastUpdatedAt ? `最近刷新 ${displayTime(snapshot.lastUpdatedAt)}` : '添加股票后自动拉取行情' }}</p>
        </div>
      </div>
    </template>

    <div class="watchlist-tools">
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
        <strong class="number">{{ displayNumber(row.trend?.anchor) }}</strong>
        <small class="cell-meta">{{ row.trend?.tradingDay ?? '未建立' }} · 步长 {{ row.step }}%</small>
        <small v-if="row.anchorChange !== undefined" class="cell-meta">较锚点 <span class="number" :class="moveClass(row.anchorChange)">{{ displayPercent(row.anchorChange) }}</span></small>
        <t-tag v-if="row.trend?.dailyTriggered" class="trend-tag" theme="primary" variant="light" size="small">已触发昨收阈值</t-tag>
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
        <t-empty v-else title="自选列表为空" description="输入股票代码，添加第一只自选股" />
      </template>
    </t-table>
  </t-card>

  <StockRulesDialog
    v-if="editing" :stock="editing" :name="snapshot.quotes[editing.symbol]?.name"
    :defaults="snapshot.settings.rules" @close="editing = undefined"
  />
</template>
