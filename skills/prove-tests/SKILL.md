---
name: prove-tests
description: Makes a TypeScript or JavaScript test suite trustworthy and fast, with tools that measure instead of guess. Finds tests that pass without checking anything or that only check code written in the test itself, breaks the code on purpose in a copy to show which lines no test needs, gives a flaky test a real failure rate before and after a fix, and shows where the time goes. Use when a test suite is reviewed, called flaky or slow, or is about to be relied on for a refactor, upgrade or release, when tests are written for code where a mistake is costly, when an agent wrote the tests, and when somebody asks "is this well tested", "why did CI fail this time", "our suite takes forever" or says "I fixed the flaky test". Works with vitest, jest, node:test and Playwright. Not needed for adding one small test. With its sister skills it also gives a repository a second look on one page.
license: MIT
compatibility: Node 20 or later. audit and prove read code with TypeScript, from the project or installed beside the skill.
---

# Prove tests

A passing test says one of two things: the code is right, or the test cannot fail. These look the same. The work here is telling them apart by experiment, and saying what the experiment showed.

Run the scripts from the project's root. They read code with the project's TypeScript, plain JavaScript too, and say how to put one beside the skill when there is none. `--json` gives each a form for programs.

| Question | Tool |
|---|---|
| Can these tests fail at all? | `node <skill>/scripts/audit.mjs [folder]` |
| Do they notice when the code is wrong? | `node <skill>/scripts/prove.mjs --files <code> --cmd "<its tests>"` |
| How flaky is it, and is it fixed? | `node <skill>/scripts/flake.mjs --cmd "<one test>" --runs 40` |
| Where does the time go? | `node <skill>/scripts/slow.mjs <json report>` |
| The whole repository on one page, with the sister skills that are installed | `node <skill>/scripts/look.mjs` |

## Writing tests, or judging those there are

1. Run the audit: it reads thousands of tests in seconds and runs nothing. Read each hit before you report it. The first groups are the strongest: a bare `return` before the first assertion, every assertion behind an `if`, a promise nobody awaits, a test that reaches nothing outside its own file. Those are green whatever the code does. On a branch, `--diff <base>` looks only at what it changed. Make them fail loudly, or skip with the runner's own skip, so the report says so.
2. Then read for what the audit cannot see, in the tests that guard what matters most. The tools are where you start, and these are the finds people remember:
   - The product is called, but what is asserted came from the test's own mock, so the product only passed it on.
   - The name promises more than is checked: "persists the name" that only looks for `ok: true`, "returns 404 for a private file" where any address gives 404.
   - The test locks in what the code does today, and that is wrong. No tool can know; the written rule, the name and the caller can.
3. Run `prove.mjs` on the code a mistake would cost most in: money, access, what is saved, what is deleted. For a change, `--diff <base>` breaks only the changed lines. Give `--cmd` the fewest tests that cover the code: it runs once for each break. It tries 25 breaks spread over the code; `--max 200` tries them all, and `--jobs 4` halves the time when the tests share no port or database. With vitest, `npx vitest related --run <file>` runs only the tests that load that file.
4. Read "No test needs these lines" first: a branch that can be taken out with everything green. Then the smaller changes. Decide for each:
   - Somebody would be hurt by it: write the test, then see it fail against that very break and pass without it.
   - Nobody could tell the difference: leave it, and say why. Chasing every last one makes tests that repeat the code.
5. Report the count noticed before and after, with what was left and why, and what was not tried.

A new test that was never seen to fail is not finished. For a bug fix, take the fix out, watch the test fail for the right reason, and put it back.

## A flaky test

1. Get a rate first. One rerun that passes says nothing. Run `flake.mjs --runs 40` on that test alone, then with `--busy <number of cores>`: most of these only show on a busy machine. Run it in the background.
2. Find what is really waited for, and prove it: make the failure happen every time, by holding the disk, the network or the clock at the suspected moment. If you cannot, you have a guess; say that it is one.
3. Ask which side is wrong. A flaky test is at times the only one that saw a real fault. Do not touch it before the product is cleared.
4. Keep the experiment from step 2 as a test. It fails every time on the old code, so it holds the fix. Hold the slow thing with a promise the test lets go of, not with a sleep.
5. Mend the cause. Raising a time limit, adding a sleep or a retry hides it. If the product was wrong, look around the same moment too: the write that fails, the second one that comes meanwhile.
6. Undo the fix, see the new test fail, put the fix back. Then measure the old test the same way as in step 1 and compare: `flake.mjs --compare 5/40,0/40`. It says how likely the result is by luck, and how many clean runs would be proof.

## A slow suite

Read `references/speed.md` before changing anything. In short: measure, start with the longest file, wait for things rather than time, share set-up that nothing changes. Count the tests before and after; fewer tests is not faster tests.

## When a tool cannot run

- **The tests fail in the copy:** the message shows why. Usually they need a service, a `.git` folder or a built file. Give a `--cmd` that starts from what is there, or test the part that needs nothing.
- **Nothing can be run here:** the audit only reads, so it still works. Say that no test was proved.
- **It would take an hour:** `--diff`, fewer `--files`, or the default sample. Say how many of how many were tried.
- **The project has Stryker:** let it do the full run; use `prove.mjs` for a change or one file, and the audit for what mutation testing cannot see.

## Do not

- Assert on the text of source files. It breaks when a name changes and holds when the behaviour is wrong.
- Remove a repeated test on its name. Break the product and see that the other one notices, then remove it.
- Break the project's own files by hand to try the tests. `prove.mjs` does it in a copy, so work can go on meanwhile and nothing is left behind.
- Say "well tested" without the numbers.
