---
name: build-or-depend
description: Decides with facts whether to add a package, keep it, replace it with a few lines of your own, or take it out, and then does it safely. Measures how much of each dependency is really used and in how many places, which ones look unused and are needed by another package, where two packages do one job, what each brings along that nothing else needs, which ones run code at install, and how well they are looked after. Use before any npm, pnpm or yarn install of something new, and whenever somebody says "do we need this package", "can we write this ourselves", "too many dependencies", "node_modules is huge", "is this library dead", "remove unused packages", or asks for a library for a small job. For JavaScript and TypeScript projects and workspaces. With its sister skills it also gives a repository a second look on one page.
license: MIT
compatibility: Node 20 or later. Uses the project's TypeScript when there is one.
---

# Build or depend

A package is code you run and did not read, looked after by somebody you do not know. That is often a very good trade, and it is worth making on purpose. The two usual mistakes are opposite: eighty megabytes for one icon, and a home-made date library.

`node <skill>/scripts/weigh.mjs` run from the project's root lists every dependency with what is used of it, whether Node or the browser does it by now, where, and what it alone brings along; then where two packages do one job, and in a workspace which package asks for one it does not use. Give it names for the detail (`weigh.mjs lodash dayjs`), `--dev` for tools, `--online` for upkeep, which sends the names to registry.npmjs.org (not those it can tell are private; leave it away if a name itself is a secret), `--json` for a program. It needs the packages installed, and changes nothing.

With the sister skills installed, `node <skill>/scripts/look.mjs` gives the whole repository a second look on one page.

## Before adding one

1. Say in one sentence what is needed, with the hard cases in it: time zones, right-to-left text, a file of 2 GB, a hostile input.
2. Look for what is there already: the platform (`Intl`, `URL`, `structuredClone`, `crypto`, `AbortSignal`, `Object.groupBy`, `<dialog>`, CSS), the framework, and the dependencies the project has. Search the code for a helper that does it.
3. Decide with the table. Then say what was decided and why, in two sentences, before installing or writing.

| Depend on it | Write it |
|---|---|
| Being wrong is dangerous or stays hidden: cryptography, sign-in, payment, HTML cleaning, parsing of a real format | It is a page of code or less, and you can list its cases |
| It follows a moving world: time zones, browsers, a company's API | What is needed will not change |
| The hard cases outnumber the easy ones, and you know some of them only by hearsay | The package does twenty things and you need one |
| Many places will use much of it | One place uses a little |
| It is looked after, by more than one person | It is not, or it runs code at install, or brings a tree along |

When it is close, write it behind a function of your own, so the choice can be changed in one place later.

## Weighing what is there

1. Run `weigh.mjs`, with `--dev` for the tools as well. Start at the top: nothing used, then one name in one file. Then "Two for one job": the one used in two files beside the one used in forty is usually the old way that was never taken out, and moving two files is a small change. The list goes by names only, so read both uses before you say they do the same.
2. For "no use found", search the whole repository for the name, and think of what loads things without an import: a config, a plugin list, a script, a deploy file. Take it out, then install from clean, build, and run the tests *and* the feature that would use it: many of these fail only when they are called.
3. "KEEP unless its user goes too" is the trap of every clean-up: nothing in the project imports it, and a package that is used expects to find it (a peer dependency). With "for some of what it does", look which part of that package the project uses, and in its source whether that part loads it.
4. For one name in one file, run it with the name to see the calls, and read that part of the package's own source. That is the true size of what you would write, and its hard cases are in its tests.
5. `references/replacing.md` has the steps for replacing one without breaking anybody. In short: tests first against the package, then the same tests against your own code.
6. Report a table, the surest first: package, what is used, what it alone brings, decision, reason. Give the size on disk as what it is; only a build shows what a visitor downloads, so measure that before claiming it.

## Take care

- Megabytes are the weakest reason. A large package used well stays. What counts more: does it run on a user's machine, does it run code at install, does it stop you from upgrading, would anybody notice if it turned hostile?
- Do not copy a package's source into the project unless its licence allows it, and then keep the notice with it.
- No release for years can mean finished rather than dead. Look at open security reports and whether it works with the current runtime.
- Who can publish it matters as much as what it does. One maintainer, code run at install, a name one letter from a famous one: any of these is a reason to look closer before the next update, and `--online` shows the first two.
- One change for each package, so that one can be undone without the others.
