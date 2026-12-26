---
name: look
description: Gives a whole repository a second look and says what to open first. Runs one command that reads the code in seconds and lists the likeliest trouble on one page, such as copies that no longer agree, data shapes that lack a field, tests that cannot fail, code and styles nothing uses, packages nobody needs, and colours, labels and names that drifted, then works through it with the right skill for each. Learns what the project keeps on purpose. Use when asked to review, audit, health-check, clean up or get an overview of a codebase, "what is wrong with this repo", "where should we start", for technical debt, when taking over a project, or before a release. For one branch or one change, use the skill done instead.
argument-hint: "[a folder, a kind of trouble, or nothing]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/second-look.mjs" *)
---

# Look

```bash
node "${CLAUDE_PLUGIN_ROOT}/second-look.mjs"
```

If that variable is empty, the command lies two folders above this file. `--help` lists the rest. What was asked for: $ARGUMENTS

1. **Read what holds here first:** `.second-look/rules.md` if it is there, and what the project says about itself (README, CLAUDE.md, AGENTS.md, CONTRIBUTING). A rule in there beats any finding.
2. **Run it, and open every finding on the first list yourself.** It names places, not faults. `second-look show <id>` gives the code, `show <kind>` the rest of a kind. The name in brackets is the skill that knows how to judge and fix that kind: read it before you decide.
3. **Then look where no tool can.** Write down the few rules this product lives by, in its own words, and follow each through every way in. The worst faults are there. A page of tidy findings with none of these is half a look.
4. **Tell it in this order:** what a user meets, with place and effect; what makes the next change dangerous; what can simply go. At most ten, each with the smallest next step. Say what is in good order and what you did not read. Do not pass on a finding you did not open.
5. **Change things only if you were asked to.** One kind at a time, and the checks of the project after each.

## So that it knows better next time

- **What you fix it notices by itself.** Nothing to report.
- **What is intentional, keep, with the reason:** `second-look keep <id> "partners call this one"`. Do it when the code, the history or the user says so. Never to make a list shorter, and not on a guess: a kept finding is hidden from everybody.
- **When somebody corrects you, write the rule down.** If the correction holds for more than this one place, add one line with the reason to `.second-look/rules.md` and say that you did. If a rule there turns out to be wrong or old, change it. Before the project is set up (`second-look start`), offer the line instead of making the folder.
