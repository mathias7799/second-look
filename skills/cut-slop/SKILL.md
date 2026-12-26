---
name: cut-slop
description: Takes out the code, comments, tests, options and files that do nothing for anybody, and proves that nothing else changed. A tool lists the candidates (unused names, texts and styles, options nobody gives, exports handed on for no reason, comments that tell history), a table says how often each kind really could go when findings were checked one by one, and a second tool compares the code before and after word for word without its comments. Use before handing over a change you wrote or an agent wrote ("deslop", "clean this up", "remove AI slop", "too much code", "over-engineered", "too many comments", "simplify the diff"), when code reads as if written by a machine, for dead code and bloat in a TypeScript or JavaScript project, to shorten comments safely, and before a review to make the diff small. Not for finding copies that differ or import loops, and not for changing what the product does.
license: MIT
compatibility: Node 20 or later. Reads code with TypeScript, from the project or installed beside the skill. same.mjs and --diff need git.
---

# Cut slop

Slop is what can be taken away without anybody losing anything: not the user, not the next reader, not the one who has to mend it at night. The rest is code you would have written another way, and that is not your business here. Nor is who wrote it.

| Question | Tool |
|---|---|
| What did I just write that nobody needs? | `node <skill>/scripts/slop.mjs --diff <base>` |
| The same for the whole project | `node <skill>/scripts/slop.mjs` |
| Did my clean-up change only what I say it did? | `node <skill>/scripts/same.mjs --base <ref>` |
| The whole repository on one page, with the sister skills that are installed | `node <skill>/scripts/look.mjs` |

Run them from the project's root; `--json` gives everything. `slop` sees names and shapes. It finds nearly one in five of the places careful readers find, and next to none of the largest kinds: the rule told twice, the test that repeats its neighbour, the case that cannot come. Those take reading.

## Finding it

1. Read what the project says about itself (CLAUDE.md, AGENTS.md, CONTRIBUTING, lint rules). A house rule beats every taste, this page's too. If Knip or Fallow is set up, run that first and look where it is blind: object keys, options, texts, styles, exports only a test uses.
2. Run `slop`. Look each candidate up before you believe it.
3. Read the files themselves, with `references/kinds.md` open: each kind, what gives it away, what only looks like it, how to prove it. Ask of every piece: **who would notice if this were gone?** A name answers. "It might be useful" does not.
   - **Make a list of every file in the part you were given and tick them off**, styles, copy, scripts and configuration too. Four agents once cleaned the same two packages, and all four passed over the same hundred dead lines, in a stylesheet nobody opened.
   - **Follow each value to its reader.** For every field that is computed, stored or sent, and every option in a settings page: which line reads it, and what changes on the screen? None is either slop or a setting that does nothing, which is a fault.
   - **Hold neighbours together:** a package beside its sister, a preview beside the real thing, a reset beside the start.
4. Search for the name in everything, not only in code: scripts, CI, Docker and service files, docs with commands, configuration, and names put together from pieces (`` t(`${kind}.title`) ``). That is how living code looked dead most often.
5. Doubt in the right place. Of the findings of one large audit, each tried by a second reader, 84% could go whole, 13% in part, and 2% were needed. Doubt where findings were wrong:

   | Could go whole | Kinds | Before you cut |
   |---|---|---|
   | 95 to 100% | passes on, exports again, a layer with one user, unused code, a check for what cannot happen | search the name, then cut |
   | 81 to 91% | options nobody gives, types declared twice, comments that narrate or tell history, checks made twice, tests that repeat | read it to the end: one in five history comments held a reason that must stay |
   | 73 to 75% | the same logic twice, old docs, support for something old | compare line by line; for old things ask what is stored or still out there |
   | 22 to 58% | tests that cannot fail, mock-only tests, logs, silent fallbacks | **not clean-up.** Usually these need mending, and a cut hides a fault |

6. **What is broken goes in a list of its own, first.** Reading for slop finds faults: expect a real one among every handful of things to cut. A fallback that hides an error, a copy that missed a fix, a setting nothing reads, a comment that says the opposite of the code. Do not mend it in passing: say what goes wrong, for whom, and where.

## Leave it alone

- **It guards something:** input from outside, sign-in, money, privacy, deletion, a retry, a lock, a check behind another check on the far side of a boundary.
- **Somebody you cannot see depends on it:** stored data, applied migrations, public API, older clients, links that were printed or mailed.
- **It says why.** A comment with a reason, a measurement, a trap or a link stays, even a clumsy one. Move it if it stands in the wrong place.
- **It only looks alike.** Two functions with the same lines and different promises, three similar lines, a test that alone holds one branch.
- **It is only not to your taste.** Fewer lines is not the goal. Do not press clear code together, rename, reorder or restyle.

If you cannot tell, leave it, and say what would settle it.

## Cutting it

Only when asked to change things. Asked for a review, give the list.

1. Have a green run of the tests, type check and lint before you touch anything, or you will not know what you broke.
2. One kind at a time, surest first: comments, then unused names, then layers and options, then tests, then logic told twice. Never mixed with a feature or a fix.
3. Take the whole thread: the function, its test, its type, its text, its export, its setting, its line in the docs. Half a cut is new slop.
4. A comment is shortened to what must hold today: the one reason, in the present tense. History belongs to git. Check it against the code while you are there, since a wrong comment is worse than a long one.
5. A test goes only when you can name the test that would still catch its fault. Break the code on purpose if you are not sure.
6. Run `same`. For comments it must say that the code is the same, word for word. Otherwise go through what it lists: names still asked for, comments a tool obeys, tests gone, files whose code changed. Then the tests, type check and lint again, and with them every test anywhere that names what you cut: a browser test hands over its options where no type check looks.

Stop when what is left is a matter of taste. Nothing to cut is a good answer.

## Telling it

Faults first, each with place and effect. Then what went, by kind, and what `same` and the tests said. Then what you left and why, and which files you did not read.
