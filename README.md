# Second Look

**Your agent says it is done. Take a second look.**

One command reads your whole repository in seconds and tells you what to open first: the copy that never got the fix, the test that cannot fail, the colour that does not exist, the code nobody needs. It learns what your project keeps on purpose. Nothing leaves your machine.

![The command names three places in a small shop](docs/look.svg)

For TypeScript and JavaScript, also in Vue, Svelte and Astro files. Needs Node 20 or later. Nothing else to install.

## Install

In Claude Code:

```
/plugin marketplace add mathias7799/second-look
/plugin install second-look@second-look
```

Without Claude Code, in any project:

```
npx github:mathias7799/second-look
```

Agents that read skills find them in `skills/`; each folder also works on its own.

The descriptions add about 1,900 tokens to a session. Everything else is read only when it is needed.

## Three commands to remember

| When | Say | What happens |
|---|---|---|
| You are about to commit or open a pull request | `/second-look:done` | Reads only the lines you wrote. Takes out what was left behind and proves the rest is the same |
| You take over a project, or plan a clean-up | `/second-look:look` | The whole repository on one page, the likeliest first |
| You want it in the team's daily work | `/second-look:start` | Shared memory, a reminder for agents, a check on pull requests |

You need not remember them either. Ask "is this ready to push?" and your agent finds the right one.

## It gets to know your project

![What the project has taught it](docs/learned.svg)

- **You fix something:** it notices by itself, and moves that kind of finding up.
- **You keep something:** say why once, and nobody is shown it again, until that code changes.
- **You keep the same kind again and again:** it folds that kind away. Once a day it asks about one of them, so a habit does not turn into a blind spot.
- **You take something out and have to put it back:** it saw that, and leaves it alone from then on.
- **You correct your agent:** the rule goes into `.second-look/rules.md`, and every agent reads it before it starts.

What is likely a mistake a user meets is never folded away, however often one was kept.

It is all plain text in your repository. Read it with `second-look learned`, edit it, delete it. Numbers per kind, and no names or code, are also kept in your own settings folder, so your next project does not start from nothing. Switch that off with `"acrossProjects": false`.

## In your workflow

**Before an agent stops.** `second-look start --remind`. It is shown at most three leftovers in the lines it just wrote, only the kinds that are nearly always right, each once. Off until you ask for it.

**For the whole team.** `claude plugin install second-look@second-look --scope project` writes it into the project, and whoever opens it is asked.

**On pull requests.** `second-look start --github` writes the workflow. It marks lines, needs no key and no rights but to read, and stops nothing. When your team is sure of a kind, let it stop:

```json
{ "failOn": ["copies-apart", "colour-missing"] }
```

**In an editor or a script.** `second-look branch --json`.

## What is inside

| Skill | For |
|---|---|
| `untangle-code` | Copies that no longer agree, data shapes declared four times, loops between parts |
| `prove-tests` | Tests that cannot fail, tests that are slow or flaky. Breaks your code in a copy and shows what no test noticed |
| `cut-slop` | Code, options, texts, styles and comments that do nothing. Proves a clean-up changed nothing else |
| `ui-coherence` | One product, however many people and agents built it. Has no taste of its own |
| `build-or-depend` | Which package to keep, replace or take out, with facts |
| `agent-crew` | Several agents on one project: what can run side by side, and which branch breaks the rest |

## Does it work?

Measured with the same agent, the same words and the same code, with and without, and counted by a program against a list of known places. Two or three runs each on private code, so take it as a good sign and not as proof:

| Task on a large project | With | Without |
|---|---|---|
| Take out what nobody needs, 74 known places | 35, 34 | 18, 20 |
| Interface that drifted, 14 known places | 14, 14, 14 | 14, 12, 13 |
| Copies, shapes and loops, 7 or 8 known | 6, 7, 7 | 5, 5, 5 |

And where it does not help: it finds no more bugs of the ordinary kind than a good agent does alone, planning several agents gained nothing on seven small branches, and on a project small enough to read in one go you do not need it. The clean-up cost about a third more tokens, the other two about a third less.

## What it does not do

It does not tell you whether your code does the right thing. Every line it prints is a place to open, not a verdict. It runs nothing of yours while looking, sends nothing, and has no account. The skills act on your code only when you ask.

It goes well with Knip, Fallow, ESLint and Stryker, and is no replacement for them.

## Help it along

A wrong finding is the most useful thing you can report: the kind, the line, and why it is right as it is. Run `npm test` before a pull request; it needs nothing but Node and git.

## Questions

**A finding is wrong.** `second-look keep <id> "why"`.
**I want to see everything.** `second-look --all`, or `second-look show <kind>`.
**A whole folder should be left out.** `"leaveOut": ["src/legacy/"]` in `.second-look/settings.json`. Kinds work too.
**How do I get rid of it?** `/plugin uninstall second-look@second-look`, and delete `.second-look/`.

The code reader inside `vendor/` is TypeScript by Microsoft, under the Apache License 2.0. Everything else is free to use, change and share under the [MIT licence](LICENSE).
