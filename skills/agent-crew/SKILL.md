---
name: agent-crew
description: Decides whether coding work should go to one agent or several, and makes several work without breaking each other. Reads the repository's history to find which tasks can run side by side and which only look apart, writes the message that tells the others what a finished branch changed and where their own new code still uses the old shape, joins branches in a separate worktree, tests them together and finds the one that breaks the rest, and checks that nobody's work was lost in the merge. Use before starting subagents, parallel sessions, worktrees or a swarm on one codebase, when splitting a large task, when several branches or pull requests wait to be merged, when agents overwrite or duplicate each other's work, when every branch is green and main is red, and when a multi-agent review returns more findings than anybody can trust.
license: MIT
compatibility: Node 20 or later and git. tell uses the project's TypeScript when there is one.
---

# Agent crew

Several agents on one codebase fail in one way above all: each part is right by itself and they are wrong together. In published tests success fell from 69% with two agents to 30% with four, and the best set-up found so far beat one agent by six points at four times the cost. So one agent is the default, and a crew has to be worth it. Sources are in `references/evidence.md`. On a handful of small branches a careful agent joins them as well without these tools; they earn their keep when there is more than can be held in mind.

| Question | Tool |
|---|---|
| Which tasks can run side by side? | `node <skill>/scripts/lanes.mjs plan.json` |
| What must the others know about this branch? | `node <skill>/scripts/tell.mjs <branch> --to <other>,<other>` |
| Do the branches work together, and which one does not? | `node <skill>/scripts/train.mjs --check "<tests>" --into <new branch> <branch> <branch>...` |
| Is everybody's work still there? | `node <skill>/scripts/kept.mjs --in <result> --base <before> <branch>...` |

Run them from the repository's root. None of them pushes, changes a branch or touches your checkout. `train` works in a worktree of its own and has what is installed in yours; give `--setup "<command>"` when the project must be built first, or when a branch changes what is installed.

## One or several?

Use several only when all of this holds; otherwise do the tasks one after another yourself.

1. `lanes` gives two lanes or more. Write the plan first: each task with the paths it will change. If you cannot name the paths, the work is not understood well enough to give away. Read "Why some wait": two tasks with no path in common still clash when history shows their files are changed together, and that is the clash nobody plans for.
2. Each lane can show by itself that it is done: a command, a page, a file.
3. Each is long enough to pay for its brief, its reading of the code and your check of the result. A handful of edits is not.

Reading is different from writing. Agents that search, review or measure change nothing and cannot clash, so split those freely, by area or by question.

Two to four at a time. More gives more to join and no more done.

## Before they start

1. Settle by yourself what `lanes` lists under "Agree on the shape first": write the shared type, table, route or component name, and commit it. Everybody starts from that commit.
2. Give each its own worktree and branch, and only its own paths.
3. Write each brief so that it stands alone. The agent knows nothing you do not write. `references/brief.md` has the form. The line that saves most work says what the *others* are changing right now, and that they must not mend it.
4. Leave lock files, generated files and the changelog to you, after joining.
5. Keep one file outside the repository with each task, its branch, its state and what was decided. Your own memory of a long session gets shortened; the file and `git log` do not. Read it first when you pick the work up again.

## While they work

When one branch is finished, run `tell` on it and send what it prints to those still working. In one published test a message like that repaired 82% of the clashes that broke otherwise. "Uses it in what it changed" names the other branch's own new lines that still call the old shape: git will merge those without a word, and they break when they run. It reads names and shapes, not meaning: for files listed under "other insides" or "not read", say yourself what is different.

An agent's report says what it meant to do. Look at the diff and run its check before you count it as done. Look above all for the ways round a problem: a longer time limit, a skipped test, an error that is caught and forgotten, a check made weaker.

## Joining

1. `train` with all finished branches, those others build on first. It merges them away from your checkout, onto a new branch you name with `--into`, and runs the check once. When that is red it halves the train until it has the branch at fault, leaves it off, says what it clashed with, and gives you the green rest.
2. A green train is a safe place to stand and not the end. The goal is everybody's finished work on one green branch, so every branch left off is still wanted, unless it is red by itself:
   - **Red by itself:** not finished. Say what fails and leave it out, or give it back.
   - **Conflict, or red together with others:** healthy, and written before the others' change. Bring it in on top of the green train: read what both sides were for (`git log -p main..<branch>`) and the message from `tell`, keep both, and see the tests of both pass. If the agent that wrote it can still be reached, let it do this; it knows the code.
3. After that, and after squashing, run `kept`. It names the lines that are not there, and those that only stand in some other file. Look at each. A conflict mended by taking one side drops the other side's work without a word, and no test tells you.
4. Two agents often write the same helper, each in its own branch. If untangle-code is installed, `twins.mjs --diff <base>` on the joined branch names what was written twice.
5. Make lock files and generated files again, run everything once more on the main branch, and take the worktrees away.

## Reviews with several agents

More reviewers give more findings and not more true ones.

1. Give each a different question (security, wrong results, speed, what the user sees), never the same one twice.
2. Every finding needs a place and a way it goes wrong: this input, that wrong result.
3. Hand all findings to one new agent whose job is to disprove them, by running the code where it can. It gives a verdict on each. Without a verdict, a finding is unverified, which is not the same as wrong.
4. One agent mends what is left, not one for each finding: mends in the same files clash like everything else.
