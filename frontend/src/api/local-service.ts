import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow, ModuleMeta, OverviewResult, PageResult } from '@/data/types'
import { domainFor } from '@/domain'
import {
  FACT_COUNT_FIELD,
  RETEST_TIME_FIELD,
  REVIEW_STATUS_FIELD,
  VITAL_FACTS_KEY,
  VITAL_REVIEW_KEY,
  buildInitialFact,
  buildRetestFact,
  ensureInitialFact,
  parseFacts,
  reviewStatusText,
  serializeFacts,
  serializeReview,
  severeDifference,
} from '@/domain/vital-readings'
import {
  CITATION_COUNT_FIELD,
  CONFIRMED_CITATION_FIELD,
  PENDING_CITATION_FIELD,
  REPORT_CITATIONS_KEY,
  appendEvent,
  buildCitation,
  citationSummary,
  parseCitations,
  serializeCitations,
  type ReportCitation,
} from '@/domain/report-citations'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

// 表单只编辑领域模块声明的业务字段；含 JSON/派生列的模块用 EDITABLE_FIELDS。
function editableFields(meta: ModuleMeta): string[] {
  const domain = domainFor(meta.key) as { EDITABLE_FIELDS?: string[] }
  return domain.EDITABLE_FIELDS ?? meta.fields
}

// 生命体征列表派生列：读数次数、最近复测时间、核对状态（不改动事实 JSON）。
function enrichVitalRow(row: EntryRow): EntryRow {
  const facts = parseFacts(row).length > 0 ? parseFacts(row) : ensureInitialFact(row)
  const retests = facts.filter((fact) => fact.source === 'retest')
  return {
    ...row,
    [FACT_COUNT_FIELD]: facts.length,
    [RETEST_TIME_FIELD]: retests.length > 0 ? retests[retests.length - 1].measuredAt || '—' : '—',
    [REVIEW_STATUS_FIELD]: reviewStatusText(row),
  }
}

// 出警简报列表派生列：引用总数、待核引用、已确认引用。
function enrichReportRow(row: EntryRow): EntryRow {
  const summary = citationSummary(row)
  return {
    ...row,
    [CITATION_COUNT_FIELD]: summary.total,
    [PENDING_CITATION_FIELD]: summary.pending,
    [CONFIRMED_CITATION_FIELD]: summary.confirmed,
  }
}

function enrichRow(key: string, row: EntryRow): EntryRow {
  if (key === 'vital') return enrichVitalRow(row)
  if (key === 'report') return enrichReportRow(row)
  return row
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters).map((row) => enrichRow(key, row))
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const fields = editableFields(meta)
  // 生命体征完整登记直接进入「待确认」；「草稿」状态只留给暂存的半成品。
  const initialStatus = key === 'vital' ? '待确认' : meta.statuses[0]
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: initialStatus,
    pending: initialStatus !== '已确认',
    abnormal: false,
  }
  // 生命体征登记成功即写下第一次读数事实（独立保留书写时刻）。
  if (key === 'vital') {
    entry[VITAL_FACTS_KEY] = serializeFacts([buildInitialFact(values)])
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

// ===== 生命体征：半成品草稿（未确认的半条记录也要持久化，刷新/重进仍在） =====

export function saveVitalDraft(values: Record<string, string>): ActionResult {
  const rows = listRows('vital')
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const fields = editableFields(moduleMeta('vital'))
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: '草稿',
    pending: true,
    abnormal: false,
    [VITAL_FACTS_KEY]: serializeFacts([buildInitialFact(values)]),
  }
  saveRows('vital', [...rows, entry])
  return { ok: true, message: '半条草稿已暂存，简报中仅列为待核，可在恢复后继续办理' }
}

export function resumeVitalDraft(id: number, values: Record<string, string>): ActionResult {
  const rows = listRows('vital')
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) return { ok: false, message: `没有找到编号为 ${id} 的体征` }
  const target = rows[index]
  if (String(target.status) !== '草稿') {
    return { ok: false, message: '只有草稿状态的半成品可以恢复补录' }
  }
  const missing = domainFor('vital').validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  // 原编号继续办：保留第一次书写时刻，只更新表单字段与初次事实原输入。
  const facts = parseFacts(target)
  const recordedAt = facts[0]?.recordedAt ?? new Date().toISOString()
  const updated: EntryRow = {
    ...target,
    ...Object.fromEntries(
      editableFields(moduleMeta('vital')).map((field) => [field, values[field]?.trim() ?? '']),
    ),
    status: '待确认',
    pending: true,
    abnormal: false,
    [VITAL_FACTS_KEY]: serializeFacts([buildInitialFact(values, recordedAt)]),
  }
  const next = [...rows]
  next[index] = updated
  saveRows('vital', next)
  return { ok: true, message: `已按原编号 ${id} 恢复补录，初次读数事实保留原书写时刻，当前状态「待确认」` }
}

// ===== 生命体征：登记复测（中断恢复后看到另一人补报的新读数，独立保留第二次测量） =====

export function registerVitalRetest(id: number, input: Record<string, string>): ActionResult {
  const rows = listRows('vital')
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) return { ok: false, message: `没有找到编号为 ${id} 的体征` }
  const target = rows[index]
  if (String(target.status) === '已撤回') {
    return { ok: false, message: '已撤回的体征不能再登记复测' }
  }
  if (String(target.status) === '草稿') {
    return { ok: false, message: '半成品草稿需先恢复补录为待确认记录，才能登记复测' }
  }
  const required = ['心率读数', '血氧浓度', '测量时间']
  const missing = required.filter((field) => !input[field]?.trim())
  if (missing.length) return { ok: false, message: `复测缺少必填字段：${missing.join('、')}` }

  const facts = parseFacts(target).length > 0 ? parseFacts(target) : ensureInitialFact(target)
  const retest = buildRetestFact(String(target['体征编号'] ?? ''), facts.length + 1, input)
  const nextFacts = [...facts, retest]
  const first = nextFacts.find((fact) => fact.source === 'initial') ?? nextFacts[0]
  const diff = first ? severeDifference(first, retest) : { severe: false, reasons: [] }

  const updated: EntryRow = {
    ...target,
    // 复测值进入独立事实，不覆盖行内第一次采用依据（心率/血氧/测量时间保持初次原输入）；
    // 复测时间等派生列由 enrichVitalRow 读取时计算，原始行只追加事实 JSON。
    [VITAL_FACTS_KEY]: serializeFacts(nextFacts),
    status: diff.severe ? '复测核对' : target.status,
    pending: true,
    abnormal: diff.severe ? true : target.abnormal,
  }
  const next = [...rows]
  next[index] = updated
  saveRows('vital', next)
  return diff.severe
    ? {
        ok: true,
        message: `复测已登记并独立留存（${retest.measuredAt}）。检测到严重差异：${diff.reasons.join('；')}，已转入「复测核对」待办，可恢复原请求完成原读数引用或转重新核对`,
      }
    : { ok: true, message: `复测已登记并独立留存（${retest.measuredAt}），两次测量时间各自保留` }
}

// ===== 出警简报：引用体征读数（快照采用点，后续新读数不能改变已采用记录） =====

export function citeVitalReading(reportId: number, vitalId: number, input: Record<string, string>): ActionResult {
  const reportRows = listRows('report')
  const reportIndex = reportRows.findIndex((row) => Number(row.id) === reportId)
  if (reportIndex < 0) return { ok: false, message: `没有找到编号为 ${reportId} 的简报` }
  if (String(reportRows[reportIndex].status) === '已撤回') {
    return { ok: false, message: '已撤回的简报不能再办理体征引用' }
  }
  const vitalRows = listRows('vital')
  const vitalRow = vitalRows.find((row) => Number(row.id) === vitalId)
  if (!vitalRow) return { ok: false, message: `没有找到编号为 ${vitalId} 的体征` }
  if (String(vitalRow.status) === '草稿') {
    return { ok: false, message: '半成品草稿只列为待核，不能被简报采用' }
  }
  if (String(vitalRow.status) === '已撤回') {
    return { ok: false, message: '已撤回的体征不能被简报引用' }
  }
  const facts = parseFacts(vitalRow).length > 0 ? parseFacts(vitalRow) : ensureInitialFact(vitalRow)
  if (facts.length === 0 || !facts[0]) {
    return { ok: false, message: '该体征没有可引用的读数事实' }
  }
  const report = reportRows[reportIndex]
  const citations = parseCitations(report)
  if (citations.some((item) => item.vitalId === vitalId)) {
    return { ok: false, message: '该体征读数已在本简报引用，不能重复引用' }
  }
  const citation = buildCitation(
    String(report['简报编号'] ?? ''),
    citations.length + 1,
    { ...vitalRow, [VITAL_FACTS_KEY]: serializeFacts(facts) },
    { reporter: input['负责人']?.trim() || String(report['负责人'] ?? '简报员'), note: input['附注'] ?? '' },
  )
  const nextCitations = [...citations, citation]
  const updated: EntryRow = { ...report, [REPORT_CITATIONS_KEY]: serializeCitations(nextCitations) }
  const nextReports = [...reportRows]
  nextReports[reportIndex] = updated
  saveRows('report', nextReports)
  return {
    ok: true,
    message: `已受理引用 ${citation.citationId}：采用第一次测量申请（${facts[0].measuredAt}，心率 ${facts[0].heartRate}），本次引用尚未确认`,
  }
}

/** 供简报引用选择器使用：只列出可采用的体征（半成品仅待核、已撤回不可采用）。 */
export function listCitableVitals(): EntryRow[] {
  return listRows('vital')
    .filter((row) => String(row.status) !== '草稿' && String(row.status) !== '已撤回')
    .map((row) => enrichVitalRow(row))
}

type CitationFound = { found: true; reportIndex: number; citationIndex: number; citation: ReportCitation }
type CitationMiss = { found: false; message: string }

function findCitation(
  reportRows: EntryRow[],
  reportId: number,
  citationId: string,
): CitationFound | CitationMiss {
  const reportIndex = reportRows.findIndex((row) => Number(row.id) === reportId)
  if (reportIndex < 0) return { found: false, message: `没有找到编号为 ${reportId} 的简报` }
  const citations = parseCitations(reportRows[reportIndex])
  const citationIndex = citations.findIndex((item) => item.citationId === citationId)
  if (citationIndex < 0) return { found: false, message: `简报中没有引用 ${citationId}` }
  return { found: true, reportIndex, citationIndex, citation: citations[citationIndex] }
}

function saveCitationList(reportRows: EntryRow[], reportIndex: number, citations: ReportCitation[]): void {
  const nextReports = [...reportRows]
  nextReports[reportIndex] = {
    ...reportRows[reportIndex],
    [REPORT_CITATIONS_KEY]: serializeCitations(citations),
  }
  saveRows('report', nextReports)
}

function updateVitalReview(vitalId: number, review: {
  resolution: 'adopt-initial' | 'recheck' | 'recheck-done'
  citationId: string
  decider: string
  note: string
  status: string
  pending: boolean
  abnormal: boolean
}): ActionResult {
  const vitalRows = listRows('vital')
  const index = vitalRows.findIndex((row) => Number(row.id) === vitalId)
  if (index < 0) return { ok: false, message: `没有找到编号为 ${vitalId} 的体征` }
  const target = vitalRows[index]
  const updated: EntryRow = {
    ...target,
    status: review.status,
    pending: review.pending,
    abnormal: review.abnormal,
    [VITAL_REVIEW_KEY]: serializeReview({
      resolution: review.resolution,
      citationId: review.citationId,
      decidedAt: new Date().toISOString(),
      decider: review.decider,
      note: review.note,
    }),
  }
  const next = [...vitalRows]
  next[index] = updated
  saveRows('vital', next)
  return { ok: true, message: '核对结果已回写到体征复测待办' }
}

// 联确认本次采用点：已受理但未确认的引用，确认后回写体征并固定采用记录。
export function confirmVitalCitation(reportId: number, citationId: string, input: Record<string, string>): ActionResult {
  const reportRows = listRows('report')
  const found = findCitation(reportRows, reportId, citationId)
  if (!found.found) return { ok: false, message: found.message }
  const { reportIndex, citationIndex } = found
  const citations = parseCitations(reportRows[reportIndex])
  const citation = citations[citationIndex]
  if (citation.status !== '待确认') {
    return { ok: false, message: `引用当前为「${citation.status}」，只有待确认引用可以联确认` }
  }
  const actor = input['负责人']?.trim() || citation.reporter
  const nextCitation: ReportCitation = {
    ...citation,
    status: '已确认',
    history: [
      ...citation.history,
      appendEvent(citation, '联确认采用点', actor, `确认采用 ${citation.fact.factId}，值/时间/人员以引用快照为准`),
    ],
  }
  const nextList = [...citations]
  nextList[citationIndex] = nextCitation
  saveCitationList(reportRows, reportIndex, nextList)
  const review = updateVitalReview(citation.vitalId, {
    resolution: 'adopt-initial',
    citationId,
    decider: actor,
    note: `简报联确认，按初次读数采用（${citation.fact.measuredAt}，心率 ${citation.fact.heartRate}）`,
    status: '已确认',
    pending: false,
    abnormal: false,
  })
  return { ok: true, message: `引用 ${citationId} 已联确认；${review.message}；两次原输入仍可在简报回查` }
}

// 严重差异处理一：恢复原请求，完成原读数引用（此前报出的值、时间、人员全部保留）。
export function keepInitialVitalCitation(reportId: number, citationId: string, input: Record<string, string>): ActionResult {
  const reportRows = listRows('report')
  const found = findCitation(reportRows, reportId, citationId)
  if (!found.found) return { ok: false, message: found.message }
  const { reportIndex, citationIndex } = found
  const citations = parseCitations(reportRows[reportIndex])
  const citation = citations[citationIndex]
  if (citation.status !== '待确认') {
    return { ok: false, message: `引用当前为「${citation.status}」，待确认状态下才能维持原读数` }
  }
  const actor = input['负责人']?.trim() || citation.reporter
  const nextCitation: ReportCitation = {
    ...citation,
    status: '已确认',
    history: [
      ...citation.history,
      appendEvent(citation, '维持原读数', actor, '严重差异下恢复原请求，完成原读数引用；复测事实与初次事实均保留'),
    ],
  }
  const nextList = [...citations]
  nextList[citationIndex] = nextCitation
  saveCitationList(reportRows, reportIndex, nextList)
  const review = updateVitalReview(citation.vitalId, {
    resolution: 'adopt-initial',
    citationId,
    decider: actor,
    note: '严重差异核对后维持初次读数，原读数引用完成，复测值仅留痕不采用',
    status: '已确认',
    pending: false,
    abnormal: false,
  })
  return { ok: true, message: `已维持原读数并完成引用 ${citationId}；${review.message}` }
}

// 严重差异处理二：转为重新核对（此前报出的值、时间、人员保留，待办下次可独立办）。
export function requestVitalRecheck(reportId: number, citationId: string, input: Record<string, string>): ActionResult {
  const reportRows = listRows('report')
  const found = findCitation(reportRows, reportId, citationId)
  if (!found.found) return { ok: false, message: found.message }
  const { reportIndex, citationIndex } = found
  const citations = parseCitations(reportRows[reportIndex])
  const citation = citations[citationIndex]
  if (citation.status !== '待确认') {
    return { ok: false, message: `引用当前为「${citation.status}」，待确认状态下才能转重新核对` }
  }
  const actor = input['负责人']?.trim() || citation.reporter
  const nextCitation: ReportCitation = {
    ...citation,
    status: '重新核对中',
    history: [
      ...citation.history,
      appendEvent(citation, '转重新核对', actor, '引用快照与两次原输入保留，体征复测待办保持可独立办理'),
    ],
  }
  const nextList = [...citations]
  nextList[citationIndex] = nextCitation
  saveCitationList(reportRows, reportIndex, nextList)
  const review = updateVitalReview(citation.vitalId, {
    resolution: 'recheck',
    citationId,
    decider: actor,
    note: '简报要求重新核对差异，初次与复测报出值均保留',
    status: '复测核对',
    pending: true,
    abnormal: true,
  })
  return { ok: true, message: `引用 ${citationId} 已转重新核对；${review.message}` }
}

// 重新核对办理完成：关闭待办，引用与全部事实留痕不变。
export function completeVitalRecheck(reportId: number, citationId: string, input: Record<string, string>): ActionResult {
  const reportRows = listRows('report')
  const found = findCitation(reportRows, reportId, citationId)
  if (!found.found) return { ok: false, message: found.message }
  const { reportIndex, citationIndex } = found
  const citations = parseCitations(reportRows[reportIndex])
  const citation = citations[citationIndex]
  if (citation.status !== '重新核对中') {
    return { ok: false, message: `引用当前为「${citation.status}」，只有重新核对中的引用可以办结` }
  }
  const actor = input['负责人']?.trim() || citation.reporter
  const nextCitation: ReportCitation = {
    ...citation,
    status: '已确认',
    history: [
      ...citation.history,
      appendEvent(citation, '重新核对办结', actor, '重新核对完成，采用记录与两次原输入继续可回查'),
    ],
  }
  const nextList = [...citations]
  nextList[citationIndex] = nextCitation
  saveCitationList(reportRows, reportIndex, nextList)
  const review = updateVitalReview(citation.vitalId, {
    resolution: 'recheck-done',
    citationId,
    decider: actor,
    note: '重新核对已办结，体征复测待办关闭',
    status: '已确认',
    pending: false,
    abnormal: false,
  })
  return { ok: true, message: `引用 ${citationId} 的重新核对已办结；${review.message}` }
}

export function runAction(key: string, id: number, action: string): ActionResult {
  const meta = moduleMeta(key)
  // 由专属服务函数承载的复合动作，不在通用状态机里直接流转。
  const specialActions = ['登记复测', '恢复半条草稿', '引用体征读数']
  if (specialActions.includes(action)) {
    return { ok: false, message: `「${action}」请使用页面上的对应入口办理` }
  }
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters).map((item) => enrichRow(key, item))) {
    lines.push([row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `\uFEFF${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}
