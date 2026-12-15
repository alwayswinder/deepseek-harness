# deepseek-usage

English | [中文](README.zh.md)

Out-of-tree DeepSeek Harness plugin: a **usage card** on the settings page
(Plugins → 插件配置). Each configured account reports according to its `kind`:

- **`balance`** — a prepaid wallet. The card shows today's spend, metered locally
  from the token usage DSH already records on `assistant/message` session events
  and priced with the account's configured rates (account currency per 1M
  tokens), plus the account's total balance, refreshed every `refreshSeconds`.
  `balanceVia` (default `auto`) picks the balance source: the official endpoint
  (`GET {balanceBaseUrl}/user/balance`) when an API key is stored for the account,
  and otherwise the **Platform wallet this application is signed in to** — the
  figure the account page shows, read through the harness account service, which
  needs no API key at all. `api` or `platform` pins one source.
- **`quota`** — a subscription. The card shows the usage windows its vendor
  console meters: the 5-hour, weekly and monthly windows, each with the used
  share, the money behind it, and when it resets. A subscription has no wallet,
  so this kind has no balance row and no price factor.

The composer strip reports **one** account: the one that bills the LLM route the
current conversation is driving. Each account lists the route ids it owns in
`providers`, so switching models between providers switches the strip's figures
instead of adding a second set. A route no account claims is not metered at all,
and a host that has not seen a request yet has no route and lists every account.

The strip lives on the composer's bottom dock row beneath the input card. It
starts at the card's left edge beside the centered statistics while the
composer is wide enough, and takes its own line above them when it is narrower.
A blank new-session hero has no strip.

With the stock holdings plugin (`dsh-ths-holdings`) loaded, the same strip opens
with one unlabelled today's-P&L amount taken from its `/api/stock-pnl`. Outside
the A-share sessions (09:30–11:35 and 13:00–15:05 on trading days) the host
answers `market_open: false`, and the cell is left out rather than holding a
figure from before the close; the wait between checks comes from the host's
`poll_ms`, which is much longer than the 20 s used while the market is open.

## How it works

- **Host half** (`index.js`, plain ESM): resolves each account's credential
  through the harness credentials service, fetches balance or quota readings,
  folds session token usage into a per-account per-local-day ledger persisted at
  `$DSH_HOME/storages/deepseek-usage-meter.json`, tracks the freshest route each
  non-subagent conversation requested, and publishes a debounced snapshot into
  the `deepseek-usage` Config's live `metrics` field.
- **Browser half** (`client.js`): a hand-built lazy-CJS factory bundle
  registered via `window.__ModuleLoader__.load`. The card reads the
  `deepseek-usage` form through `ctx.configForms` and renders its `metrics`
  field; the standard configuration mirror delivers Host publishes with no
  custom RPC. The composer strip registers in `conversation.composer.dock` and
  injects a small stylesheet that positions it from the dock's stable data
  attributes.

No harness package is modified. The plugin lives outside the package tree, so
upstream updates and builds are unaffected. To remove it:
`dsh plugin --profile web remove @local/dsh-deepseek-usage`.

## Installing

```sh
# from anywhere; resolves the package as a file dependency into the web profile
dsh plugin --profile web add file:<repo>/_mytools/Plugins/deepseek-usage
```

Then restart `dsh web` (the bundle row activates at boot; the browser must load
the new client bundle) and open Settings → Plugins → 插件配置.
`_mytools/build/start-dsh.bat` runs this registration itself and also refreshes the
profile's installed copy, so a launch through that script needs no manual step
and picks up later edits to this directory.

Desktop keeps its own profile (`$DSH_HOME/profiles/desktop`) and refuses
`dsh plugin --profile desktop`: install the bundle there once per machine from
the application's **Plugins → Add plugin** dialog with the absolute path of
this directory. The host half resolves `@deepseek-ai/schemastery` from the
plugin's own directory, which `_mytools/build/ensure-plugin-modules.bat` supplies;
every build and start script runs it.

## Configuration

Edit `cordis.patch.yml` in this directory (or override the `deepseek-usage` row
in `$DSH_HOME/profiles/<profile>/cordis.patch.yml`):

```yaml
- id: deepseek-usage
  name: '@local/dsh-deepseek-usage'
  config:
    refreshSeconds: 30
    accounts:
      <account-id>:
        id: <account-id>
        label: 显示名
        # balance (default): prepaid wallet plus the local daily ledger.
        # quota: the vendor console's own usage meters.
        kind: balance
        # The route ids that bill this account; a session on any of them is
        # priced into this entry, and a route listed nowhere is not metered.
        providers: [<route-id>, <another-route-id>]
        balanceBaseUrl: ''            # '' disables the balance endpoint
        credential: <credential ref name>
        # auto (default): the endpoint above when a key is stored for this account,
        # otherwise the Platform login this app holds. api / platform pin one source.
        balanceVia: auto
        currency: CNY
        defaultRate: { input: 1, cacheHit: 0.02, output: 4 }
        # optional per-model override, keyed by the route model id:
        # rates: { 'deepseek-v4-flash': { input: 1, cacheHit: 0.02, output: 4 } }
        # optional peak-hours rule; omit the block for one flat price:
        # peak:
        #   timezone: Asia/Shanghai     # windows are that provider's own clock
        #   multiplier: 2
        #   windows: ['09:00-12:00', '14:00-18:00']
        #   weekdaysOnly: true
        # optional self-calibration against this account's own balance delta:
        # calibration:
        #   enabled: true
        #   alpha: 0.3            # share of each observed ratio folded in
        #   minObserved: 0.25     # ignore observations below this spend
        #   minFactor: 0.2        # accepted ratio band; outside it is rejected
        #   maxFactor: 5
      <quota-account-id>:
        id: <quota-account-id>
        label: 显示名
        kind: quota
        providers: [<route-id>]
        credential: <credential ref name>
        currency: USD
        quota:
          # The endpoint that answers this subscription's meters.
          baseUrl: 'https://<vendor>/zen/go/v1/usage'
          # Optional: only a console endpoint scoped to one workspace needs its
          # id; a usage endpoint answers from the key alone.
          # orgId: '<org-id>'
```

Each settlement takes its route from the `assistant/message` event's own
`message.source` (provider and model), so per-model `rates` price the model that
actually produced the message; the folded `request/header` supplies the fallback
for events that carry no source.

Shipping defaults:

| account | kind | providers | source | credential |
|---|---|---|---|---|
| deepseek-official | `balance` | `deepseek-official`, `deepseek-account` | `https://api.deepseek.com`, else the Platform login | `DEEPSEEK_API_KEY` |
| opencode-go | `quota` | `opencode-go` | `https://opencode.ai/zen/go/v1/usage` | `OPENCODE_GO_API_KEY` |

The OpenCode Go usage endpoint reports a percentage per window — `rolling` (5
hours), `weekly` and `monthly` — together with each window's reset instant, and
the card shows those. A subscription publishes only the used share, not the
money behind it. The endpoint answers from the API key alone, so no `orgId` is
set; a console endpoint scoped to one workspace still accepts one.

## Pricing notes

Rates are the provider's published prices in the account currency per 1M
tokens. Token counts are disjoint (`inputTokens` = uncached input; cache
read/write separate), and billed input = uncached input + cache write; the cost
formula prices cache reads at the cache-hit rate.

The shipped DeepSeek rates are the Flash price list in force since 2026-09-10
12:00 Beijing time: cache hit ¥0.02, cache miss ¥1, output ¥4 per 1M tokens
off-peak, doubled inside the published peak windows (weekdays 09:00–12:00 and
14:00–18:00 Beijing time). The beta route `deepseek-v4.1-flash-expires-on-0910`
bills on the same Flash list and carries the same rates. Checked against the
account's own balance delta on 2026-09-10, these rates reproduce the day's
charge within a few percent; the previously shipped list (1.58 / 0.05 / 4.75)
was DeepSeek's superseded pricing and overstated spend by about 1.5x.

### Self-calibration

Displayed amounts carry a per-account **price factor**. While the balance
endpoint answers, each refresh compares the settled day delta with the same
day's metered cost at list prices; an accepted ratio moves the factor by
`calibration.alpha` (the first observation seeds it, and ratios outside
`minFactor`/`maxFactor`, or observations below `minObserved` on either side, are
ignored). The ledger keeps metering at list prices, so the comparison always
weighs two independent quantities. A provider price change therefore reaches
every displayed spend amount, and the card shows the factor, without editing this directory; set
`calibration.enabled: false` to pin the configured rates exactly.

Two limits follow from what is observable:

- The factor assumes the balance delta belongs to this machine's requests. An
  account shared with other machines or tools shows their spend in the delta
  too, which inflates the factor (`maxFactor` bounds the damage).
- The day's metered tokens carry no model or peak split once aggregated, so the
  observation yields one scalar for the whole account, and an account without a
  balance endpoint keeps factor 1.

These remain estimates — adjust `defaultRate`/`rates` to each account's real
billing — and note that:

- A changed price table re-prices the current day's already-metered tokens on
  the next load (aggregated tokens carry no model or peak split, so the
  account's flat `defaultRate` prices them); earlier days keep what they cost
  under the table in force then.
- Local metering covers only requests that flowed through this DSH instance.
- The official balance settles a few minutes behind the requests that produced
  it, so the balance delta trails the locally metered figure briefly.
- `assistant/attempt` settlements (an aborted or errored stream that still
  reported usage) are not metered.
- The official endpoint needs its key stored as the `DEEPSEEK_API_KEY`
  credential (e.g. via the Models page or `$DSH_HOME/.credentials.yaml`). The Platform
  source needs no key, but it is only as good as this application's own sign-in: signed
  out, the card says so rather than showing a zero, and it reports 可用状态 as "the
  wallet holds something" because the Platform summary carries no `is_available` flag.
- A `quota` account keeps a token count in the ledger but no cost: a subscription
  is not billed per token, so only its console meters say what is left.
