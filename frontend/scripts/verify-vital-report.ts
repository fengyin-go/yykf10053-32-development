/* eslint-disable no-console */
// 离线验收脚本：esbuild 打包后在 Node 中跑，localStorage 用内存垫片模拟手机持久化。
// 覆盖需求：两次读数独立留存、半成品草稿、刷新/重进恢复、严重差异两条处理路径、
// 简报引用快照不可变、核对结果回写体征待办、待核项独立可办。
import assert from 'node:assert/strict'

import { listEntries, createEntry, saveVitalDraft, resumeVitalDraft, registerVitalRetest, runAction, citeVitalReading, listCitableVitals, confirmVitalCitation, keepInitialVitalCitation, requestVitalRecheck, completeVitalRecheck } from '@/api/local-service'
import { listRows } from '@/data/local-store'
import { parseFacts, parseReview, VITAL_FACTS_KEY } from '@/domain/vital-readings'
import { parseCitations } from '@/domain/report-citations'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`  ✓ ${name}`)
}

// ---------- 场景一：L61 演练 14:10 心率80 → 电话中断 → 14:15 复测95 ----------
console.log('场景一：L61 演练读数、中断复测与严重差异')

const created = createEntry('vital', {
  体征编号: 'VITA-L61',
  心率读数: '80',
  血氧浓度: '98',
  测量时间: '14:10',
  负责人: '医疗员甲',
  附注: 'L61 演练',
})
assert.equal(created.ok, true, created.message)
const l61Id = listRows('vital').find((r) => r['体征编号'] === 'VITA-L61')!.id

check('初次登记即写下第一次读数事实并保留 14:10/80/人员', () => {
  const row = listRows('vital').find((r) => Number(r.id) === Number(l61Id))!
  const facts = parseFacts(row)
  assert.equal(facts.length, 1)
  assert.equal(facts[0].heartRate, '80')
  assert.equal(facts[0].measuredAt, '14:10')
  assert.equal(facts[0].recorder, '医疗员甲')
  assert.equal(facts[0].source, 'initial')
})

// 模拟电话中断后恢复：另一人补报的新读数通过「登记复测」独立保存
const retest = registerVitalRetest(Number(l61Id), {
  心率读数: '95',
  血氧浓度: '98',
  测量时间: '14:15',
  负责人: '医疗员乙',
  附注: '电话返回后登记补报',
})
assert.equal(retest.ok, true, retest.message)

check('复测作为第二次独立事实留存，两次实测时间各自保留且初次值不被覆盖', () => {
  const row = listRows('vital').find((r) => Number(r.id) === Number(l61Id))!
  const facts = parseFacts(row)
  assert.equal(facts.length, 2)
  assert.equal(facts[0].heartRate, '80')
  assert.equal(facts[0].measuredAt, '14:10')
  assert.equal(facts[1].heartRate, '95')
  assert.equal(facts[1].measuredAt, '14:15')
  assert.equal(facts[1].source, 'retest')
  assert.equal(facts[1].recorder, '医疗员乙')
  // 行内采用依据仍是初次原输入
  assert.equal(row['心率读数'], '80')
  assert.equal(row['测量时间'], '14:10')
  // 两次事实编号独立
  assert.notEqual(facts[0].factId, facts[1].factId)
})

check('心率相差 15 达到严重差异阈值，自动转入复测核对并标记异常', () => {
  const row = listRows('vital').find((r) => Number(r.id) === Number(l61Id))!
  assert.equal(row.status, '复测核对')
  assert.equal(row.abnormal, true)
  const listed = listEntries('vital').items.find((r) => Number(r.id) === Number(l61Id))!
  assert.equal(listed['读数次数'], 2)
  assert.equal(listed['复测时间'], '14:15')
  assert.equal(listed['核对状态'], '严重差异待核对')
})

// ---------- 场景二：半成品草稿：刷新/重进后恢复，简报只列为待核 ----------
console.log('场景二：半成品草稿持久化与恢复')

const draft = saveVitalDraft({
  体征编号: 'VITA-HALF',
  心率读数: '',
  血氧浓度: '96',
  测量时间: '',
  负责人: '医疗员甲',
  附注: '录入被电话打断',
})
assert.equal(draft.ok, true, draft.message)
const draftId = listRows('vital').find((r) => r['体征编号'] === 'VITA-HALF')!.id

check('未办成的半条草稿持久化且状态为草稿，可被引用列表排除', () => {
  const row = listRows('vital').find((r) => Number(r.id) === Number(draftId))!
  assert.equal(row.status, '草稿')
  assert.equal(parseFacts(row).length, 1)
  assert.ok(!listCitableVitals().some((r) => Number(r.id) === Number(draftId)))
})

const citeDraft = citeVitalReading(1, Number(draftId), { 负责人: '简报员' })
check('简报不能采用半成品草稿，只能作为待核存在', () => {
  assert.equal(citeDraft.ok, false)
})

const resumed = resumeVitalDraft(Number(draftId), {
  体征编号: 'VITA-HALF',
  心率读数: '72',
  血氧浓度: '96',
  测量时间: '15:00',
  负责人: '医疗员甲',
  附注: '恢复补录完成',
})
assert.equal(resumed.ok, true, resumed.message)

check('按原编号恢复后转为待确认，第一次书写时刻保留', () => {
  const row = listRows('vital').find((r) => Number(r.id) === Number(draftId))!
  assert.equal(row.status, '待确认')
  const facts = parseFacts(row)
  assert.equal(facts.length, 1)
  assert.equal(facts[0].measuredAt, '15:00')
  assert.equal(facts[0].heartRate, '72')
})

check('恢复后的完整记录可被简报正常采用', () => {
  assert.ok(listCitableVitals().some((r) => Number(r.id) === Number(draftId)))
})

// ---------- 场景三：简报引用已受理未确认 → 联确认 → 回写体征 ----------
console.log('场景三：简报引用、联确认与回写')

const report = createEntry('report', {
  简报编号: 'REPO-L61',
  任务摘要: 'L61 演练出警',
  处置时长: '40分钟',
  伤亡概况: '无',
  负责人: '简报员丙',
  附注: '',
})
assert.equal(report.ok, true, report.message)
const reportId = listRows('report').find((r) => r['简报编号'] === 'REPO-L61')!.id

const cited = citeVitalReading(Number(reportId), Number(l61Id), { 负责人: '简报员丙', 附注: '第一次已受理' })
assert.equal(cited.ok, true, cited.message)

check('已受理引用处于待确认，快照采用第一次 14:10/80 且含两次原输入', () => {
  const row = listRows('report').find((r) => Number(r.id) === Number(reportId))!
  const citations = parseCitations(row)
  assert.equal(citations.length, 1)
  const c = citations[0]
  assert.equal(c.status, '待确认')
  assert.equal(c.fact.heartRate, '80')
  assert.equal(c.fact.measuredAt, '14:10')
  assert.equal(c.fact.recorder, '医疗员甲')
  assert.equal(c.facts.length, 2)
  assert.equal(c.severe, true)
  assert.deepEqual(c.severeReasons.length > 0, true)
  const listed = listEntries('report').items.find((r) => Number(r.id) === Number(reportId))!
  assert.equal(listed['体征引用数'], 1)
  assert.equal(listed['待核引用'], 1)
})

const confirmed = confirmVitalCitation(Number(reportId), parseCitations(listRows('report').find((r) => Number(r.id) === Number(reportId))!)[0].citationId, { 负责人: '简报员丙' })
assert.equal(confirmed.ok, true, confirmed.message)

check('联确认后引用固定，核对结果回写体征复测待办（按初次采用、已确认）', () => {
  const citation = parseCitations(listRows('report').find((r) => Number(r.id) === Number(reportId))!)[0]
  assert.equal(citation.status, '已确认')
  const vital = listRows('vital').find((r) => Number(r.id) === Number(l61Id))!
  assert.equal(vital.status, '已确认')
  assert.equal(vital.pending, false)
  const review = parseReview(vital)!
  assert.equal(review.resolution, 'adopt-initial')
  assert.equal(review.citationId, citation.citationId)
  assert.equal(review.decider, '简报员丙')
  const listed = listEntries('report').items.find((r) => Number(r.id) === Number(reportId))!
  assert.equal(listed['已确认引用'], 1)
  assert.equal(listed['待核引用'], 0)
})

// ---------- 场景四：严重差异的另一条路径——转重新核对，且快照随后续读数不变 ----------
console.log('场景四：转重新核对与引用不可变性')

const second = createEntry('vital', {
  体征编号: 'VITA-L62',
  心率读数: '80',
  血氧浓度: '99',
  测量时间: '14:10',
  负责人: '医疗员甲',
  附注: '',
})
assert.equal(second.ok, true, second.message)
const l62Id = listRows('vital').find((r) => r['体征编号'] === 'VITA-L62')!.id
const retest2 = registerVitalRetest(Number(l62Id), { 心率读数: '96', 血氧浓度: '99', 测量时间: '14:15', 负责人: '医疗员乙' })
assert.equal(retest2.ok, true, retest2.message)

const report2 = createEntry('report', {
  简报编号: 'REPO-L62',
  任务摘要: 'L62 演练出警',
  处置时长: '35分钟',
  伤亡概况: '无',
  负责人: '简报员丙',
  附注: '',
})
assert.equal(report2.ok, true, report2.message)
const report2Id = listRows('report').find((r) => r['简报编号'] === 'REPO-L62')!.id
const cited2 = citeVitalReading(Number(report2Id), Number(l62Id), { 负责人: '简报员丙' })
assert.equal(cited2.ok, true, cited2.message)
const citation2Id = parseCitations(listRows('report').find((r) => Number(r.id) === Number(report2Id))!)[0].citationId

// 手机恢复后又有新读数（第三次事实），引用快照不得改变
const retest3 = registerVitalRetest(Number(l62Id), { 心率读数: '102', 血氧浓度: '99', 测量时间: '14:25', 负责人: '医疗员丁' })
assert.equal(retest3.ok, true, retest3.message)

check('引用建立后再来新读数，已采用快照值/时间/人员不变', () => {
  const citation = parseCitations(listRows('report').find((r) => Number(r.id) === Number(report2Id))!)[0]
  assert.equal(citation.fact.heartRate, '80')
  assert.equal(citation.fact.measuredAt, '14:10')
  assert.equal(citation.facts.length, 2) // 快照停留在引用那一刻
  const vital = listRows('vital').find((r) => Number(r.id) === Number(l62Id))!
  assert.equal(parseFacts(vital).length, 3) // 源记录继续追加
})

const recheck = requestVitalRecheck(Number(report2Id), citation2Id, { 负责人: '指挥员戊' })
assert.equal(recheck.ok, true, recheck.message)

check('转重新核对：引用进入重新核对中、体征保持复测核对待办，两次报出值均保留', () => {
  const citation = parseCitations(listRows('report').find((r) => Number(r.id) === Number(report2Id))!)[0]
  assert.equal(citation.status, '重新核对中')
  const vital = listRows('vital').find((r) => Number(r.id) === Number(l62Id))!
  assert.equal(vital.status, '复测核对')
  assert.equal(vital.pending, true)
  const review = parseReview(vital)!
  assert.equal(review.resolution, 'recheck')
  assert.equal(parseFacts(vital)[0].heartRate, '80')
  assert.equal(parseFacts(vital)[1].heartRate, '96')
  const listed = listEntries('report').items.find((r) => Number(r.id) === Number(report2Id))!
  assert.equal(listed['待核引用'], 1)
})

const done = completeVitalRecheck(Number(report2Id), citation2Id, { 负责人: '指挥员戊' })
assert.equal(done.ok, true, done.message)

check('待核项可独立办结：重新核对完成后引用已确认、体征待办关闭且全部历史留痕', () => {
  const citation = parseCitations(listRows('report').find((r) => Number(r.id) === Number(report2Id))!)[0]
  assert.equal(citation.status, '已确认')
  assert.ok(citation.history.length >= 3)
  const vital = listRows('vital').find((r) => Number(r.id) === Number(l62Id))!
  assert.equal(vital.status, '已确认')
  assert.equal(parseReview(vital)!.resolution, 'recheck-done')
})

// ---------- 场景五：维持原读数路径（另起一组，避免与联确认冲突） ----------
console.log('场景五：严重差异下恢复原请求、维持原读数')

const third = createEntry('vital', { 体征编号: 'VITA-L63', 心率读数: '80', 血氧浓度: '97', 测量时间: '14:10', 负责人: '医疗员甲', 附注: '' })
assert.equal(third.ok, true, third.message)
const l63Id = listRows('vital').find((r) => r['体征编号'] === 'VITA-L63')!.id
const r3 = registerVitalRetest(Number(l63Id), { 心率读数: '94', 血氧浓度: '97', 测量时间: '14:15', 负责人: '医疗员乙' })
assert.equal(r3.ok, true, r3.message)
const report3 = createEntry('report', { 简报编号: 'REPO-L63', 任务摘要: 'L63', 处置时长: '20分钟', 伤亡概况: '无', 负责人: '简报员丙', 附注: '' })
assert.equal(report3.ok, true, report3.message)
const report3Id = listRows('report').find((r) => r['简报编号'] === 'REPO-L63')!.id
const c3 = citeVitalReading(Number(report3Id), Number(l63Id), { 负责人: '简报员丙' })
assert.equal(c3.ok, true, c3.message)
const c3Id = parseCitations(listRows('report').find((r) => Number(r.id) === Number(report3Id))!)[0].citationId
const kept = keepInitialVitalCitation(Number(report3Id), c3Id, { 负责人: '指挥员戊' })
assert.equal(kept.ok, true, kept.message)

check('维持原读数完成原引用：复测值只留痕不采用，体征按初次读数确认', () => {
  const citation = parseCitations(listRows('report').find((r) => Number(r.id) === Number(report3Id))!)[0]
  assert.equal(citation.status, '已确认')
  assert.equal(citation.fact.heartRate, '80')
  const vital = listRows('vital').find((r) => Number(r.id) === Number(l63Id))!
  assert.equal(vital.status, '已确认')
  assert.equal(parseReview(vital)!.resolution, 'adopt-initial')
  const facts = parseFacts(vital)
  assert.equal(facts.map((f) => f.heartRate).join(','), '80,94')
})

// ---------- 场景六：刷新/重进等价（重新从 localStorage 读取）后数据仍对得上 ----------
console.log('场景六：持久化等价刷新校验')

check('localStorage 中 JSON 事实与引用完整，重进后实测时间与采用依据可回查', () => {
  const raw = (globalThis as { __localStorage__: Map<string, string> }).__localStorage__.get('rescue-logger:entries')!
  const parsed = JSON.parse(raw) as Record<string, { [VITAL_FACTS_KEY]?: string }[]>
  const l61 = parsed.vital.find((r) => r['体征编号'] === 'VITA-L61')!
  const facts = JSON.parse(l61[VITAL_FACTS_KEY]!) as { measuredAt: string; heartRate: string }[]
  assert.deepEqual(facts.map((f) => `${f.measuredAt}:${f.heartRate}`), ['14:10:80', '14:15:95'])
  const reportRow = parsed.report.find((r) => r['简报编号'] === 'REPO-L61')!
  const citations = JSON.parse(reportRow['体征引用'] as string) as { fact: { measuredAt: string; heartRate: string } }[]
  assert.equal(citations[0].fact.measuredAt, '14:10')
  assert.equal(citations[0].fact.heartRate, '80')
})

check('通用动作状态机仍可用（提交确认/撤回）', () => {
  const generic = createEntry('mission', { 任务编号: 'MISS-T', 报警时间: '2026-12-06', 事故类型: '演练', 事发地点: '站内', 负责人: '甲', 附注: '' })
  assert.equal(generic.ok, true)
  const id = listRows('mission').find((r) => r['任务编号'] === 'MISS-T')!.id
  const acted = runAction('mission', Number(id), '提交确认')
  assert.equal(acted.ok, true)
  assert.equal(listRows('mission').find((r) => Number(r.id) === Number(id))!.status, '待确认')
})

check('播种的旧体征/简报（无 JSON 列）读取时自动增强，不报错且事实可回查', () => {
  const vitalList = listEntries('vital').items
  const seeded = vitalList.filter((r) => String(r['体征编号']).startsWith('VITA-000'))
  assert.ok(seeded.length >= 3)
  for (const row of seeded) {
    assert.equal(row['读数次数'], 1)
    assert.equal(row['复测时间'], '—')
    assert.ok(typeof row['核对状态'] === 'string')
  }
  const reportList = listEntries('report').items
  const seededReports = reportList.filter((r) => String(r['简报编号']).startsWith('REPO-000'))
  assert.ok(seededReports.length >= 3)
  for (const row of seededReports) {
    assert.equal(row['体征引用数'], 0)
    assert.equal(row['待核引用'], 0)
    assert.equal(row['已确认引用'], 0)
  }
})

check('非严重差异的复测不会触发复测核对，原状态保持', () => {
  const mild = createEntry('vital', { 体征编号: 'VITA-MILD', 心率读数: '80', 血氧浓度: '98', 测量时间: '16:00', 负责人: '医疗员甲', 附注: '' })
  assert.equal(mild.ok, true)
  const mildId = listRows('vital').find((r) => r['体征编号'] === 'VITA-MILD')!.id
  const mildRetest = registerVitalRetest(Number(mildId), { 心率读数: '85', 血氧浓度: '98', 测量时间: '16:10', 负责人: '医疗员乙' })
  assert.equal(mildRetest.ok, true)
  const row = listRows('vital').find((r) => Number(r.id) === Number(mildId))!
  assert.equal(row.status, '待确认')
  assert.equal(row.abnormal, false)
  assert.equal(parseFacts(row).length, 2)
})

console.log(`\n全部 ${passed} 项验收通过`)
