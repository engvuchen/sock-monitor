<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, shallowRef, watchEffect } from 'vue'
import { ActivityIcon, ChartLineIcon, MoonIcon, PauseIcon, PlayIcon, RefreshIcon, SettingIcon, SunnyIcon } from 'tdesign-icons-vue-next'
import { Space as TSpace } from 'tdesign-vue-next/es/space'
import { Tooltip as TTooltip } from 'tdesign-vue-next/es/tooltip'
import type { MonitorSnapshot } from '../shared/types'
import { errorText, isLiveAlert } from './format'
import ReportsView from './ReportsView.vue'
import SettingsView from './SettingsView.vue'
import WatchlistView from './WatchlistView.vue'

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
const viewedKey = 'sock-monitor-viewed-alerts'
function loadViewedAlerts(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(viewedKey) ?? '[]')
    return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}
const viewedAlerts = reactive(new Set<string>(loadViewedAlerts()))
function persistViewedAlerts() {
  localStorage.setItem(viewedKey, JSON.stringify([...viewedAlerts].slice(-200)))
}
const noticeCount = computed(() => snapshot.value?.alerts.filter((alert) =>
  alert.report.status === 'pending' || (isLiveAlert(alert) && !viewedAlerts.has(alert.id)),
).length ?? 0)
const notice = ref('')
const subscriptions: Array<() => void> = []
const themeKey = 'sock-monitor-theme'
const darkTheme = ref(localStorage.getItem(themeKey) === 'dark')
const themeLabel = computed(() => darkTheme.value ? '切换到亮色主题' : '切换到暗色主题')
const aiMode = computed(() => {
  const ai = snapshot.value?.settings.ai
  if (!ai) return ''
  return ai.mode === 'conversation_api' ? '会话 API' : ai.backend === 'python_sdk' ? 'Python SDK' : 'agy CLI'
})

watchEffect(() => {
  if (darkTheme.value) document.documentElement.setAttribute('theme-mode', 'dark')
  else document.documentElement.removeAttribute('theme-mode')
})

function toggleTheme() {
  darkTheme.value = !darkTheme.value
  localStorage.setItem(themeKey, darkTheme.value ? 'dark' : 'light')
}

watchEffect(() => {
  if (page.value !== 'alerts' || !snapshot.value) return
  let changed = false
  for (const alert of snapshot.value.alerts) {
    if (isLiveAlert(alert) && !viewedAlerts.has(alert.id)) {
      viewedAlerts.add(alert.id)
      changed = true
    }
  }
  if (changed) persistViewedAlerts()
})

function viewAlert(id: string) {
  if (!viewedAlerts.has(id)) {
    viewedAlerts.add(id)
    persistViewedAlerts()
  }
}

function navigate(next: Page) {
  page.value = next
  notice.value = ''
}

function openAlert(id: string) {
  selectedAlert.value = id
  reportVisit.value++
  navigate('alerts')
}

onMounted(async () => {
  subscriptions.push(api.onSnapshot((value) => { snapshot.value = value }), api.onOpenAlert(openAlert))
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
  <t-layout class="app-frame">
    <t-aside class="sidebar" width="var(--sidebar-width)">
      <div class="brand">
        <span class="brand-mark"><ChartLineIcon size="24px" /></span>
        <div><strong>Sock Monitor</strong><small>股票监控终端</small></div>
      </div>
      <t-menu :value="page" width="100%" aria-label="主导航">
        <t-menu-item
          v-for="(item, key) in pages" :key="key" :value="key"
          :aria-label="key === 'alerts' && noticeCount ? `${item.label}，${noticeCount} 条待查看或进行中` : item.label"
          @click="navigate(key)"
        >
          <template #icon><component :is="item.icon" /></template>
          <span class="nav-item-label">
            <span>{{ item.label }}</span>
            <t-tag v-if="key === 'alerts' && noticeCount" theme="danger" shape="round" size="small">{{ noticeCount }}</t-tag>
          </span>
        </t-menu-item>
      </t-menu>
      <div v-if="snapshot" class="sidebar-footer">
        <span>AI 连接</span><strong>{{ aiMode }}</strong>
        <span class="poll-interval">每 {{ snapshot.settings.pollSeconds }} 秒刷新</span>
      </div>
    </t-aside>

    <t-layout class="workspace">
      <t-header class="topbar" height="66px">
        <span class="topbar-title">{{ pages[page].label }}</span>
        <t-space size="small" align="center">
          <t-tag v-if="!snapshot" variant="light">正在初始化</t-tag>
          <template v-else>
            <t-tag :theme="snapshot.paused ? 'warning' : 'success'" variant="light" shape="round">
              <span class="status-dot" />{{ snapshot.paused ? '监控已暂停' : '监控运行中' }}
            </t-tag>
            <t-button variant="outline" @click="setPaused(!snapshot.paused)">
              <template #icon><PlayIcon v-if="snapshot.paused" /><PauseIcon v-else /></template>
              {{ snapshot.paused ? '恢复监控' : '暂停监控' }}
            </t-button>
            <t-button variant="outline" :loading="snapshot.refreshing" @click="run(api.refresh)">
              <template #icon><RefreshIcon /></template>
              {{ snapshot.refreshing ? '刷新中' : '立即刷新' }}
            </t-button>
          </template>
          <t-tooltip :content="themeLabel">
            <t-button shape="square" variant="outline" :aria-label="themeLabel" @click="toggleTheme">
              <template #icon><SunnyIcon v-if="darkTheme" /><MoonIcon v-else /></template>
            </t-button>
          </t-tooltip>
        </t-space>
      </t-header>

      <t-content class="workspace-content">
        <t-alert v-if="notice" class="notice" theme="error" :message="notice" />
        <template v-if="snapshot">
          <WatchlistView v-if="page === 'stocks'" :snapshot="snapshot" :run="run" @open-alert="openAlert" />
          <ReportsView
            v-else-if="page === 'alerts'" :key="reportVisit" v-model:selected="selectedAlert"
            :alerts="snapshot.alerts" @view-alert="viewAlert"
          />
          <SettingsView v-else :settings="snapshot.settings" />
        </template>
        <t-loading v-else-if="!notice" loading text="正在加载监控数据…" size="small" />
      </t-content>
    </t-layout>
  </t-layout>
</template>
