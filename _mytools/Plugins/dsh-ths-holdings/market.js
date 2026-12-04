/**
 * The A-share session calendar behind the P&L strip.
 *
 * Trading hours are read on the exchange's clock (Asia/Shanghai), so a machine
 * set to another time zone reports the same open state. A day trades when it is
 * a weekday the holiday list does not name; the quote feed's own timestamp is
 * the holiday signal the route applies on top, because only a request can see
 * the feed.
 * @module dsh-ths-holdings/market
 */

/** The exchange clock every window is read in. */
export const MARKET_TIME_ZONE = 'Asia/Shanghai'

/**
 * The windows the strip is live in: both continuous-trading sessions, each
 * ending a few minutes past the exchange's own close so the feed's last print
 * is included.
 */
export const DEFAULT_MARKET_SESSIONS = ['09:30-11:35', '13:00-15:05']

/** Asia/Shanghai is a fixed UTC+8 offset: no mainland zone has used daylight saving since 1991. */
const MARKET_OFFSET_MINUTES = 8 * 60

/** Minutes in one day; `24:00` closes a window at the day's end. */
const MINUTES_PER_DAY = 24 * 60

/** How far ahead the next session start is looked for. */
const MAX_SCAN_DAYS = 60

/** `HH:MM-HH:MM`, with `24:00` accepted as the end of the day. */
const SESSION_PATTERN = /^([0-2]\d):([0-5]\d)-([0-2]\d):([0-5]\d)$/

/** The formatter behind {@link exchangeClock}; building one per call is needless work per poll. */
let clockFormatter

/**
 * `MM:MM` for a minute of the day, with `24:00` for the day's end.
 * @param {number} minutes - minutes since midnight.
 * @returns {string} the `HH:MM` text.
 */
function hhmm(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

/**
 * Parse the configured session strings.
 *
 * An entry that is not `HH:MM-HH:MM` with its start before its end is reported
 * instead of dropped quietly: a typo would otherwise hide the figure with no
 * visible cause.
 * @param {ReadonlyArray<string>} values - the configured windows.
 * @returns {{windows: ReadonlyArray<{start: number, end: number, text: string}>, rejected: ReadonlyArray<string>}} the windows in day order, plus the entries that were refused.
 */
export function parseMarketSessions(values) {
  const windows = []
  const rejected = []
  for (const value of values) {
    const match = typeof value === 'string' ? SESSION_PATTERN.exec(value.trim()) : null
    if (match === null) {
      rejected.push(String(value))
      continue
    }
    const start = Number(match[1]) * 60 + Number(match[2])
    const end = Number(match[3]) * 60 + Number(match[4])
    // A window that ends where it starts, or past midnight, is not a session.
    if (start >= end || start >= MINUTES_PER_DAY || end > MINUTES_PER_DAY) {
      rejected.push(String(value))
      continue
    }
    windows.push({ start, end, text: `${hhmm(start)}-${hhmm(end)}` })
  }
  windows.sort((a, b) => a.start - b.start)
  return { windows, rejected }
}

/**
 * The exchange's wall clock at one instant.
 * @param {Date} now - the instant to read.
 * @returns {{dateKey: string, minutes: number}} the exchange-local `YYYY-MM-DD` and minutes since midnight.
 */
export function exchangeClock(now) {
  clockFormatter ??= new Intl.DateTimeFormat('en-CA', {
    timeZone: MARKET_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const fields = {}
  for (const part of clockFormatter.formatToParts(now)) fields[part.type] = part.value
  return {
    dateKey: `${fields.year}-${fields.month}-${fields.day}`,
    minutes: Number(fields.hour) * 60 + Number(fields.minute),
  }
}

/**
 * The weekday of one exchange date, Sunday is 0.
 * @param {string} dateKey - the `YYYY-MM-DD` exchange date.
 * @returns {number} the weekday index.
 */
function weekdayOf(dateKey) {
  return new Date(`${dateKey}T00:00:00Z`).getUTCDay()
}

/**
 * Shift one exchange date by whole days.
 * @param {string} dateKey - the `YYYY-MM-DD` exchange date.
 * @param {number} days - days to add.
 * @returns {string} the shifted `YYYY-MM-DD` date.
 */
function addDays(dateKey, days) {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

/**
 * Whether one exchange date is a trading day.
 * @param {string} dateKey - the `YYYY-MM-DD` exchange date.
 * @param {ReadonlySet<string>} holidays - dates the exchange stays shut.
 * @returns {boolean} true when the date trades a regular session.
 */
function isTradingDay(dateKey, holidays) {
  const weekday = weekdayOf(dateKey)
  return weekday !== 0 && weekday !== 6 && !holidays.has(dateKey)
}

/**
 * The epoch instant of one exchange date and minute of the day.
 * @param {string} dateKey - the `YYYY-MM-DD` exchange date.
 * @param {number} minutes - minutes since exchange midnight.
 * @returns {number} epoch milliseconds.
 */
function marketEpoch(dateKey, minutes) {
  const [year, month, day] = dateKey.split('-').map(Number)
  return Date.UTC(year, month - 1, day) + (minutes - MARKET_OFFSET_MINUTES) * 60_000
}

/**
 * The next session start after the given clock reading: later the same day when
 * a window is still ahead, otherwise the first window of the next trading day.
 * @param {{dateKey: string, minutes: number}} clock - the exchange clock.
 * @param {ReadonlyArray<{start: number, end: number}>} windows - the session windows.
 * @param {ReadonlySet<string>} holidays - dates the exchange stays shut.
 * @returns {number} epoch milliseconds of the next open.
 */
function nextSessionStart(clock, windows, holidays) {
  if (isTradingDay(clock.dateKey, holidays)) {
    const later = windows.find(window => window.start > clock.minutes)
    if (later !== undefined) return marketEpoch(clock.dateKey, later.start)
  }
  for (let offset = 1; offset <= MAX_SCAN_DAYS; offset += 1) {
    const dateKey = addDays(clock.dateKey, offset)
    if (isTradingDay(dateKey, holidays)) return marketEpoch(dateKey, windows[0].start)
  }
  return marketEpoch(addDays(clock.dateKey, 1), windows[0].start)
}

/**
 * Where the exchange clock stands, and when the answer next changes.
 *
 * `phase` names the closed interval the instant falls into, so a caller can say
 * why the strip is quiet: `open`, `preopen` (before the first window), `lunch`
 * (between windows), `closed` (after the last), `weekend`, or `holiday`.
 * `nextOpenAt` is always defined; while a session is active it names the start
 * after that session.
 * @param {Date} now - the instant to read.
 * @param {{sessions: ReadonlyArray<{start: number, end: number, text: string}>, holidays?: ReadonlySet<string>}} options - the session windows and the holiday list.
 * @returns {{open: boolean, phase: string, dateKey: string, minutes: number, session?: {start: number, end: number, text: string}, msUntilSessionEnd?: number, nextOpenAt: number, msUntilNextOpen: number}} the market state.
 */
export function marketState(now, options) {
  const clock = exchangeClock(now)
  const windows = options.sessions
  const holidays = options.holidays ?? new Set()
  const nextOpenAt = windows.length === 0
    ? now.getTime() + MINUTES_PER_DAY * 60_000
    : nextSessionStart(clock, windows, holidays)
  const state = {
    open: false,
    phase: 'closed',
    dateKey: clock.dateKey,
    minutes: clock.minutes,
    nextOpenAt,
    msUntilNextOpen: nextOpenAt - now.getTime(),
  }
  if (windows.length > 0) {
    const active = windows.find(window => clock.minutes >= window.start && clock.minutes < window.end)
    if (active !== undefined && isTradingDay(clock.dateKey, holidays)) {
      return {
        ...state,
        open: true,
        phase: 'open',
        session: active,
        msUntilSessionEnd: (active.end - clock.minutes) * 60_000,
      }
    }
  }
  if (weekdayOf(clock.dateKey) === 0 || weekdayOf(clock.dateKey) === 6) return { ...state, phase: 'weekend' }
  if (holidays.has(clock.dateKey)) return { ...state, phase: 'holiday' }
  if (windows.length === 0) return state
  if (clock.minutes < windows[0].start) return { ...state, phase: 'preopen' }
  if (clock.minutes >= windows[windows.length - 1].end) return state
  return { ...state, phase: 'lunch' }
}
