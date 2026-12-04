# tokenledger

**See how your Claude Code use falls into 5-hour windows and weeks, where it goes (projects, models, sessions), and what it would cost at API prices. One command, one local HTML file.**

![tokenledger: headline tiles and usage windows, built from made-up demo data](docs/demo-overview.png)

*Screenshot from `--demo` data. Every name and number in it is made up.*

tokenledger is an independent tool. It is not affiliated with or endorsed by Anthropic.

## Quick start

You need [Node.js](https://nodejs.org) 18 or newer. Run this in a terminal (Windows PowerShell, macOS Terminal or Linux):

```
npx github:sear-x/tokenledger
```

It finds your Claude Code logs, writes `claude-usage.html` to the folder you're in, opens it in your browser, and prints the file's path.

**Try it without any logs:**

```
npx github:sear-x/tokenledger --demo
```

**If `npx github:` doesn't work** on your npm version, download the repo instead. Use **Code → Download ZIP** on GitHub, or `git clone`. Unzip it and run this inside the folder:

```
node cli.js
```

There is nothing to install: the tool has no dependencies and no build step.

## What you'll see

- **Usage windows.** Claude plans limit use per 5-hour window and per week, so the page shows your own patterns in those terms:
  - **5-hour windows:** a chart of every window in the range (the current or latest one highlighted) and your five busiest windows, with their cost, tokens, replies, top project and top model.
  - **Weeks:** your weekly totals, and this week so far against your typical week (the median of your full weeks). Weeks start on Monday.
  - **What burned the most:** the share by project and by model in your busiest windows and your busiest week.
  - Anthropic doesn't publish exact limits, so tokenledger never shows a "% of your limit". These are your own peaks.
- **Where it goes:** model mix, a **weekday × hour heatmap**, **top projects**, and a **sessions table**. The table is searchable and sortable; click a session for its timeline and per-model tokens.
- **Headline tiles:** cost at API list prices, projected month-end, cost per active day and cache-read share. Each shows the change against the previous period and a small trend line.
- **One value line** under the header, such as "Your $100 plan gave you $382.51 of use at API prices (4× its price)". It follows the plan you pick (Pro $20, Max $100, Max $200 or None).
- **Cost charts:** a running total against the plan's prorated price (the default), and daily and monthly views by model.
- **Tokens and cache:** input, output, cache writes and cache reads, plus how much prompt caching saved.
- Range presets (7 days, 30 days, this month, all), filters by clicking a model or a project, and light and dark themes.

![Cost chart, model mix and weekday × hour heatmap, from demo data](docs/demo-charts.png)

**How a 5-hour window is counted:** replies are taken in time order. A reply at or after the end of the current window opens a new one. The new window starts at that reply's time, rounded down to the whole hour, and ends exactly 5 hours later; a reply exactly at the end opens the next window. Stretches with no replies have no windows. This is a reconstruction from your logs, not Anthropic's own meter.

## Privacy

- tokenledger **reads local files only, makes no network requests, and writes one HTML file**. Nothing is uploaded and there is no telemetry. The page itself loads nothing from the internet.
- It keeps only numbers, dates, model names, project folder names and session titles. It never copies your prompts or Claude's replies into the page.
- **The HTML file does contain your project folder names and session titles.** Check it before you share it. The **Hide names** button replaces them with "Project 1", "Session 1" and so on, for safe screenshots.

## Options

| Option | What it does |
|---|---|
| `--out <file>` | Where to write the page (default `./claude-usage.html`) |
| `--no-open` | Don't open the browser |
| `--dir <path>` | Read logs from this folder: the `projects` folder inside Claude Code's config folder |
| `--since <date>` | Only count usage from this date on, e.g. `--since 2026-01-01` |
| `--plan <n>` | The plan the page compares with first: `20`, `100`, `200` or `none` (default `100`) |
| `--demo` | Build from made-up data, with no logs needed |
| `--help` | Show the options |

Example: `npx github:sear-x/tokenledger --since 2026-01-01 --plan 200 --out ~/usage.html`

## Where it looks for logs, and why your history may be short

Claude Code writes one log file per session. tokenledger looks in these places, in this order, and reads every one that exists:

1. `$CLAUDE_CONFIG_DIR/projects`. Several folders can be given, separated by commas.
2. `~/.claude/projects`
3. `~/.config/claude/projects`

**Why is my history short?** Your history starts on the date of your oldest log because Claude Code deletes logs older than 30 days by default. To keep more, add `"cleanupPeriodDays": 365` to `~/.claude/settings.json` (Windows: `%USERPROFILE%\.claude\settings.json`). This doesn't bring back logs that are already deleted.

For example, a `settings.json` holding only this setting looks like:

```json
{
  "cleanupPeriodDays": 365
}
```

When your oldest log is recent, the page shows this same notice near the top. You can dismiss it with ×; it comes back the next time you open the page.

## Cost is an estimate, not your bill

Every reply is priced at the public **API list prices**, which is what the same tokens would cost if you paid per token. If you're on a subscription plan, you pay the plan's flat fee instead, and plans have usage limits. The plan comparison is about price only, and the usage windows show your own patterns, not your plan's limits.

Each reply is counted once. Claude Code writes a reply as several log lines and copies replies into resumed sessions, so tokenledger matches on message id and request id.

Claude Code's own cost counter may show a somewhat higher figure. It also counts background calls (such as session titles) that never appear as replies in the logs.

## Troubleshooting

- **"No Claude Code logs found":** the message lists the folders it checked. Point to yours with `--dir`.
- **WSL:** if Claude Code runs on Windows, its logs are under `/mnt/c/Users/<your name>/.claude/projects`. Use that path with `--dir`.
- **"tokenledger needs Node.js 18 or newer":** install a current Node.js from nodejs.org.
- **The browser doesn't open:** open the printed path yourself, or add `--no-open`.
- **"replies from models without a known price":** a model is newer than this version's price list. Its replies are counted as $0 and the page warns you. See below.

## Updating prices

All prices live in one file, [`lib/rates.js`](lib/rates.js), together with the date they were checked (`PRICES_AS_OF`). They are in US dollars per million tokens:

- `input`
- `output`
- `w5m`: 5-minute cache write
- `w1h`: 1-hour cache write
- `read`: cache read

To add or change a model, edit its line using the model id exactly as it appears in the logs (for example `claude-opus-5-5`), update the date, and run tokenledger again. Pull requests with updated prices are welcome.

## Development

```
node test/check.js        # all checks (also: npm test)
node cli.js --demo        # build the demo page
```

CI runs the checks and a demo build on Linux, macOS and Windows with Node 18 and 22.

## License

[MIT](LICENSE)
