# tokenledger

**See what your Claude Code use would cost at API prices, and whether a subscription plan is worth it. One command, one local HTML file.**

![tokenledger dashboard, built from made-up demo data](docs/demo-light.png)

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

- **Headline tiles:** cost at API list prices, projected month-end, cost per active day and cache-read share. Each shows the change against the previous period and a small trend line.
- **Running total vs. a plan** (the default chart): your cumulative cost against the straight line of what a Pro $20, Max $100 or Max $200 plan costs over the same days. A steeper line means a heavier day.
- **Daily** and **Monthly** views by model. The monthly view draws the plan's monthly price as a line.
- **"Is a plan worth it?":** your cost as a multiple of the plan you picked, with your pace per day, week and month.
- **Model mix**, a **weekday × hour heatmap**, **top projects**, and a **sessions table**. The table is searchable and sortable; click a session for its timeline and per-model tokens.
- **Tokens and cache:** input, output, cache writes and cache reads, plus how much prompt caching saved.
- Range presets (7 days, 30 days, this month, all), filters by clicking a model or a project, and light and dark themes.

![Daily view](docs/demo-daily.png)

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

Every reply is priced at the public **API list prices**, which is what the same tokens would cost if you paid per token. If you're on a subscription plan, you pay the plan's flat fee instead, and plans have usage limits. The plan comparison is about price only.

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
