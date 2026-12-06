import type { EntryRow } from '@/data/types'

// 生命体征的两次实际测量以「书写事实」为单位独立留存：
// 事实只追加、不改写；任何后续核对、复测、简报引用都不得覆盖先前报出的值、时间与人员。

export type VitalFactSource = 'initial' | 'retest'

export interface VitalFact {
  /** 读数事实编号，同一体征下稳定，例如 VITA-0009#读数1 */
  factId: string
  /** initial=初次抄录，retest=中断恢复后登记的复测 */
  source: VitalFactSource
  /** 心率读数（原输入） */
  heartRate: string
  /** 血氧浓度（原输入） */
  oxygen: string
  /** 实测时间（原输入，如 14:10），两次测量各自留存 */
  measuredAt: string
  /** 书写/测量人员（医疗员、补报人等角色原输入） */
  recorder: string
  /** 系统登记时间戳，中断恢复后仍保留第一次书写时刻 */
  recordedAt: string
  /** 来源说明 */
  note: string
}

export type VitalResolution = 'none' | 'adopt-initial' | 'recheck' | 'recheck-done'

export interface VitalReview {
  /** 核对结论，由简报联确认/差异处理回写到体征复测待办 */
  resolution: VitalResolution
  /** 对应的简报引用编号，留痕可回查 */
  citationId: string
  decidedAt: string
  decider: string
  note: string
}

/** 行内持久化两次读数事实的 JSON 列（不进 meta.fields，表格不展示原文） */
export const VITAL_FACTS_KEY = '读数事实'
/** 行内持久化核对回写的 JSON 列 */
export const VITAL_REVIEW_KEY = '核对回写'
/** 派生展示列 */
export const FACT_COUNT_FIELD = '读数次数'
export const RETEST_TIME_FIELD = '复测时间'
export const REVIEW_STATUS_FIELD = '核对状态'

/** 严重差异阈值：心率相差 ≥10 次/分，或血氧相差 ≥5 个百分点 */
export const HEART_RATE_GAP = 10
export const OXYGEN_GAP = 5

export function parseNumber(value: string): number | null {
  if (value === undefined || value === null) return null
  const matched = String(value).match(/-?\d+(\.\d+)?/)
  if (!matched) return null
  return Number(matched[0])
}

export function severeDifference(
  first: VitalFact,
  second: VitalFact,
): { severe: boolean; reasons: string[] } {
  const reasons: string[] = []
  const hr1 = parseNumber(first.heartRate)
  const hr2 = parseNumber(second.heartRate)
  if (hr1 !== null && hr2 !== null) {
    const gap = Math.abs(hr1 - hr2)
    if (gap >= HEART_RATE_GAP) {
      reasons.push(`心率相差 ${gap} 次/分，达到严重差异阈值 ${HEART_RATE_GAP} 次/分`)
    }
  } else if (first.heartRate.trim() !== second.heartRate.trim()) {
    reasons.push('心率读数无法数值比对且两次原文不一致')
  }
  const o1 = parseNumber(first.oxygen)
  const o2 = parseNumber(second.oxygen)
  if (o1 !== null && o2 !== null) {
    const gap = Math.abs(o1 - o2)
    if (gap >= OXYGEN_GAP) {
      reasons.push(`血氧相差 ${gap} 个百分点，达到严重差异阈值 ${OXYGEN_GAP} 个百分点`)
    }
  } else if (first.oxygen.trim() !== second.oxygen.trim()) {
    reasons.push('血氧浓度无法数值比对且两次原文不一致')
  }
  return { severe: reasons.length > 0, reasons }
}

function safeParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || raw.trim() === '') return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function parseFacts(row: Pick<EntryRow, string> | Record<string, unknown>): VitalFact[] {
  const facts = safeParse<VitalFact[]>(row[VITAL_FACTS_KEY] as string, [])
  return Array.isArray(facts) ? facts : []
}

export function serializeFacts(facts: VitalFact[]): string {
  return JSON.stringify(facts)
}

export function parseReview(row: Record<string, unknown>): VitalReview | null {
  return safeParse<VitalReview | null>(row[VITAL_REVIEW_KEY] as string, null)
}

export function serializeReview(review: VitalReview): string {
  return JSON.stringify(review)
}

function factIdOf(code: string, ordinal: number): string {
  return `${code || '未编号'}#读数${ordinal}`
}

/** 以登记/恢复表单的原输入构造初次读数事实（半成品草稿也会留下书写痕迹）。 */
export function buildInitialFact(
  values: Record<string, string>,
  recordedAt = new Date().toISOString(),
): VitalFact {
  return {
    factId: factIdOf(values['体征编号'] ?? '', 1),
    source: 'initial',
    heartRate: values['心率读数']?.trim() ?? '',
    oxygen: values['血氧浓度']?.trim() ?? '',
    measuredAt: values['测量时间']?.trim() ?? '',
    recorder: values['负责人']?.trim() ?? '',
    recordedAt,
    note: '初次抄录',
  }
}

/** 追加一次复测事实；ordinal 由既有事实数推导，保证两次测量各自独立编号。 */
export function buildRetestFact(
  code: string,
  ordinal: number,
  input: Record<string, string>,
  recordedAt = new Date().toISOString(),
): VitalFact {
  return {
    factId: factIdOf(code, ordinal),
    source: 'retest',
    heartRate: input['心率读数']?.trim() ?? '',
    oxygen: input['血氧浓度']?.trim() ?? '',
    measuredAt: input['测量时间']?.trim() ?? '',
    recorder: input['负责人']?.trim() ?? '',
    recordedAt,
    note: input['附注']?.trim() || '中断恢复后复测补报',
  }
}

/** 旧数据/草稿没有事实 JSON 时，按行内标准字段补出初次事实，不改写任何已存事实。 */
export function ensureInitialFact(row: EntryRow): VitalFact[] {
  const existing = parseFacts(row)
  if (existing.length > 0) return existing
  const initial = buildInitialFact(
    {
      体征编号: String(row['体征编号'] ?? ''),
      心率读数: String(row['心率读数'] ?? ''),
      血氧浓度: String(row['血氧浓度'] ?? ''),
      测量时间: String(row['测量时间'] ?? ''),
      负责人: String(row['负责人'] ?? ''),
    },
    new Date().toISOString(),
  )
  return [initial]
}

/** 核对状态展示文案，供列表与简报面板共用。 */
export function reviewStatusText(row: EntryRow): string {
  const review = parseReview(row)
  if (review?.resolution === 'adopt-initial') return '已按初次读数采用'
  if (review?.resolution === 'recheck') return '已转重新核对'
  if (review?.resolution === 'recheck-done') return '重新核对已完成'
  if (String(row.status) === '复测核对') return '严重差异待核对'
  if (String(row.status) === '草稿') return '半成品待核'
  return '—'
}
