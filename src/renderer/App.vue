<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, shallowRef, watchEffect } from 'vue'
import { ActivityIcon, ChartLineIcon, MoonIcon, PauseIcon, PlayIcon, RefreshIcon, SettingIcon, SunnyIcon } from 'tdesign-icons-vue-next'
import { Badge as TBadge } from 'tdesign-vue-next/es/badge'
import { Space as TSpace } from 'tdesign-vue-next/es/space'
import { Tooltip as TTooltip } from 'tdesign-vue-next/es/tooltip'
import type { MonitorSnapshot, Navigation } from '../shared/types'
import { errorText } from './format'
import WatchlistView from './WatchlistView.vue'

const ReportsView = defineAsyncComponent(() => import('./ReportsView.vue'))
const SettingsView = defineAsyncComponent(() => import('./SettingsView.vue'))

const pages = {
  stocks: { label: '自选股监控', icon: ChartLineIcon },
  alerts: { label: '异动与调研', icon: ActivityIcon },
  settings: { label: '系统设置', icon: SettingIcon },
}
type Page = keyof typeof pages

const api = window.stockMonitor
const snapshot = shallowRef<MonitorSnapshot>()
const page = ref<Page>('stocks')
const selectedAlert = ref<string>()
const reportVisit = ref(0)
const stockSearch = ref('')
const noticeCount = computed(() => snapshot.value?.alerts.filter((alert) => alert.unread || alert.report.status === 'pending').length ?? 0)
const notice = ref('')
const subscriptions: Array<() => void> = []
const themeKey = 'sock-monitor-theme'
const darkTheme = ref(localStorage.getItem(themeKey) === 'dark')
const themeLabel = computed(() => darkTheme.value ? '切换到亮色主题' : '切换到暗色主题')
const aiMode = computed(() => {
  const ai = snapshot.value?.settings.ai
  if (!ai) return ''
  return { codex: 'Codex CLI', sdk_cli: 'agy CLI', conversation_api: '会话 API' }[ai.mode]
})

watchEffect(() => {
  if (darkTheme.value) document.documentElement.setAttribute('theme-mode', 'dark')
  else document.documentElement.removeAttribute('theme-mode')
})

function toggleTheme() {
  darkTheme.value = !darkTheme.value
  localStorage.setItem(themeKey, darkTheme.value ? 'dark' : 'light')
}

function openTarget(target: Navigation | null) {
  // 普通打开主窗口时保留当前页面，清除上次的自选股筛选。
  if (!target) {
    stockSearch.value = ''
    return
  }
  if (target.page === 'alerts') {
    selectedAlert.value = target.id
    reportVisit.value++
  }
  navigate(target.page)
  if (target.page === 'stocks') stockSearch.value = target.symbol
}

function navigate(next: Page) {
  if (next !== page.value) stockSearch.value = ''
  page.value = next
  notice.value = ''
}

onMounted(async () => {
  subscriptions.push(api.onSnapshot((value) => { snapshot.value = value }), api.onNavigate(openTarget))
  try {
    const initial = await api.snapshot()
    if (!snapshot.value) snapshot.value = initial
  } catch (error) {
    if (!snapshot.value) notice.value = errorText(error)
  }
})

onUnmounted(() => subscriptions.forEach((unsubscribe) => unsubscribe()))

async function run(work: () => Promise<unknown>) {
  notice.value = ''
  try {
    await work()
  } catch (error) {
    notice.value = errorText(error)
  }
}

function setPaused(paused: boolean) {
  return run(() => api.setPaused(paused))
}
</script>

<template>
  <div class="app-frame">
    <header class="topbar">
      <nav aria-label="主导航">
        <button
          v-for="(item, key) in pages" :key="key" type="button"
          :aria-current="key === page ? 'page' : undefined"
          :aria-label="key === 'alerts' && noticeCount ? `${item.label}，${noticeCount} 条待查看或进行中` : item.label"
          @click="navigate(key)"
        >
          <component :is="item.icon" size="18px" />{{ item.label }}
          <t-badge v-if="key === 'alerts' && noticeCount" :count="noticeCount" size="small" />
        </button>
      </nav>
      <t-space size="small" align="center">
        <t-tag v-if="!snapshot" variant="light">正在初始化</t-tag>
        <template v-else>
          <t-tag :theme="snapshot.paused ? 'warning' : snapshot.error ? 'danger' : snapshot.offHours ? 'default' : 'primary'" variant="light" shape="round">
            <span class="status-dot" />{{ snapshot.paused ? '监控已暂停' : snapshot.error ? '监控异常' : snapshot.offHours ? '休市待机' : '监控运行中' }}
          </t-tag>
          <t-button variant="outline" @click="setPaused(!snapshot.paused)">
            <template #icon><PlayIcon v-if="snapshot.paused" /><PauseIcon v-else /></template>
            {{ snapshot.paused ? '恢复监控' : '暂停监控' }}
          </t-button>
          <t-button variant="outline" :loading="snapshot.refreshing" @click="run(api.refresh)">
            <template #icon><RefreshIcon /></template>
            {{ snapshot.refreshing ? '正在刷新' : '立即刷新' }}
          </t-button>
        </template>
        <t-tooltip :content="themeLabel">
          <t-button shape="square" variant="outline" :aria-label="themeLabel" @click="toggleTheme">
            <template #icon><SunnyIcon v-if="darkTheme" /><MoonIcon v-else /></template>
          </t-button>
        </t-tooltip>
      </t-space>
    </header>

    <main class="workspace-content narrow-scrollbar">
      <t-alert v-if="notice" class="notice" theme="error" :message="notice" />
      <template v-if="snapshot">
        <WatchlistView v-model:search="stockSearch" v-if="page === 'stocks'" :snapshot="snapshot" :run="run" @open-alert="openTarget({ page: 'alerts', id: $event })" />
        <ReportsView
          v-else-if="page === 'alerts'" :key="reportVisit" v-model:selected="selectedAlert"
          :alerts="snapshot.alerts" @view-alert="run(() => api.markRead($event))"
        />
        <SettingsView v-else :stocks="snapshot.stocks" :quotes="snapshot.quotes" :settings="snapshot.settings" />
      </template>
      <t-loading v-else-if="!notice" loading text="正在加载监控数据…" size="small" />
    </main>
    <footer v-if="snapshot" class="system-info">
      <span v-if="snapshot.paused">雪球行情 · 已暂停</span>
      <span v-else-if="snapshot.offHours">雪球行情 · 休市待机，每分钟检查开市状态</span>
      <span v-else>雪球行情 · 每 {{ snapshot.settings.pollSeconds }} 秒刷新</span>
      <span>AI 调研 · {{ aiMode }}</span>
    </footer>
  </div>
</template>
