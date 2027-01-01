// A股交易日判断：周末 + 交易所公告的节假日休市日。
// 2027 年休市安排来源：上交所上证函〔2026〕4229号、深交所深证会〔2026〕492号（2026-12-23）。
// 每年 12 月交易所发布下一年安排后，更新 WEEKDAY_CLOSURES；只列落在周一至周五的休市日，周末由 getUTCDay 判断。

/** 2027 年落在工作日的休市日（YYYY-MM-DD，北京时间）。 */
const WEEKDAY_CLOSURES = new Set([
  '2027-01-01', // 元旦
  '2027-02-05', '2027-02-08', '2027-02-09', '2027-02-10', '2027-02-11', '2027-02-12', // 春节
  '2027-04-05', // 清明
  '2027-05-03', '2027-05-04', '2027-05-05', // 劳动节
  '2027-06-09', // 端午
  '2027-09-15', // 中秋
  '2027-10-01', '2027-10-04', '2027-10-05', '2027-10-06', '2027-10-07', // 国庆
])

/** 北京时间的日期键 YYYY-MM-DD。 */
export function beijingDate(date = new Date()) {
  return date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })
}

/** 给定时刻（默认现在）在北京时间是否为A股交易日。 */
export function isTradingDay(date = new Date()) {
  const day = beijingDate(date)
  if (WEEKDAY_CLOSURES.has(day)) return false
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  return weekday !== 0 && weekday !== 6
}
