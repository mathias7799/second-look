---
name: ui-coherence
description: Measures whether a web interface holds together and fits every screen, and leaves how it looks to whoever designs it. Counts the real kinds of button, field or heading across pages and names the kinds that are almost one, finds classes that draw nothing because their colour was never declared, colours, corners and type sizes that go round the project's own tokens, and one thing called by several names. Checks at six widths for sideways scroll, cut or overlapping text, poor contrast, small targets and fields that make an iPhone zoom, and goes through a page with the keyboard to see whether the focus shows. Use when a UI looks inconsistent, off, unpolished, "not like the rest", broken on mobile or not responsive, when several people or agents have built one product, when a design system or tokens are introduced or migrated, before a launch, and before translating. Has no style of its own, so it works beside any design skill, brief or brand, and never tones a design down. Works on any web stack.
license: MIT
compatibility: Node 20 or later. fit and sheet also need Playwright in the project, or in a folder given with --root.
---

# UI coherence

People do not see tokens. They see that this button is not the one from the page before. The code tells what was meant and only the running pages tell what came out, so this works from both and trusts the pages.

## Whose choice is what

This skill has no taste, on purpose. It answers two questions: is anything broken, and does the design agree with itself? What the design *is* belongs to you, the person you work for, their brand, or a design skill in use. On looks, they win.

- **Something new, or a redesign:** design first, as boldly as the brief allows, and leave these tools alone until there is something to look at. Then the new design is what everything is held against; the old look is what drifts. Never tone an idea down to give a lower count.
- **A page meant to stand out** (a campaign, a launch, a hero): one of a kind is the point. Check only that it fits, reads and can be pressed.
- **A change inside a product that has a look:** its look is the reference. Run `sheet` on two pages that are right before writing, so what you add belongs there. When the work needs something new, make it, and make it as if the product had always had it.

What `fit` and `hands` find is broken for anybody, and so is a class that draws nothing (`drift` lists those first). How to mend it is a design choice: a table that is too wide can become cards, scroll in its own frame, or lose a column. Everything else the tools find is a question: "is this meant?" Yes is a good answer, and a design that is loud, odd or new on purpose is never a finding.

## The tools

`drift` and `words` read code. `fit`, `hands` and `sheet` open pages with the project's own Playwright (`--root <a folder that has it>`; `BROWSER_PATH` for another Chromium; `--state auth.json` for pages behind sign-in). `--help` says more and `--json` gives everything.

| Question | Tool |
|---|---|
| Does it fit, at every width? | `node <skill>/scripts/fit.mjs <url> [<url>...]` |
| Can it be used without a mouse, and does it keep still? | `node <skill>/scripts/hands.mjs <url> [<url>...]` |
| How many kinds of button are there really? | `node <skill>/scripts/sheet.mjs --of "<selector>" --out kinds.png a=<url> b=<url>` |
| What bypasses the tokens? | `node <skill>/scripts/drift.mjs [folder]` |
| What has more than one name? | `node <skill>/scripts/words.mjs [folder]` |
| The whole repository on one page, with the sister skills that are installed | `node <skill>/scripts/look.mjs` |

## After building or changing a page

1. Run `fit` with `--shots <folder>` and mend what it finds. Run it again with `--long`: labels grow by a third or more in translation, and names people type are longer than sample ones.
2. Open the pictures at the narrowest, a middle and the widest width. The tools find what is broken and never what is weak: an empty half of a page, a main action below the fold. That judgement is yours.
3. Put real content in: the longest name, no items at all, a hundred items, an error, a slow answer. Most pages are only ever built for five tidy ones.
4. Run `hands`. Mend what no keyboard can reach or see; how a focus ring looks is yours to design, that there is one is not.
5. Run both until they are quiet, or say what is left and why.

## When the pages cannot be opened

No browser, no server, no sign-in: `drift` and `words` still work, and so does reading. Go on with those, and say in the report that no page was looked at, so widths, contrast and focus are unknown. Do not guess them from the code.

## Finding out why it feels like several products

1. List the surfaces a person passes through in one sitting (site, sign-up mail, sign-in, app, settings). The breaks people notice are where they cross from one to the next.
2. Make one sheet for each part across all of them: `h1`, main button, secondary button, field, dialog, tab, card, badge, empty state, error. Look at the pictures before the numbers. "Almost one kind" names two kinds too close to be two on purpose (a corner two pixels off, a blue that is nearly the other blue): the likeliest slips, and the first to ask about.
3. Run `drift` and `words` for what the pages cannot show. Start with drift's first list: a class whose colour name the project never declared draws nothing, and nobody was told. Open the page and see. The tools count what can be counted, and that is where you start and not where you stop.
4. Then read for what no tool sees. This is where the finds are that people remember:
   - The shared parts, and then every place that overrides one (`<Button className="h-7 text-xs">`, a card title made smaller): each is a kind somebody needed, or a slip.
   - The same thing built by hand beside the shared one: an error box, an empty state, a page title, a logo tile.
   - The language file from top to bottom, with the texts written straight into pages: one status with two names, one button with two verbs, the product's name spelled two ways.
5. Group what you found by cause. Ten different buttons are one missing component; list it once, with the ten as its places. Read `references/judging.md` to tell a fault from a choice and to see which side should win.
6. For each cause write: both sides with file and line, who would notice, which wins and why, and the smallest change. Drop what nobody would notice.
7. Change the cause and not the places: the token, the shared component, the word in the language file. Then take away the old way, or it comes back. Run the same commands again and give the counts before and after.
8. Look at every page that uses a shared part you changed, not only the one that was wrong.

A design that agrees with itself already is a result. Say so.
