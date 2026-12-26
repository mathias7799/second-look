---
name: untangle-code
description: Finds what makes a TypeScript or JavaScript codebase hard to change, by measuring it, and takes it apart in safe steps. Finds functions copied under the same or other names, and ranks the copies that came to differ by how likely the difference is a slip (a mend in git that reached one copy only, a check or an await one of them lacks). Finds one data shape declared in several places (interface, type, zod schema) with the fields that differ, import loops with the fewest imports to take out, and from git the files that hurt most and those that always change together. Use when a codebase feels messy, duplicated or hard to change, before a refactor, rewrite or package split, when a change in one place breaks another, when types on two sides of an API drift apart, when asked for an architecture review, a technical debt list or a clean-up plan, after many people or agents wrote one project, to keep import rules in CI, and when asked to give a repository a second look. Works on single packages and monorepos.
license: MIT
compatibility: Node 20 or later. Reads code with TypeScript, from the project or installed beside the skill. hot needs git history.
---

# Untangle code

Code that is hard to change is seldom bad line by line. The trouble lies between files, where nobody looks: one rule written twice, a shape declared four times, two parts that each need the other. Reading finds these by luck. The tools list them in seconds, the likeliest slips first. That is the floor and not the work: the worst faults are where no tool looks.

| Question | Tool |
|---|---|
| What is written more than once, and which copies no longer agree? | `node <skill>/scripts/twins.mjs` |
| What leans on what, and where does it go in a circle? | `node <skill>/scripts/map.mjs` |
| Where does the work hurt? | `node <skill>/scripts/hot.mjs --since "6 months ago"` |
| All of it on one page, with the sister skills that are installed | `node <skill>/scripts/look.mjs` |

Run them from the project's root; `--help` says more and `--json` gives everything. On a project small enough to read whole, read it: the tools add little there.

## Finding what matters

1. Read what the project says about itself first (README, CONTRIBUTING, AGENTS.md, CLAUDE.md, architecture notes). A rule that is written down and broken is a finding. A rule you would have liked is not.
2. Run `twins` and start at "Nearly a copy", from the top. Each pair says why it stands where it does. Open both sides of every pair with signs before anything else:

   | It says | Likely | Find out |
   |---|---|---|
   | MENDED IN ONE ONLY | a fix that never reached the copy | `git show <commit>`: is the fault it mended still in the other? Then it is a bug with a place. Report it apart from the clean-up |
   | a check the other lacks, a step the other leaves out, one waits, two values, two comparisons | two answers to one question | which is right: ask the callers, the tests, the written rule. If nothing says, it is an **Ask** |
   | carries what the other drops | a field lost on one way through | follow the field to where it is read |
   | changed in one only | grown apart, by need or by forgetting | read the commit: was the change about this caller only? |
   | only names and texts differ, likely meant | one thing for two uses | join when it changes often, else leave |

   The signs order the pairs and prove nothing: a pair low on the list can still be the fault. "ONE LACKS" under shapes is read the same way.
3. Then `map` for loops and `hot` for where it hurts. Trouble in code nobody touches can wait.
4. Give each candidate a verdict:
   - **Join:** the same rule, and a change to one without the other would be a fault. Say which fault, with an example.
   - **Leave:** alike by chance, or two things that will part ways. Three similar lines are cheaper than a wrong shared one, and what is saved is not what is shown.
   - **Ask:** they differ and one must be wrong. This is the most valuable kind. Show both sides and what a user would see.
5. Then follow the rules, which no tool sees and where the worst faults are. Write down the five or so rules this product lives by, in its own words ("an invoice that is sent cannot be changed", "a new customer starts with these settings", "today is the customer's today"). For each, find every way in that should keep it: each route, job, import, form and set-up script that writes the same thing. A rule kept on three ways in and forgotten on the fourth is worth more than ten copied functions.
6. Look too for a name that says something else than the code does, a layer that only passes on, and two ways of doing one thing where the old one was never taken out.
7. Rank by what it costs to leave: how often the place changes, times what goes wrong there. Not by how ugly it is. Give at most ten, each with places, verdict, the smallest step and how to check it. Faults first, clean-up after. Say what is in good order too, and what you did not read.

If the project has Fallow or Knip, let them find dead code and unused files, which this does not look for, and do not report the same copies twice. On a branch, `twins.mjs --diff <base>` answers one question before it is merged: did we write something that was there already, and does it agree with the one that was?

Do not change anything while finding, unless you were asked to.

## Taking it apart

Read `references/steps.md` for the way through each kind: a copied function, a shape in several places, a loop, a file that does everything.

1. Make sure something would notice a mistake: tests that fail when the behaviour changes. If there are none, write them against the code as it is, odd behaviour included.
2. One kind of change at a time. Moving and changing in one step cannot be reviewed; a move alone can.
3. Finish it. Every caller goes over and the old way is taken out in the same change. A new way beside the old one is how there came to be two.
4. Run the tool again and give the count before and after.

## Keeping it so

Once the directions are right, write them down as `layers.json` and let CI run `map.mjs --rules layers.json`. It fails with the file and line of a new import that goes the wrong way. A rule a machine holds is worth more than a page about architecture.
