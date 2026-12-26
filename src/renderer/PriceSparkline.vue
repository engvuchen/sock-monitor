<script setup lang="ts">
import { computed, useId } from 'vue'
import { Tooltip as TTooltip } from 'tdesign-vue-next/es/tooltip'
import type { PriceSample } from '../shared/types'
import { displayNumber } from './format'
import { sparkline, sparklineViewBox } from './sparkline'

const { points, lastClose } = defineProps<{ points: PriceSample[], lastClose?: number }>()
const chart = computed(() => sparkline(points, lastClose))
const id = useId()
const color = computed(() => `var(--sm-quote-${chart.value?.direction})`)
const time = (timestamp: number) => new Date(timestamp).toTimeString().slice(0, 5)
const summary = computed(() => {
  if (!chart.value) return ''
  return `采样 ${points.length} 点 · ${time(points[0].timestamp)}–${time(points[points.length - 1].timestamp)}`
    + ` · 低 ${displayNumber(chart.value.low)} · 高 ${displayNumber(chart.value.high)} · 昨收 ${displayNumber(lastClose)}`
})
</script>

<template>
  <small v-if="!chart" class="muted">等待采样</small>
  <t-tooltip v-else>
    <template #content><span class="number">{{ summary }}</span></template>
    <div class="price-sparkline" role="img" :aria-label="summary">
      <svg :viewBox="sparklineViewBox" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs v-if="chart.path">
          <linearGradient v-if="chart.split !== null" :id="id" gradientUnits="userSpaceOnUse" x2="0" y2="100%">
            <stop :offset="chart.split" stop-color="var(--sm-quote-up)" />
            <stop :offset="chart.split" stop-color="var(--sm-quote-down)" />
          </linearGradient>
          <linearGradient :id="`${id}-area`" gradientUnits="userSpaceOnUse" x2="0" y2="100%">
            <template v-if="chart.split !== null">
              <stop offset="0" stop-color="var(--sm-quote-up)" stop-opacity=".24" />
              <stop :offset="chart.split" stop-color="var(--sm-quote-up)" stop-opacity=".04" />
              <stop :offset="chart.split" stop-color="var(--sm-quote-down)" stop-opacity=".04" />
              <stop offset="1" stop-color="var(--sm-quote-down)" stop-opacity=".24" />
            </template>
            <template v-else>
              <stop offset="0" :stop-color="color" stop-opacity=".24" />
              <stop offset="1" :stop-color="color" stop-opacity=".02" />
            </template>
          </linearGradient>
        </defs>
        <path v-if="chart.area" :d="chart.area" :fill="`url(#${id}-area)`" />
        <line v-if="chart.referenceY !== null || !chart.path" x2="100%"
          :y1="chart.referenceY ?? chart.endY" :y2="chart.referenceY ?? chart.endY"
          stroke="var(--sm-quote-flat)" stroke-opacity=".4" stroke-dasharray="3 3" />
        <path v-if="chart.path" :d="chart.path" fill="none" stroke-width="1.6" stroke-linecap="round"
          :stroke="chart.split === null ? color : `url(#${id})`" />
        <circle :cx="chart.endX" :cy="chart.endY" r="3" :fill="color" />
      </svg>
      <small v-if="!chart.path" class="muted number">采样 1 点</small>
    </div>
  </t-tooltip>
</template>
