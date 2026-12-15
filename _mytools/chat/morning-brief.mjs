#!/usr/bin/env node
// 早盘前提醒：昨晚美股收盘 + 当前买卖挂单距离。
// 挂单配置复用 watch-holdings.mjs 的 SELL_TARGETS / BUY_PLAN。

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = path.dirname(fileURLToPath(import.meta.url))
const src = fs.readFileSync(path.join(dir, 'watch-holdings.mjs'), 'utf8')

function parseObj(re) {
  const m = src.match(re)
  if (!m) return null
  try {
    return Function(`"use strict"; return (${m[1]})`)()
  } catch {
    return null
  }
}

const SELL_TARGETS = parseObj(/^const SELL_TARGETS = (\{[^\n]*\})/m) ?? {}
const BUY_PLAN = parseObj(/^const BUY_PLAN = (\{[\s\S]*?\n\})/m) ?? {}

const decimals = (code) => (/^(5|15|16|50|51|56|58)/.test(code) ? 3 : 2)
const secid = (code) => (/^(6|5|9)/.test(code) ? `1.${code}` : `0.${code}`)

const codes = [...new Set([...Object.keys(SELL_TARGETS), ...Object.keys(BUY_PLAN)])]
if (!codes.length) {
  console.error('没有配置买卖挂单')
  process.exit(1)
}

const ids = [...codes.map(secid), '100.DJIA', '100.NDX', '100.SPX']
const url =
  'http://push2.eastmoney.com/api/qt/ulist.np/get?secids=' + ids.join(',') +
  '&fields=f2,f3,f12,f14,f18&fltt=1'
const json = await (await fetch(url, { headers: { Referer: 'http://quote.eastmoney.com/' } })).json()
const diff = json?.data?.diff ?? []
const byCode = new Map(diff.map((d) => [String(d.f12), d]))

const us = [['DJIA', '道指'], ['NDX', '纳指'], ['SPX', '标普']]
  .map(([code, label]) => {
    const d = byCode.get(code)
    if (!d || !Number.isFinite(Number(d.f3))) return null
    const pct = Number(d.f3) / 100
    return `${label} ${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`
  })
  .filter(Boolean)

const date = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })
const lines = [`${date.slice(5).replace('-', '/')} 早盘提醒`, '']
lines.push(`美股（昨晚收盘）${us.length ? us.join(' ') : '无数据'}`)
lines.push('')

const sells = []
for (const [code, target] of Object.entries(SELL_TARGETS)) {
  const d = byCode.get(code)
  if (!d || !Number.isFinite(Number(d.f2))) continue
  const price = Number(d.f2) / 10 ** decimals(code)
  const gap = (target / price - 1) * 100
  sells.push({ name: d.f14, price, target, gap })
}
sells.sort((a, b) => a.gap - b.gap)
lines.push('卖点：')
for (const s of sells) {
  const gapText = s.gap <= 0 ? '已到' : `差${s.gap.toFixed(1)}%`
  lines.push(`${s.name} ${s.target} 现${s.price} ${gapText}`)
}
lines.push('')

const buys = []
for (const [code, plan] of Object.entries(BUY_PLAN)) {
  const d = byCode.get(code)
  if (!d || !Number.isFinite(Number(d.f2))) continue
  const price = Number(d.f2) / 10 ** decimals(code)
  for (const tier of plan.tiers ?? []) {
    const gap = (price / tier.price - 1) * 100
    buys.push({ name: d.f14, price, tier: tier.price, gap, amount: tier.amount })
  }
}
buys.sort((a, b) => a.gap - b.gap)
lines.push('买点：')
for (const b of buys) {
  const gapText = b.gap <= 0 ? '已到' : `差${b.gap.toFixed(1)}%`
  lines.push(`${b.name} ${b.tier} 现${b.price} ${gapText} 补${b.amount / 10000}万`)
}

console.log(lines.join('\n'))
