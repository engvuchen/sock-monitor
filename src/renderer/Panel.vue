<script setup lang="ts">
import { onUnmounted, ref, shallowRef } from 'vue'
import { ActivityIcon, ArrowRightUpIcon, PauseIcon, PlayIcon, RefreshIcon } from 'tdesign-icons-vue-next'
import { ALERT_LABELS, type PanelData } from '../shared/types'
import { displayPercent, errorText, moveClass } from './format'

const api = window.panel
const data = shallowRef<PanelData>()
const failure = ref('')
function syncTheme() {
  document.documentElement.setAttribute('theme-mode', localStorage.getItem('sock-monitor-theme') ?? 'light')
}
syncTheme()
window.addEventListener('storage', syncTheme)
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') void api.hide()
})
onUnmounted(api.onData((value) => { data.value = value }))

async function run(action: Promise<void>) {
  failure.value = ''
  try {
    await action
  } catch (error) {
    failure.value = errorText(error)
  }
}
</script>

<template>
  <main v-if="data" class="mini">
    <header>
      <img src="../../assets/icon.png" alt="" width="24" height="24" />
      <strong>股票监控</strong>
      <span class="state" :class="data.paused ? 'paused' : data.error ? 'up' : 'running'">● {{ data.status }}</span>
      <button title="打开主界面" aria-label="打开主界面" @click="api.open()"><ArrowRightUpIcon size="19px" /></button>
    </header>
    <div class="summary">
      <span>自选 <b>{{ data.rows.length }}</b></span>
      <span class="up">上涨 <b>{{ data.rows.filter(row => row.percent != null && row.percent > 0).length }}</b></span>
      <span class="down">下跌 <b>{{ data.rows.filter(row => row.percent != null && row.percent < 0).length }}</b></span>
    </div>
    <button v-if="failure || data.error" class="issue up" :title="failure || data.error || ''" @click="api.open()">
      {{ failure || data.error }}
    </button>
    <section class="quotes" aria-label="自选行情">
      <button v-for="row in data.rows" :key="row.symbol" @click="api.open({ page: 'stocks', symbol: row.symbol })">
        <span class="identity"><strong>{{ row.name }}</strong><small class="muted">{{ row.symbol }}</small></span>
        <b class="number">{{ row.price }}</b>
        <b v-if="row.percent != null" class="number change" :class="moveClass(row.percent)">{{ displayPercent(row.percent) }}</b>
        <small v-else class="muted">{{ row.failed ? '更新失败' : '等待行情' }}</small>
      </button>
      <button v-if="!data.rows.length" class="muted" @click="api.open()">打开主界面添加自选股 ↗</button>
    </section>
    <section class="events" :class="{ first: data.alertsFirst && data.alerts.length }">
      <button class="headline" @click="api.open({ page: 'alerts' })">
        <ActivityIcon size="16px" />今日异动 <small v-if="data.unread" class="up">全部未读 {{ data.unread }}</small>
      </button>
      <button v-for="alert in data.alerts" :key="alert.id" @click="api.open({ page: 'alerts', id: alert.id })">
        <time class="number muted">{{ alert.time }}</time><strong>{{ alert.name }}</strong>
        <small :class="alert.unread ? 'up' : 'muted'">{{ ALERT_LABELS[alert.kind] }}</small>
      </button>
      <small v-if="!data.alerts.length" class="empty muted">今日暂无实盘异动</small>
    </section>
    <footer>
      <time class="number muted">{{ data.updated }}</time>
      <button :disabled="data.refreshing" @click="run(api.refresh())"><RefreshIcon />{{ data.refreshing ? '刷新中' : '刷新' }}</button>
      <button @click="run(api.setPaused(!data.paused))">
        <PlayIcon v-if="data.paused" /><PauseIcon v-else />{{ data.paused ? '恢复' : '暂停' }}
      </button>
    </footer>
  </main>
</template>

<style>
html { scrollbar-gutter: auto; overflow: hidden; }
body { background: transparent; padding: 8px; }
.mini {
  height: calc(100vh - 16px);
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  background: var(--td-bg-color-container, white);
  box-shadow: 0 2px 8px #0d204530, inset 0 0 0 1px var(--td-component-stroke);
  overflow: hidden;
  font-size: 13px;
}
.mini > * { flex: none; }
.mini header, .summary, .mini footer, .mini button { display: flex; align-items: center; gap: 8px; }
.mini header, .mini footer { padding: 0 10px 0 16px; }
.mini header { height: 46px; font-size: 16px; }
.state { margin-left: auto; font-size: 12px; }
.state.running { color: var(--td-brand-color); }
.state.paused { color: var(--td-warning-color); }
.mini button {
  height: 30px;
  background: transparent;
  color: inherit;
  border: none;
  padding: 0 8px;
  cursor: pointer;
  font: inherit;
  white-space: nowrap;
}
.mini button:hover { background: var(--td-brand-color-light); }
.mini button:focus-visible { outline: 2px solid var(--td-brand-color); outline-offset: -2px; }
.mini button:disabled { opacity: .6; cursor: wait; }
.summary { height: 36px; justify-content: space-around; background: var(--td-bg-color-page); }
.summary b { margin-left: 4px; }
.mini .issue { display: block; height: 26px; text-align: left; color: var(--td-error-color); padding-inline: 16px; }
.mini .quotes { flex: 1; overflow-y: auto; scrollbar-width: thin; }
.mini section button { width: 100%; padding: 0 16px; }
.quotes button { height: 48px; font-size: 14px; }
.identity, .events strong { flex: 1; min-width: 0; text-align: left; }
.identity strong, .identity small { display: block; line-height: 18px; }
.mini strong, .issue { overflow: hidden; text-overflow: ellipsis; }
.change { min-width: 74px; text-align: right; }
.events { box-shadow: inset 0 1px var(--td-component-stroke); }
.events.first { order: -1; box-shadow: inset 0 -1px var(--td-component-stroke); }
.mini header, .summary, .mini .issue { order: -2; }
.mini .headline { height: 32px; font-weight: 600; color: var(--td-brand-color); }
.mini .headline svg { color: inherit; }
.headline small { margin-left: auto; }
.empty { display: block; padding-left: 16px; line-height: 30px; }
.mini footer { height: 44px; border-top: 1px solid var(--td-component-stroke); }
.mini footer button { gap: 5px; border-radius: 6px; }
.mini footer time { margin-right: auto; }
</style>
