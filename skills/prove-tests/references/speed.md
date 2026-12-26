# Making a suite faster

Order matters: the first steps give most, and the last ones cost most to look after.

## 1. Measure

Write the runner's JSON report (`--reporter=json --outputFile=report.json` for vitest, `--json --outputFile=` for jest) and read it with `slow.mjs`. Note three numbers to compare with later: time on the clock, the longest file, and the number of tests. Run it twice on a machine doing nothing else; if the two differ by more than a tenth, more runs are needed before a gain can be claimed.

## 2. The longest file

Files run beside each other and the tests in one file do not. With enough workers the whole run takes as long as its longest file, so splitting that one can be worth more than speeding up fifty others. Split by what the tests need set up, so the parts do not each repeat all of it.

## 3. Time waited for nothing

Fixed sleeps, found by the audit as `fixed-sleep`. Each is too long on a quick machine and too short on a busy one, so replacing it removes a flake too. A test that nothing happens still needs a wait: do something afterwards whose effect can be seen, and wait for that.

Timers inside the product: give the code a clock the test can turn rather than waiting for the real one.

## 4. Set-up done again and again

Starting a server, a browser or a database for each test is often most of the time. Start it once for the file, and give each test its own data in it: an own tenant, user or page. What tests share they may read and not change; the moment one changes it, the order of the tests starts to matter.

Before sharing, run the file in random order (`--sequence.shuffle`, `--randomize`). Afterwards, do it again.

## 5. The right kind of test

A rule that needs no browser should not be tested through one. Move the many cases of a rule down to plain tests and keep one through the whole thing, to show they are connected. Show that nothing was lost: break the rule and see the plain test fail.

## 6. Machines

More workers than processors usually makes the run longer and the tests unsteady. Try the number of cores, half of it, and one and a half times it, and keep the quickest that stayed green over several runs.

Running only the tests a change can touch is good while working. Run all of them before release: what decides which tests are left out can be wrong too.

## Reporting

Before and after for the three numbers in step 1, how many runs, and what was removed, by name.
