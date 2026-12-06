<template>
  <div class="facts-panel" data-testid="vital-facts-panel">
    <div class="facts-head">
      <h4>读数事实与核对（{{ rows.length }} 条体征）</h4>
      <p class="facts-tip">两次实际测量分别留痕，事实只追加不改写；手机刷新、重进或从简报返回后，实测时间与采用依据仍对得上。</p>
    </div>
    <article
      v-for="row in rows"
      :key="String(row.id)"
      class="fact-card"
      :data-testid="`vital-card-${row.id}`"
      :data-status="String(row.status)"
    >
      <header class="fact-card-head">
        <strong>{{ row['体征编号'] }}</strong>
        <span class="fact-badge" :data-testid="`vital-status-${row.id}`">{{ row.status }}</span>
        <span class="fact-badge muted">{{ row['核对状态'] }}</span>
      </header>

      <div v-if="factsOf(row).length === 0" class="fact-empty">暂无读数事实</div>
      <ol v-else class="fact-list">
        <li
          v-for="fact in factsOf(row)"
          :key="fact.factId"
          class="fact-item"
          :data-testid="`fact-${row.id}-${fact.factId}`"
        >
          <div class="fact-line">
            <span class="fact-tag" :data-source="fact.source">
              {{ fact.source === 'initial' ? '初次抄录' : '复测补报' }}
            </span>
            <span class="fact-id">{{ fact.factId }}</span>
          </div>
          <dl class="fact-grid">
            <div><dt>心率读数</dt><dd :data-testid="`fact-hr-${fact.factId}`">{{ fact.heartRate || '—' }}</dd></div>
            <div><dt>血氧浓度</dt><dd>{{ fact.oxygen || '—' }}</dd></div>
            <div><dt>实测时间</dt><dd :data-testid="`fact-time-${fact.factId}`">{{ fact.measuredAt || '—' }}</dd></div>
            <div><dt>书写人员/角色</dt><dd>{{ fact.recorder || '—' }}</dd></div>
            <div><dt>登记时刻</dt><dd>{{ formatTs(fact.recordedAt) }}</dd></div>
            <div><dt>来源说明</dt><dd>{{ fact.note || '—' }}</dd></div>
          </dl>
        </li>
      </ol>

      <div v-if="diffOf(row)" class="fact-diff" :data-severe="Boolean(diffOf(row)?.severe)">
        <template v-if="diffOf(row)?.severe">
          <strong :data-testid="`severe-${row.id}`">严重差异：</strong>
          <span>{{ diffOf(row)?.reasons.join('；') }}</span>
        </template>
        <template v-else>
          <span>两次读数未见严重差异</span>
        </template>
      </div>

      <div v-if="reviewOf(row)" class="fact-review" :data-testid="`review-${row.id}`">
        <span>核对回写：{{ reviewText(row) }}</span>
      </div>

      <footer class="fact-actions">
        <button
          v-if="String(row.status) === '草稿'"
          class="btn"
          type="button"
          :data-testid="`resume-open-${row.id}`"
          @click="emit('resume', row)"
        >
          恢复半条草稿
        </button>
        <button
          v-else
          class="btn"
          type="button"
          :data-testid="`retest-open-${row.id}`"
          @click="emit('retest', row)"
        >
          登记复测
        </button>
      </footer>
    </article>
  </div>
</template>

<script setup lang="ts">
import type { EntryRow } from '@/data/types'
import {
  parseFacts,
  parseReview,
  severeDifference,
  type VitalFact,
  type VitalReview,
} from '@/domain/vital-readings'

interface DiffResult {
  severe: boolean
  reasons: string[]
}

defineProps<{ rows: EntryRow[] }>()
const emit = defineEmits<{
  (e: 'retest', row: EntryRow): void
  (e: 'resume', row: EntryRow): void
}>()

function factsOf(row: EntryRow): VitalFact[] {
  return parseFacts(row)
}

function diffOf(row: EntryRow): DiffResult | null {
  const facts = parseFacts(row)
  if (facts.length < 2) return null
  const first = facts.find((fact) => fact.source === 'initial') ?? facts[0]
  const last = facts[facts.length - 1]
  return severeDifference(first, last)
}

function reviewOf(row: EntryRow): VitalReview | null {
  return parseReview(row)
}

function reviewText(row: EntryRow): string {
  const review = parseReview(row)
  if (!review) return ''
  const label: Record<string, string> = {
    'adopt-initial': '按初次读数采用',
    recheck: '转重新核对',
    'recheck-done': '重新核对已完成',
    none: '无',
  }
  return `${label[review.resolution] ?? review.resolution}（来源 ${review.citationId}，办理人 ${review.decider || '—'}）：${review.note}`
}

function formatTs(iso: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
</script>
