<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in rowActions(row)"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <VitalFactsPanel
      v-if="isVital"
      :rows="rows"
      @retest="openRetest"
      @resume="openResume"
    />
    <ReportCitationPanel
      v-else-if="isReport"
      :rows="rows"
      @cite="openCite"
      @confirm="onConfirmCitation"
      @keep="onKeepCitation"
      @recheck="onRecheckCitation"
      @complete="onCompleteRecheck"
    />

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in formFields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="requiredFields.includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button
            v-if="isVital"
            class="btn"
            data-testid="save-draft"
            type="button"
            @click="submitDraft"
          >
            暂存半条草稿
          </button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <VitalRetestModal
      :open="vitalModalOpen"
      :row="vitalModalRow"
      :mode="vitalModalMode"
      @close="closeVitalModal"
      @submit="onVitalModalSubmit"
    />

    <CiteVitalModal
      :open="citeModalOpen"
      :report="citeModalRow"
      :vitals="citableVitals"
      @close="citeModalOpen = false"
      @submit="onCiteSubmit"
    />

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import CiteVitalModal from '@/components/CiteVitalModal.vue'
import ReportCitationPanel from '@/components/ReportCitationPanel.vue'
import VitalFactsPanel from '@/components/VitalFactsPanel.vue'
import VitalRetestModal from '@/components/VitalRetestModal.vue'
import {
  citeVitalReading,
  completeVitalRecheck,
  confirmVitalCitation,
  createEntry,
  downloadEntries,
  keepInitialVitalCitation,
  listCitableVitals,
  listEntries,
  moduleMeta,
  registerVitalRetest,
  requestVitalRecheck,
  resumeVitalDraft,
  runAction as applyAction,
  saveVitalDraft,
} from '@/api/local-service'
import { domainFor } from '@/domain'
import type { ReportCitation } from '@/domain/report-citations'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const isVital = props.moduleKey === 'vital'
const isReport = props.moduleKey === 'report'
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const domain = domainFor(props.moduleKey) as {
  EDITABLE_FIELDS?: string[]
  REQUIRED_FIELDS?: string[]
}
const formFields = domain.EDITABLE_FIELDS ?? meta.fields
const requiredFields = domain.REQUIRED_FIELDS ?? meta.fields.slice(0, 3)
const filterFields = formFields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})

// 生命体征：复测登记 / 草稿恢复弹窗
const vitalModalOpen = ref(false)
const vitalModalRow = ref<EntryRow | null>(null)
const vitalModalMode = ref<'retest' | 'resume'>('retest')

// 出警简报：引用选择弹窗
const citeModalOpen = ref(false)
const citeModalRow = ref<EntryRow | null>(null)
const citableVitals = ref<EntryRow[]>([])

const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

// 复合动作在动作列按行状态收敛，避免对草稿/已确认记录给出无效入口。
function rowActions(row: EntryRow): string[] {
  if (isVital) {
    const base = ['提交确认', '体征确认', '撤回记录']
    return String(row.status) === '草稿' ? ['恢复半条草稿', ...base] : ['登记复测', ...base]
  }
  if (isReport) {
    return ['引用体征读数', '提交确认', '简报确认', '撤回记录']
  }
  return meta.actions
}

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function blankForm(): Record<string, string> {
  return Object.fromEntries(formFields.map((field) => [field, '']))
}

function openCreate() {
  createValues.value = blankForm()
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

// 生命体征：半成品草稿持久化，刷新/重进后仍可恢复；简报里仅列为待核。
async function submitDraft() {
  errorMessage.value = ''
  const result = saveVitalDraft(createValues.value)
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  showCreate.value = false
  await reload()
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  if (isVital && action === '登记复测') {
    openRetest(row)
    return
  }
  if (isVital && action === '恢复半条草稿') {
    openResume(row)
    return
  }
  if (isReport && action === '引用体征读数') {
    openCite(row)
    return
  }
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

function openRetest(row: EntryRow) {
  vitalModalRow.value = row
  vitalModalMode.value = 'retest'
  vitalModalOpen.value = true
}

function openResume(row: EntryRow) {
  vitalModalRow.value = row
  vitalModalMode.value = 'resume'
  vitalModalOpen.value = true
}

function closeVitalModal() {
  vitalModalOpen.value = false
  vitalModalRow.value = null
}

async function onVitalModalSubmit(row: EntryRow, values: Record<string, string>) {
  const result =
    vitalModalMode.value === 'retest'
      ? registerVitalRetest(Number(row.id), values)
      : resumeVitalDraft(Number(row.id), values)
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  errorMessage.value = ''
  closeVitalModal()
  await reload()
}

function openCite(row: EntryRow) {
  citeModalRow.value = row
  citableVitals.value = listCitableVitals()
  citeModalOpen.value = true
}

async function onCiteSubmit(report: EntryRow, vitalId: number, values: Record<string, string>) {
  const result = citeVitalReading(Number(report.id), vitalId, values)
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  errorMessage.value = ''
  citeModalOpen.value = false
  await reload()
}

function actorOf(citation: ReportCitation, actor: string): Record<string, string> {
  return { 负责人: actor }
}

async function onConfirmCitation(row: EntryRow, citation: ReportCitation, actor: string) {
  const result = confirmVitalCitation(Number(row.id), citation.citationId, actorOf(citation, actor))
  errorMessage.value = result.ok ? '' : result.message
  await reload()
}

async function onKeepCitation(row: EntryRow, citation: ReportCitation, actor: string) {
  const result = keepInitialVitalCitation(Number(row.id), citation.citationId, actorOf(citation, actor))
  errorMessage.value = result.ok ? '' : result.message
  await reload()
}

async function onRecheckCitation(row: EntryRow, citation: ReportCitation, actor: string) {
  const result = requestVitalRecheck(Number(row.id), citation.citationId, actorOf(citation, actor))
  errorMessage.value = result.ok ? '' : result.message
  await reload()
}

async function onCompleteRecheck(row: EntryRow, citation: ReportCitation, actor: string) {
  const result = completeVitalRecheck(Number(row.id), citation.citationId, actorOf(citation, actor))
  errorMessage.value = result.ok ? '' : result.message
  await reload()
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

// 手机恢复前台（含从简报返回、刷新后 bfcache 恢复）：重新核对本机持久化数据，
// 中断期间补报的复测与已办引用都能对上，且仍指向源记录。
function handleVisibility() {
  if (document.visibilityState === 'visible') void reload()
}

onMounted(() => {
  void reload()
  document.addEventListener('visibilitychange', handleVisibility)
  window.addEventListener('pageshow', handleVisibility)
})

onUnmounted(() => {
  document.removeEventListener('visibilitychange', handleVisibility)
  window.removeEventListener('pageshow', handleVisibility)
})
</script>
