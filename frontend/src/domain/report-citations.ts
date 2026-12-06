import type { EntryRow } from '@/data/types'
import { parseFacts, reviewStatusText, severeDifference, type VitalFact, type VitalReview } from './vital-readings'

// 出警简报对体征读数的引用：引用即对当时读数事实的快照，
// 之后再有新复测也不能改动已报出的值、时间、人员与角色，保证「简报采用记录可回查」。

export type ReportCitationStatus = '待确认' | '已确认' | '重新核对中' | '已撤回'

export interface ReportCitationEvent {
  at: string
  action: string
  actor: string
  note: string
}

export interface ReportCitation {
  /** 简报内引用编号，例如 REPO-0004#引用1 */
  citationId: string
  /** 被引用的体征记录 id 与业务编号 */
  vitalId: number
  vitalCode: string
  /** 引用发生时采用的读数事实快照（不可变） */
  fact: VitalFact
  /** 引用时该体征全部书写事实的快照，用于回查两次原输入 */
  facts: VitalFact[]
  /** 引用时的核对结论快照 */
  reviewSnapshot: VitalReview | null
  /** 引用发生时是否已存在严重差异 */
  severe: boolean
  severeReasons: string[]
  /** 引用提交人（简报员）与时间 */
  reporter: string
  createdAt: string
  /** 状态：已受理但未确认的引用保持「待确认」，差异处理只追加事件不改快照 */
  status: ReportCitationStatus
  /** 事件留痕：受理、联确认、维持原读数、转重新核对等 */
  history: ReportCitationEvent[]
  note: string
}

/** 行内持久化引用清单的 JSON 列 */
export const REPORT_CITATIONS_KEY = '体征引用'
/** 派生展示列 */
export const CITATION_COUNT_FIELD = '体征引用数'
export const PENDING_CITATION_FIELD = '待核引用'
export const CONFIRMED_CITATION_FIELD = '已确认引用'

function safeParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || raw.trim() === '') return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function parseCitations(row: Record<string, unknown>): ReportCitation[] {
  const list = safeParse<ReportCitation[]>(row[REPORT_CITATIONS_KEY] as string, [])
  return Array.isArray(list) ? list : []
}

export function serializeCitations(list: ReportCitation[]): string {
  return JSON.stringify(list)
}

function citationIdOf(reportCode: string, ordinal: number): string {
  return `${reportCode || '未编号'}#引用${ordinal}`
}

export interface CitationInput {
  reporter: string
  note?: string
}

/** 以当前体征记录构造一条引用：快照当时的全部读数事实与核对结论。 */
export function buildCitation(
  reportCode: string,
  ordinal: number,
  vitalRow: EntryRow,
  input: CitationInput,
  now = new Date().toISOString(),
): ReportCitation {
  const facts = parseFacts(vitalRow)
  const fact = facts[0]
  const later = facts.slice(1)
  const diff = fact && later.length > 0 ? severeDifference(fact, later[later.length - 1]) : { severe: false, reasons: [] }
  const review = reviewSnapshotOf(vitalRow)
  const citation: ReportCitation = {
    citationId: citationIdOf(reportCode, ordinal),
    vitalId: Number(vitalRow.id),
    vitalCode: String(vitalRow['体征编号'] ?? ''),
    fact: fact,
    facts,
    reviewSnapshot: review,
    severe: diff.severe,
    severeReasons: diff.reasons,
    reporter: input.reporter.trim(),
    createdAt: now,
    status: '待确认',
    history: [
      {
        at: now,
        action: '简报受理引用',
        actor: input.reporter.trim(),
        note: `采用第一次已受理的测量申请：${fact ? fact.factId : '无读数事实'}，本次引用尚未确认`,
      },
    ],
    note: input.note?.trim() ?? '',
  }
  return citation
}

function reviewSnapshotOf(vitalRow: EntryRow): VitalReview | null {
  const raw = vitalRow['核对回写']
  if (typeof raw !== 'string' || raw.trim() === '') return null
  try {
    return JSON.parse(raw) as VitalReview
  } catch {
    return null
  }
}

export function appendEvent(
  citation: ReportCitation,
  action: string,
  actor: string,
  note: string,
  now = new Date().toISOString(),
): ReportCitationEvent {
  return { at: now, action, actor: actor.trim(), note }
}

/** 简报统计派生列：待核引用包含待确认与重新核对中的引用，下一次可独立办。 */
export function citationSummary(row: Record<string, unknown>): { total: number; pending: number; confirmed: number } {
  const list = parseCitations(row)
  return {
    total: list.length,
    pending: list.filter((item) => item.status === '待确认' || item.status === '重新核对中').length,
    confirmed: list.filter((item) => item.status === '已确认').length,
  }
}

export function reviewLabelOf(row: EntryRow): string {
  return reviewStatusText(row)
}
