import type { EntryRow } from '@/data/types'
import { CITATION_COUNT_FIELD, CONFIRMED_CITATION_FIELD, PENDING_CITATION_FIELD } from './report-citations'

export const MODULE = 'report'
export const ENTITY = '简报'
export const NAME = '出警简报'
export const OPERATION_TERM = "简报确认"
// 体征引用的原输入与快照放在 JSON 列，表格展示派生统计列。
export const FIELDS = [
  "简报编号",
  "任务摘要",
  "处置时长",
  "伤亡概况",
  CITATION_COUNT_FIELD,
  PENDING_CITATION_FIELD,
  CONFIRMED_CITATION_FIELD,
  "负责人",
  "附注",
]
export const EDITABLE_FIELDS = ["简报编号", "任务摘要", "处置时长", "伤亡概况", "负责人", "附注"]
export const REQUIRED_FIELDS = ["简报编号", "任务摘要", "处置时长"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"简报确认": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
