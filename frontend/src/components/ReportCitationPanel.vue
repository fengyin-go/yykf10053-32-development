<template>
  <div class="facts-panel" data-testid="report-citation-panel">
    <div class="facts-head">
      <h4>简报引用与联确认（{{ rows.length }} 条简报）</h4>
      <p class="facts-tip">
        引用即快照：采用点的值、实测时间、人员与角色固定，之后再来新读数也不改变已采用记录；待核引用下次可独立办理。
      </p>
    </div>

    <article
      v-for="row in rows"
      :key="String(row.id)"
      class="fact-card"
      :data-testid="`report-card-${row.id}`"
    >
      <header class="fact-card-head">
        <strong>{{ row['简报编号'] }}</strong>
        <span class="fact-badge">{{ row.status }}</span>
        <span class="fact-badge muted">待核 {{ row['待核引用'] }} / 已确认 {{ row['已确认引用'] }}</span>
        <button class="btn primary" type="button" :data-testid="`cite-open-${row.id}`" @click="emit('cite', row)">
          引用体征读数
        </button>
      </header>

      <p v-if="citationsOf(row).length === 0" class="fact-empty">暂无体征引用</p>
      <ol v-else class="fact-list">
        <li
          v-for="citation in citationsOf(row)"
          :key="citation.citationId"
          class="fact-item citation-item"
          :data-testid="`citation-${citation.citationId}`"
          :data-status="citation.status"
        >
          <div class="fact-line">
            <span class="fact-tag" :data-source="citation.status">{{ citation.status }}</span>
            <span class="fact-id">{{ citation.citationId }}</span>
            <span class="fact-id">来源体征：{{ citation.vitalCode }}</span>
          </div>

          <dl class="fact-grid">
            <div><dt>采用读数</dt><dd>{{ citation.fact.factId }}</dd></div>
            <div><dt>心率（快照）</dt><dd :data-testid="`citation-hr-${citation.citationId}`">{{ citation.fact.heartRate }}</dd></div>
            <div><dt>血氧（快照）</dt><dd>{{ citation.fact.oxygen }}</dd></div>
            <div><dt>实测时间（快照）</dt><dd :data-testid="`citation-time-${citation.citationId}`">{{ citation.fact.measuredAt }}</dd></div>
            <div><dt>书写人员/角色</dt><dd>{{ citation.fact.recorder || '—' }}</dd></div>
            <div><dt>简报受理人</dt><dd>{{ citation.reporter }}</dd></div>
          </dl>

          <div class="citation-facts">
            <span class="sub-title">两次原输入回查（独立书写事实）：</span>
            <ul>
              <li v-for="fact in citation.facts" :key="fact.factId" :data-testid="`citation-fact-${fact.factId}`">
                {{ fact.source === 'initial' ? '初次' : '复测' }} · {{ fact.factId }} ·
                心率 {{ fact.heartRate }} · 血氧 {{ fact.oxygen }} · 实测 {{ fact.measuredAt || '—' }} ·
                人员 {{ fact.recorder || '—' }}
              </li>
            </ul>
          </div>

          <div v-if="citation.severe" class="fact-diff" data-severe="true">
            <strong :data-testid="`citation-severe-${citation.citationId}`">严重差异：</strong>
            <span>{{ citation.severeReasons.join('；') }}</span>
          </div>

          <details class="citation-history">
            <summary>采用记录与办理留痕（{{ citation.history.length }} 步）</summary>
            <ol>
              <li v-for="(event, index) in citation.history" :key="`${citation.citationId}-${index}`">
                {{ formatTs(event.at) }} · {{ event.action }} · {{ event.actor }} · {{ event.note }}
              </li>
            </ol>
          </details>

          <footer class="fact-actions">
            <label v-if="citation.status !== '已确认'" class="actor-field">
              <span>办理人</span>
              <input v-model="actors[citation.citationId]" :data-testid="`actor-${citation.citationId}`" />
            </label>
            <button
              v-if="citation.status === '待确认'"
              class="btn primary"
              type="button"
              :data-testid="`confirm-${citation.citationId}`"
              @click="emit('confirm', row, citation, actors[citation.citationId] ?? '')"
            >
              联确认采用点
            </button>
            <template v-if="citation.status === '待确认' && citation.severe">
              <button
                class="btn"
                type="button"
                :data-testid="`keep-${citation.citationId}`"
                @click="emit('keep', row, citation, actors[citation.citationId] ?? '')"
              >
                恢复原请求·维持原读数
              </button>
              <button
                class="btn"
                type="button"
                :data-testid="`recheck-${citation.citationId}`"
                @click="emit('recheck', row, citation, actors[citation.citationId] ?? '')"
              >
                转重新核对
              </button>
            </template>
            <button
              v-if="citation.status === '重新核对中'"
              class="btn primary"
              type="button"
              :data-testid="`recheck-done-${citation.citationId}`"
              @click="emit('complete', row, citation, actors[citation.citationId] ?? '')"
            >
              重新核对办结
            </button>
            <span v-if="citation.status === '已确认'" class="fixed-note">采用记录已固定，不随后续新读数改变</span>
          </footer>
        </li>
      </ol>
    </article>
  </div>
</template>

<script setup lang="ts">
import { reactive } from 'vue'

import type { EntryRow } from '@/data/types'
import { parseCitations, type ReportCitation } from '@/domain/report-citations'

defineProps<{ rows: EntryRow[] }>()
const emit = defineEmits<{
  (e: 'cite', row: EntryRow): void
  (e: 'confirm', row: EntryRow, citation: ReportCitation, actor: string): void
  (e: 'keep', row: EntryRow, citation: ReportCitation, actor: string): void
  (e: 'recheck', row: EntryRow, citation: ReportCitation, actor: string): void
  (e: 'complete', row: EntryRow, citation: ReportCitation, actor: string): void
}>()

const actors = reactive<Record<string, string>>({})

function citationsOf(row: EntryRow): ReportCitation[] {
  return parseCitations(row)
}

function formatTs(iso: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
</script>
