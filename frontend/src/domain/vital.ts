import type { EntryRow } from '@/data/types'
import { FACT_COUNT_FIELD, RETEST_TIME_FIELD, REVIEW_STATUS_FIELD } from './vital-readings'

export const MODULE = 'vital'
export const ENTITY = '体征'
export const NAME = '生命体征'
export const OPERATION_TERM = "体征确认"
// 基础列保持不变；派生列用于在表格里回查两次读数事实与复测待办。
export const FIELDS = [
  "体征编号",
  "心率读数",
  "血氧浓度",
  "测量时间",
  "负责人",
  FACT_COUNT_FIELD,
  RETEST_TIME_FIELD,
  REVIEW_STATUS_FIELD,
  "附注",
]
// 登记/恢复表单可编辑的业务字段（派生列与 JSON 列不进表单）
export const EDITABLE_FIELDS = ["体征编号", "心率读数", "血氧浓度", "测量时间", "负责人", "附注"]
export const REQUIRED_FIELDS = ["体征编号", "心率读数", "血氧浓度"]
// 新增「复测核对」：收到严重差异后，原请求在该状态下可完成原读数引用或转重新核对。
export const STATUS_ORDER = ["草稿", "待确认", "复测核对", "已确认", "已撤回"]
// 通用动作仍由 local-service 统一落盘；复测登记/差异处理走独立服务函数。
export const ACTION_RULES: Record<string, string> = {
  "体征确认": "已确认",
  "提交确认": "待确认",
  "撤回记录": "已撤回",
}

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
