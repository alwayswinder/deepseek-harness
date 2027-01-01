#!/usr/bin/env node
// 持仓盯盘：按固定格式输出盘中快照或收盘小结。
//
// 用法：
//   node watch-holdings.mjs            盘中：大盘、涨前四、跌前四、特殊关注
//   node watch-holdings.mjs --summary  收盘：全部持仓当日表现与浮盈
//   node watch-holdings.mjs --force    跳过「与上次相同就不输出」的判断
//
// 数据源：东财批量行情，持仓来自 dsh-ths-holdings 的快照文件。

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isTradingDay } from './market-calendar.mjs'

const SUMMARY = process.argv.includes('--summary')
const FORCE = process.argv.includes('--force')

// 周末和节假日休市日不输出；定时任务只按周一到周五触发，需在这里排除休市日。
if (!isTradingDay()) process.exit(0)

/** 需要单独点名关注的标的（代码）。 */
const SPECIAL = new Set(['000538', '600941', '513330', '000895', '159915', '513530', '515180'])
/** 已挂或准备挂的卖单目标价：代码 → 价格。关注行显示距成交的差距。 */
const SELL_TARGETS = { '000538': 60.68, '600941': 108.6, '513330': 0.345, '000895': 28.47, '159915': 2.449, '513530': 1.58, '515180': 1.467 }
/** 持仓之外要盯的标的：代码、名称、东财 secid、价格小数位。 */
const EXTRA = []
/** 分批买入关注计划。tiers 为固定档位，amount（元）可省略；stepPct 表示按持仓成本每跌 N% 自动生成一档。 */
const BUY_PLAN = {
  '561580': { tiers: [{ price: 1.299 }] },
  '512890': { tiers: [{ price: 1.245 }] },
}
/** 大盘指数：secid → 简称。 */
const INDEXES = [
  ['1.000001', '上证'],
  ['0.399001', '深成'],
  ['0.399006', '创业板'],
]
const TOP_N = 4
/** 买卖关注进入「关注」行的最大价差（%）。 */
const WATCH_GAP_PCT = 2

const dshHome = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')

function positionsPath() {
  const loc = join(dshHome, 'ths-holdings.location.json')
  if (existsSync(loc)) {
    const parsed = JSON.parse(readFileSync(loc, 'utf8'))
    if (parsed.positionsFile) return parsed.positionsFile
  }
  return join(dshHome, 'temp-space', 'holdings', 'positions.json')
}

function secid(code) {
  return /^(6|5|9)/.test(code) ? `1.${code}` : `0.${code}`
}

function decimals(code) {
  return /^(5|15|16|50|51|56|58)/.test(code) ? 3 : 2
}

function sign(value, digits = 2) {
  const text = value.toFixed(digits)
  return value > 0 ? `+${text}` : text
}

const file = positionsPath()
if (!existsSync(file)) {
  console.error(`持仓文件不存在：${file}`)
  process.exit(1)
}
const snapshot = JSON.parse(readFileSync(file, 'utf8'))
const positions = (snapshot.positions ?? []).filter((p) => p.code && p.qty > 0)

const requestedIds = [
  ...positions.map((p) => secid(p.code)),
  ...INDEXES.map((i) => i[0]),
  ...EXTRA.map((e) => e.secid),
]
const url =
  'https://push2.eastmoney.com/api/qt/ulist.np/get?secids=' +
  requestedIds.join(',') +
  '&fields=f2,f3,f12,f14,f18&fltt=1'

/** 东财接口被重置时改用腾讯行情，并换算成同一套 f2/f3/f12/f14/f18 字段。 */
async function fetchTencentQuotes(ids) {
  const symbols = ids
    .map((id) => {
      const [market, code] = id.split('.')
      return market === '1' ? `sh${code}` : market === '0' ? `sz${code}` : null
    })
    .filter(Boolean)
  const response = await fetch('https://qt.gtimg.cn/q=' + symbols.join(','), { signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw new Error(`腾讯行情接口 ${response.status}`)
  const text = new TextDecoder('gbk').decode(new Uint8Array(await response.arrayBuffer()))
  const diff = []
  for (const line of text.split('\n')) {
    const match = line.match(/^v_([a-z]{2}\d{6})="([^"]*)"/)
    if (!match) continue
    const f = match[2].split('~')
    if (f.length < 35) continue
    const code = match[1].slice(2)
    const unit = 10 ** decimals(code)
    const price = Number(f[3])
    const pct = Number(f[32])
    const prevClose = Number(f[4])
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(pct)) continue
    diff.push({
      f12: code,
      f14: f[1],
      f2: Math.round(price * unit),
      f3: Math.round(pct * 100),
      f18: Number.isFinite(prevClose) && prevClose > 0 ? Math.round(prevClose * unit) : undefined,
    })
  }
  if (!diff.length) throw new Error('腾讯行情接口没有返回有效行情')
  return { diff }
}

async function fetchQuotes() {
  try {
    const resp = await fetch(url, {
      headers: { Referer: 'https://quote.eastmoney.com/' },
      signal: AbortSignal.timeout(4000),
    })
    if (!resp.ok) throw new Error(`行情接口 ${resp.status}`)
    const data = (await resp.json()).data
    if (!data?.diff?.length) throw new Error('行情接口没有返回数据')
    return data
  } catch {
    return await fetchTencentQuotes(requestedIds)
  }
}

const data = await fetchQuotes()
const byCode = new Map((data?.diff ?? []).map((d) => [String(d.f12), d]))

const rows = []
for (const p of positions) {
  const d = byCode.get(p.code)
  if (!d || !Number.isFinite(Number(d.f2)) || Number(d.f2) <= 0) continue
  const price = Number(d.f2) / 10 ** decimals(p.code)
  const unit = 10 ** decimals(p.code)
  rows.push({
    code: p.code,
    name: p.name ?? p.code,
    price,
    chgPct: Number(d.f3) / 100,
    prevClose: Number.isFinite(Number(d.f18)) && Number(d.f18) > 0 ? Number(d.f18) / unit : price,
    cost: Number(p.cost) || 0,
    qty: p.qty,
  })
}

const indexes = INDEXES.map(([id, label]) => {
  const d = byCode.get(id.split('.')[1])
  return { label, chgPct: d && Number.isFinite(d.f3) ? Number(d.f3) / 100 : null }
}).filter((i) => i.chgPct !== null)

/** 持仓之外的关注标的：只报价格与涨跌，没有成本。 */
const extras = []
for (const e of EXTRA) {
  const d = byCode.get(e.code)
  if (!d || !Number.isFinite(Number(d.f2)) || Number(d.f2) <= 0) continue
  extras.push({
    code: e.code,
    name: e.name,
    price: Number(d.f2) / 10 ** e.decimals,
    chgPct: Number(d.f3) / 100,
    cost: 0,
    qty: 0,
  })
}

const totalValue = rows.reduce((s, r) => s + r.price * r.qty, 0)
const totalPnl = rows.reduce((s, r) => s + (r.price - r.cost) * r.qty, 0)
const todayPnl = rows.reduce((s, r) => s + (r.price - r.prevClose) * r.qty, 0)

function yuan(value) {
  const rounded = Math.round(value)
  const text = Math.abs(rounded).toLocaleString('zh-CN')
  return `${rounded < 0 ? '-' : '+'}${text} 元`
}

if (SUMMARY) {
  const sorted = [...rows].sort((a, b) => a.chgPct - b.chgPct)
  const lines = [
    `收盘｜今日 ${yuan(todayPnl)}，持仓 ${(totalValue / 10000).toFixed(2)}万，浮盈 ${(totalPnl / 10000).toFixed(2)}万`,
  ]
  const down = sorted.filter((r) => r.chgPct < 0)
  const up = sorted.filter((r) => r.chgPct > 0).reverse()
  if (down.length) lines.push('跌 ' + down.map((r) => `${r.name} ${sign(r.chgPct)}%`).join('，'))
  if (up.length) lines.push('涨 ' + up.map((r) => `${r.name} ${sign(r.chgPct)}%`).join('，'))
  console.log(lines.join('\n'))
  process.exit(0)
}

const sorted = [...rows].sort((a, b) => b.chgPct - a.chgPct)
const best = sorted.slice(0, TOP_N)
const worst = sorted.slice(-TOP_N).reverse()

const lines = []
lines.push(`今日 ${yuan(todayPnl)}`)
if (best.length) {
  lines.push('涨 ' + best.map((r) => `${r.name} ${sign(r.chgPct)}%`).join(' '))
}
if (worst.length) {
  lines.push('跌 ' + worst.map((r) => `${r.name} ${sign(r.chgPct)}%`).join(' '))
}
if (indexes.length) {
  lines.push('大盘 ' + indexes.map((i) => `${i.label} ${sign(i.chgPct)}%`).join(' '))
}

// 分批计划的每个固定档位；也允许按持仓成本每跌 stepPct 自动生成。
function buyTiers(row, plan) {
  if (plan.tiers) return plan.tiers
  if (!plan.stepPct || !Number.isFinite(row.cost) || row.cost <= 0) return []
  const out = []
  for (let i = 1; i <= (plan.count ?? 6); i++) {
    const price = Number((row.cost * (1 - (plan.stepPct * i) / 100)).toFixed(3))
    out.push({ price, amount: plan.amount })
  }
  return out
}

const watch = rows
  .filter((r) => SPECIAL.has(r.code))
  .map((r) => {
    const target = SELL_TARGETS[r.code]
    return {
      r,
      target,
      gapPct: Number.isFinite(target) ? (target / r.price - 1) * 100 : null,
    }
  })
  .filter((w) => w.gapPct !== null && w.gapPct <= WATCH_GAP_PCT)
for (const w of watch) {
  const r = w.r
  const pnl = r.cost > 0 ? ` 浮盈 ${((r.price / r.cost - 1) * 100).toFixed(1)}%` : ''
  const gapText = w.gapPct <= 0 ? '已到' : `差${w.gapPct.toFixed(1)}%`
  lines.push(`关注 ${r.name} ${r.price} ${sign(r.chgPct)}%${pnl} 卖${w.target} ${gapText}`)
}

// 买点也进“关注”：距任一触发价 WATCH_GAP_PCT 以内的档位每轮都显示，不做一次性隐藏。
for (const [code, plan] of Object.entries(BUY_PLAN)) {
  const row = rows.find((r) => r.code === code)
  if (!row) continue
  for (const tier of buyTiers(row, plan)) {
    const gapPct = (row.price / tier.price - 1) * 100
    if (gapPct > WATCH_GAP_PCT) continue
    const pnl = row.cost > 0 ? ` 浮盈 ${((row.price / row.cost - 1) * 100).toFixed(1)}%` : ''
    const gapText = gapPct <= 0 ? '已到' : `差${gapPct.toFixed(1)}%`
    const amountText = Number.isFinite(tier.amount) && tier.amount > 0 ? ` 可补${tier.amount / 10000}万` : ''
    lines.push(`关注 ${row.name} ${row.price} ${sign(row.chgPct)}%${pnl} 买${tier.price} ${gapText}${amountText}`)
  }
}

// 与上次输出比对，没变化就不重复推
const stateFile = join(dshHome, 'chat-watch-state.json')
let prev = null
if (existsSync(stateFile)) {
  try {
    prev = JSON.parse(readFileSync(stateFile, 'utf8'))
  } catch (error) {
    // 状态文件损坏：照常输出
    prev = null
  }
}

// 与上次相比，对今日盈亏贡献变化最大的一支（按金额，变化不足 200 元不列）
if (prev?.chg) {
  const deltas = rows
    .filter((r) => Number.isFinite(prev.chg[r.code]))
    .map((r) => ({
      name: r.name,
      money: ((r.chgPct - prev.chg[r.code]) / 100) * r.prevClose * r.qty,
    }))
    .sort((a, b) => Math.abs(b.money) - Math.abs(a.money))
  const mover = deltas[0]
  if (mover && Math.abs(mover.money) >= 200) {
    lines.push(`变动 ${mover.name} ${yuan(mover.money)}`)
  }
}

const body = lines.join('\n')
if (!FORCE && prev?.body === body) process.exit(0)

const clock = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
console.log(`${clock}\n${body}`)
writeFileSync(
  stateFile,
  JSON.stringify({
    body,
    at: new Date().toISOString(),
    chg: Object.fromEntries(rows.map((r) => [r.code, r.chgPct])),
  }),
  'utf8',
)
