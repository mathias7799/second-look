---
name: start
description: Sets a project up for Second Look, so that its decisions are shared with the team, an agent is reminded of leftovers before it stops, and pull requests are looked at. Use only when somebody asks to set up, turn on, share or configure Second Look in a project, never on your own.
argument-hint: "[nothing, or what you want on]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/second-look.mjs" *)
---

# Start

1. Look at the project first, and change nothing: is it a git repository, does it have `.second-look/` already, where does its CI run, and does it have a CLAUDE.md or AGENTS.md?
2. Ask in one question which of these are wanted, unless the request says it already, and say what each does:
   - **Shared memory** (always): a folder `.second-look/` in the repository, with what the team keeps and why.
   - **Reminder:** when an agent is about to stop, it is shown at most three leftovers in the lines it just wrote, surest kinds only, each once.
   - **Pull requests** (GitHub): marks on the lines, no rights but to read, and nothing is stopped unless the team chooses kinds to stop.
3. Run it with what was chosen:

```bash
node "${CLAUDE_PLUGIN_ROOT}/second-look.mjs" start [--remind] [--github]
```

4. Write the first rules. Read the README, the notes for agents and the last weeks of history, and propose three to seven lines for `.second-look/rules.md`: what a newcomer would take for a mistake here and is intentional, and what this product lives by. Show them, and write down only what the user confirms or has already told you.
5. The memory is for everybody, the reminder only for those who have the plugin. Offer to turn it on for the whole team: `claude plugin install second-look@second-look --scope project` writes it into the project's settings, and whoever opens the project is asked. For other agents offer one line for AGENTS.md: "Read `.second-look/rules.md` before you change code. Before you call a change done, run Second Look on the branch if you have it."
6. Take a first look and show the first finding, so that they see what it is for. Leave the commit to them.
