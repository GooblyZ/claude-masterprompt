# Claude Control Bar

A native Claude Code mod that adds one compact row above the prompt box:

![Claude Control Bar above the prompt box in Claude Code Desktop](docs/images/control-bar.png)

**✦ Master Prompt in action:** a rough draft, one press, a clear request.

![Master Prompt rewriting a rough draft in Claude Code Desktop](docs/images/master-prompt-demo.gif)

Before:

![Long dark-mode draft typed in the prompt box](docs/images/before-long.png)

After:

![The dark-mode draft rewritten into a structured request](docs/images/after-long.png)

Installed plugin name: **`prompt-control-bar`**. Claude Code reserves names that start with `claude-` for Anthropic, so the plugin can't use one. The folder name and display name stay "Claude Control Bar".

## What it shows

| Indicator | Source (Claude Code's own data) | Shows |
|---|---|---|
| **Context** | `$.session.usage({ breakdown: 'summary' }).context` | % of the auto-compact window used, like `/context`; tokens used/max on wide layouts |
| **5-hour** | `rateLimits[kind="five_hour"]` | % of the 5-hour allowance consumed, time to reset |
| **7-day** | `rateLimits[kind="seven_day"]` | % of the weekly allowance consumed, time to reset |
| **Cache** | `promptCache` (`isWarm`, `expiresAt`, `ttl`) | WARM / EXPIRING / COLD / UNKNOWN with a live MM:SS countdown |

Colors: 0–49% green, 50–74% yellow, 75–89% orange, 90%+ red. Every percentage means usage *consumed*.

- When a figure is missing, the bar shows `--` and **waiting**, never a fake 0%. That happens before the first response, off a subscription, or on older engines.
- When a window's reset time has passed, the bar shows **reset** until Claude Code reports a new figure.
- EXPIRING starts 5 minutes before expiry, or at one fifth of the cache lifetime when that is shorter, so a 5-minute cache turns EXPIRING in its last minute. The lifetime is read from `ttl` (`5m`, `1h`, or a future value) and never hardcoded.
- The countdown keeps ticking while you are idle. It uses one timer: every second while a cache countdown runs, every 30 seconds otherwise.
- Rings are real SVG circles in the Desktop app and quarter-circle glyphs (`○ ◔ ◑ ◕ ●`) in the terminal. Text uses theme colors, so light and dark themes both work. The row wraps and shortens its labels on narrow windows.

## Master Prompt

Press **✦ Master Prompt**. From the keyboard in the terminal, press `ctrl+x tab` to focus the bar, then `m`.

**Goal:** turn your draft into the message that gets the best result from Claude *in this conversation*. It changes only what helps:
- **Already clear, or too short to carry a request** (`.`, `ok`, `yes`, `continue`): left as it is. A draft with no letters at all (`.`, `?`, `1`) never reaches the model: the result is instant and free.
- **Typos or vague wording:** it fixes the spelling, makes references like "the popup" concrete when the recent chat makes them unambiguous, states the goal and expectations, and for real implementation tasks adds short acceptance points. A part it can't make concrete without guessing stays in your own words, and Claude is asked to confirm what you mean before acting on it.
- **Never:** answering or questioning the draft, inventing facts, widening the scope, translating, or padding. Hebrew stays Hebrew.

**Before and after** (real rewrites; results vary a little from run to run):

<table>
<tr><th width="40%">Your draft</th><th>After ✦ Master Prompt</th></tr>
<tr>
<td valign="top"><code>can u add a dark mode to the app, it should remember what the user picked and also the charts look bad in dark so fix those too, and theres a toggle somewhere in settings i think but it doesnt do anything rn</code></td>
<td valign="top">

Please add a dark mode to the app, with these requirements:
- Remember the user's choice (persist it across sessions/reloads).
- Fix the charts so they look good in dark mode (colors, contrast, backgrounds, labels).
- There's a toggle somewhere in settings, I think, but it currently does nothing. Find it and wire it up to the dark mode, or tell me if it doesn't exist.

Verify that the toggle switches the theme, that the choice persists after a reload, and that the charts are readable in both light and dark modes.

</td>
</tr>
<tr>
<td valign="top"><code>i want you to inspect my site and find out wht is the problem in section 5 and tell me how it should be done otherwise.</code></td>
<td valign="top">

I want you to inspect my site and find out what the problem is in section 5, then tell me how it should be done instead. Please explain the cause and suggest a better approach. Don't make any changes yet, since I only want your analysis.

</td>
</tr>
</table>

Pressing it:
1. Reads your unsent draft and keeps the original in session memory only.
2. Makes **one** isolated, tool-less model call on your existing Claude Code sign-in. The call carries the draft plus a trimmed excerpt of the last messages of this chat (about 7k characters, newest first) as background. There are no files and no tools, and the rewrite never enters the conversation.
3. Puts the rewrite back in the prompt box. It is **never sent**.

**Undo / Redo:**
- **On the bar:** **Undo** (`u`) restores your original; then **Redo** (`y`) brings the rewrite back. **Keep** (`k`) closes the bar.
- **From the keyboard:**
  - **Desktop:** the prompt box's own Ctrl+Z / Ctrl+Y, and the bar follows them.
  - **Terminal:** `ctrl+-` (the editor's undo key) restores the original and Ctrl+Y brings the rewrite back. This needs Claude Code 2.1.333+. The terminal never passes Ctrl+Z to an app, because it suspends the process.

**Speed:**
- Low effort and no extended thinking.
- The output is proportionate (a short request stays short).
- `<unchanged/>` answers return almost at once.
- On engines that support streaming, the bar shows live progress and the time the rewrite took.
- For the fastest rewrites set the model to `haiku`; `sonnet` (default) is the balance of speed and quality.

**Safety behavior:**
- **Empty draft:** the button is disabled.
- **While it runs:** the bar shows "Rewriting…" with **Cancel** (`c`). A second request can't start.
- **If you type while it runs:** your text is not overwritten. The bar asks **Use rewrite** (`r`) or **Keep mine** (`k`).
- **On a model error:** the draft stays untouched and **Retry** (`m`) is offered.
- **If the prompt box refuses the text:** you get a **Copy** button instead. The mod never fakes keystrokes and never submits.
- **Attachment references:** `[Image #1]` and `[Pasted text #2 …]` are kept verbatim. If the model drops one, the mod appends it again.
- **Drafts are never written to disk.**

Model: set **`model`** to `haiku`, `sonnet` (default) or `opus` in `/config`, under the plugin's options, or with:

```powershell
claude plugin configure prompt-control-bar@vibecoding-mods
```

## Install

In Claude Code (terminal or Desktop), paste:

```
/plugin install prompt-control-bar --marketplace GooblyZ/claude-masterprompt
```

Or from a shell:

```powershell
claude plugin marketplace add GooblyZ/claude-masterprompt
```

```powershell
claude plugin install prompt-control-bar@vibecoding-mods --scope user
```

Then fully close and reopen Claude. The bar shows above the prompt in every project.
Or hand [`INSTALL.md`](INSTALL.md) to Claude and ask it to install the mod.

## Update, disable, uninstall

- **Update:**
  ```powershell
  claude plugin marketplace update vibecoding-mods
  ```
  ```powershell
  claude plugin update prompt-control-bar@vibecoding-mods
  ```
- **Disable / enable:**
  ```powershell
  claude plugin disable prompt-control-bar@vibecoding-mods
  ```
  ```powershell
  claude plugin enable prompt-control-bar@vibecoding-mods
  ```
- **Hide the bar for a moment:** press `ctrl+x ctrl+a` (collapse the band) or click `[-]`.
- **Uninstall:**
  ```powershell
  claude plugin uninstall prompt-control-bar@vibecoding-mods --scope user
  ```
  ```powershell
  claude plugin marketplace remove vibecoding-mods
  ```

## Develop and test

```powershell
claude plugin validate .
```

```powershell
claude plugin test .
```

Layout: `hooks/register.tsx` (wiring and state), `hooks/lib/` (`metrics.ts`, `cache.ts`, `levels.ts`, `enhancer.ts`, `config.ts`, all pure), `hooks/ui/` (`bar.tsx`, `ring.ts`), `types/index.d.ts` (state contract), `tests/` (45 tests, mocked engine and model).

## Compatibility

- Requires Claude Code **2.1.333 or newer**, for the keyboard undo/redo hook. An older engine refuses the whole module. Developed against **2.1.334** (Desktop) and validated, tested and run on **2.1.335** (terminal CLI).
- Rate limits appear only on a Claude subscription (Pro/Max), after the first API response of a session.
- WSL and SSH sessions in the Desktop app don't run mods.
- VS Code ignores Button hotkeys; click instead.

## Privacy and cost

Monitoring makes zero model calls and zero network requests: `$.session.usage()` is a free local read. The only model call is an explicit Master Prompt press, billed like any Claude Code request on your plan. The mod has no telemetry and no analytics, reads no credentials, and stores nothing on disk.

## License

[MIT](LICENSE)
