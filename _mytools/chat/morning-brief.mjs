#!/usr/bin/env node
// 隔夜挂单提醒：美股当时行情 + 买卖挂单距离（按最近收盘价）。
// 挂单配置复用 watch-holdings.mjs 的 SELL_TARGETS / BUY_PLAN。

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isTradingDay } from './market-calendar.mjs'

// 休市日（含节假日）不发隔夜挂单提醒。
if (!isTradingDay()) process.exit(0)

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

/** 行情接口开盘前可能把现价报到 0；此时退回昨收，避免把 0 当分母。 */
function quotePrice(d, code) {
  const unit = 10 ** decimals(code)
  for (const [field, source] of [['f2', 'live'], ['f18', 'prevClose']]) {
    const raw = Number(d?.[field])
    if (Number.isFinite(raw) && raw > 0) return { price: raw / unit, source }
  }
  return null
}

const beijingTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
const [beijingHour, beijingMinute] = beijingTime.split(':').map(Number)
const beijingMinutes = beijingHour * 60 + beijingMinute
const inTrading = (beijingMinutes >= 9 * 60 + 15 && beijingMinutes <= 11 * 60 + 30) || (beijingMinutes >= 13 * 60 && beijingMinutes <= 15 * 60)

function priceLabel(quote) {
  if (quote.source === 'prevClose') return `参考昨收${quote.price}`
  if (inTrading) return `现${quote.price}`
  return beijingMinutes < 9 * 60 + 15 ? `昨收${quote.price}` : `收盘${quote.price}`
}

const codes = [...new Set([...Object.keys(SELL_TARGETS), ...Object.keys(BUY_PLAN)])]
if (!codes.length) {
  console.error('没有配置买卖挂单')
  process.exit(1)
}

const ids = [...codes.map(secid), '100.DJIA', '100.NDX', '100.SPX']
const url =
  'https://push2.eastmoney.com/api/qt/ulist.np/get?secids=' + ids.join(',') +
  '&fields=f2,f3,f12,f14,f18&fltt=1'

/** 东财美股指数代码 → 腾讯代码与简报里使用的 f12。 */
const US_SYMBOLS = {
  '100.DJIA': ['usDJI', 'DJIA'],
  '100.NDX': ['usIXIC', 'NDX'],
  '100.SPX': ['usINX', 'SPX'],
}

/** 东财接口被重置时改用腾讯行情，并换算成同一套 f2/f3/f12/f14/f18 字段。 */
async function fetchTencentQuotes() {
  const symbols = []
  for (const id of ids) {
    if (US_SYMBOLS[id]) {
      symbols.push(US_SYMBOLS[id][0])
      continue
    }
    const [market, code] = id.split('.')
    if (market === '1') symbols.push(`sh${code}`)
    else if (market === '0') symbols.push(`sz${code}`)
  }
  const response = await fetch('https://qt.gtimg.cn/q=' + symbols.join(','), { signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw new Error(`腾讯行情接口 ${response.status}`)
  const text = new TextDecoder('gbk').decode(new Uint8Array(await response.arrayBuffer()))
  const usBySymbol = Object.fromEntries(
    Object.values(US_SYMBOLS).map(([symbol, code]) => [symbol, code]),
  )
  const diff = []
  for (const line of text.split('\n')) {
    const match = line.match(/^v_([A-Za-z0-9]+)="([^"]*)"/)
    if (!match) continue
    const f = match[2].split('~')
    if (f.length < 35) continue
    const symbol = match[1]
    const code = usBySymbol[symbol] ?? symbol.slice(2)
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
  return diff
}

async function fetchQuotes() {
  try {
    const response = await fetch(url, {
      headers: { Referer: 'https://quote.eastmoney.com/' },
      signal: AbortSignal.timeout(4000),
    })
    if (!response.ok) throw new Error(`行情接口 ${response.status}`)
    const json = await response.json()
    if (!json?.data?.diff?.length) throw new Error('行情接口没有返回数据')
    return json.data.diff
  } catch {
    return await fetchTencentQuotes()
  }
}

const diff = await fetchQuotes()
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
const lines = [`${date.slice(5).replace('-', '/')} 隔夜挂单提醒`, '']
lines.push(`美股（当时行情）${us.length ? us.join(' ') : '无数据'}`)
lines.push('')

const sells = []
for (const [code, target] of Object.entries(SELL_TARGETS)) {
  const d = byCode.get(code)
  const quote = quotePrice(d, code)
  if (!d || !quote) continue
  const gap = (target / quote.price - 1) * 100
  sells.push({ name: d.f14, quote, target, gap })
}
sells.sort((a, b) => a.gap - b.gap)
lines.push('卖点：')
if (sells.length) {
  for (const s of sells) {
    const gapText = s.gap <= 0 ? '已到' : `差${s.gap.toFixed(1)}%`
    lines.push(`${s.name} ${s.target} ${priceLabel(s.quote)} ${gapText}`)
  }
} else lines.push('暂无有效行情')
lines.push('')

const buys = []
for (const [code, plan] of Object.entries(BUY_PLAN)) {
  const d = byCode.get(code)
  const quote = quotePrice(d, code)
  if (!d || !quote) continue
  for (const tier of plan.tiers ?? []) {
    const gap = (quote.price / tier.price - 1) * 100
    buys.push({ name: d.f14, quote, tier: tier.price, gap, amount: tier.amount })
  }
}
buys.sort((a, b) => a.gap - b.gap)
if (Object.keys(BUY_PLAN).length) {
  lines.push('买点：')
  if (buys.length) {
    for (const b of buys) {
      const gapText = b.gap <= 0 ? '已到' : `差${b.gap.toFixed(1)}%`
      const amountText = Number.isFinite(b.amount) && b.amount > 0 ? ` 补${b.amount / 10000}万` : ''
      lines.push(`${b.name} ${b.tier} ${priceLabel(b.quote)} ${gapText}${amountText}`)
    }
  } else lines.push('暂无有效行情')
}

console.log(lines.join('\n'))
