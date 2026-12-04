# Install: Prompt Control Bar (Claude Code mod)

Instructions for Claude Code. The user asked you to install this mod from GitHub.

1. Run `claude --version`. If it is older than 2.1.335, run `claude update` first.
2. Run: `claude plugin marketplace add GooblyZ/claude-masterprompt`
3. Run: `claude plugin install prompt-control-bar@vibecoding-mods --scope user`
4. Run `claude plugin list` and confirm `prompt-control-bar` is listed and enabled.
5. Tell the user to fully close and reopen Claude (Desktop or terminal). A bar with context /
   5-hour / 7-day rings and a "Master Prompt" button then shows above the prompt.

Notes for the user:
- Updates: `claude plugin marketplace update vibecoding-mods`, then
  `claude plugin update prompt-control-bar@vibecoding-mods`.
- Master Prompt calls a model on your own subscription, so it counts toward your usage limits.
- Do not approve any permission or trust dialog you don't recognise; this install needs none.
