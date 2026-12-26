<script setup lang="ts">
import { onUnmounted, ref, shallowRef } from 'vue'
import { ArrowRightUpIcon, ChevronRightIcon, PauseIcon, PlayIcon, RefreshIcon } from 'tdesign-icons-vue-next'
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
      <span class="state" :class="data.paused ? 'paused' : data.error ? 'up' : data.offHours ? 'muted' : 'running'">● {{ data.status }}</span>
      <button title="打开主界面" aria-label="打开主界面" @click="api.open()"><ArrowRightUpIcon size="19px" /></button>
    </header>
    <div class="summary">
      <span>自选 <b>{{ data.rows.length }}</b></span>
      <span>上涨 <b class="up">{{ data.rows.filter(row => row.percent != null && row.percent > 0).length }}</b></span>
      <span>下跌 <b class="down">{{ data.rows.filter(row => row.percent != null && row.percent < 0).length }}</b></span>
    </div>
    <button v-if="failure || data.error" class="issue up" :title="failure || data.error || ''" @click="api.open()">
      {{ failure || data.error }}
    </button>
    <section class="quotes narrow-scrollbar" aria-label="自选行情">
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
        <span>今日异动</span>
        <small v-if="data.unread" class="up">全部未读 {{ data.unread }}</small>
        <ChevronRightIcon class="muted" size="16px" />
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
body { background: transparent; padding: var(--sm-panel-inset); }
.mini {
  height: calc(100vh - 2 * var(--sm-panel-inset));
  display: flex;
  flex-direction: column;
  border-radius: var(--td-radius-large);
  background: var(--td-bg-color-container);
  box-shadow: var(--td-shadow-2), inset 0 0 0 1px var(--td-component-stroke);
  overflow: hidden;
  font: var(--td-font-body-medium);
}
.mini > * { flex: none; }
.mini header, .mini footer, .mini button { display: flex; align-items: center; gap: var(--td-size-4); }
.mini header, .mini footer { padding: 0 var(--td-size-4) 0 var(--td-size-6); }
.mini header { height: var(--sm-panel-header-h); font: var(--td-font-title-medium); }
.state { margin-left: auto; font: var(--td-font-body-small); }
.state.running { color: var(--td-text-color-brand); }
.state.paused { color: var(--td-warning-color); }
.mini button {
  height: var(--td-size-10);
  background: transparent;
  color: inherit;
  border: none;
  padding: 0 var(--td-size-4);
  cursor: pointer;
  font: inherit;
  white-space: nowrap;
}
.mini button:hover:not(:disabled) { background: var(--td-brand-color-light); }
.mini button:focus-visible { outline: 2px solid var(--td-brand-color); outline-offset: -2px; }
.mini button:disabled { opacity: .6; cursor: wait; }
.summary {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  align-items: center;
  height: var(--sm-panel-summary-h);
  text-align: center;
  color: var(--td-text-color-secondary);
  background: color-mix(in srgb, var(--td-bg-color-secondarycontainer) 50%, transparent);
}
.summary span + span { border-left: 1px solid var(--td-component-stroke); }
.summary b { margin-left: var(--td-size-2); font-variant-numeric: tabular-nums; }
.summary span:first-child b { color: var(--td-text-color-primary); }
.mini .issue { display: block; height: var(--sm-panel-issue-h); text-align: left; color: var(--td-error-color); padding-inline: var(--td-size-6); }
.mini .quotes { flex: 1; overflow-y: auto; margin-block: var(--sm-panel-section-gap); }
.mini section button { width: 100%; padding: 0 var(--td-size-6); }
.quotes button { height: var(--sm-panel-row-h); }
.identity, .events strong { flex: 1; min-width: 0; text-align: left; }
.identity { display: flex; flex-direction: column; gap: var(--td-size-2); }
.mini strong, .issue { overflow: hidden; text-overflow: ellipsis; }
.change { min-width: var(--td-size-16); text-align: right; }
.events { padding-block: var(--sm-panel-section-gap); box-shadow: inset 0 1px var(--td-component-stroke); }
.events.first { order: -1; box-shadow: inset 0 -1px var(--td-component-stroke); }
.mini header, .summary, .mini .issue { order: -2; }
.events button, .empty { height: var(--sm-panel-alert-h); }
.mini .headline { height: var(--sm-panel-headline-h); font: var(--td-font-title-small); }
.headline span { margin-right: auto; }
.empty { display: flex; align-items: center; padding-left: var(--td-size-6); }
.mini footer { height: var(--sm-panel-footer-h); border-top: 1px solid var(--td-component-stroke); font: var(--td-font-body-small); }
.mini footer button { gap: var(--td-size-2); border-radius: var(--td-radius-default); }
.mini footer time { margin-right: auto; }
</style>
