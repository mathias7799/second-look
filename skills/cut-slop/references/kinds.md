# The kinds, and how to be right about them

The share after each name is how often such a finding could go whole when a second reader tried to disprove it (one large audit of TypeScript code, 2026). Another project will differ; the order should not. "Tool" means `slop.mjs` sees some of them.

## Contents
Code: unused · passes on · one user · option nobody gives · cannot happen · checked twice · told twice · type declared twice · wrapped for nothing · kept for something old
Comments and papers: narrates · tells history · out of date
Tests: repeats · restates · cannot fail · tests its mock
Not slop, but found on the way: silent fallback · noise in the log · forced type

## Code

**Unused** (95%, tool). A function, constant, text, style, setting or file nobody asks for.
Not it: called by a framework under that name, by a script or service file, by a name put together at run time, by somebody outside the repository.
Prove: search the bare name in every file type; then search its first and last half, since it may be put together. Used by its test alone counts as unused: both go. In styles, a rule that waits for an attribute or class nobody sets is dead however long it is; the colours of a theme are often kept whole on purpose.

**Passes on** (98 to 100%, tool). A function that hands the same arguments to another; an export of somebody else's export; a second name for a thing.
Not it: the entry of a package; a door kept so that a library can be exchanged; a narrower type; a name that says something the inner one does not.
Prove: point the callers at the real one. If each caller reads as well as before, it was slop.

**A layer with one user** (100%). An interface with one implementation, a factory that makes one thing, a base class with one child, a plug-in point nobody plugs into.
Not it: the seam where tests put a stand-in for the network, the clock or the database.

**Option nobody gives** (91%, tool). A parameter, field or flag that always has the same value, or is filled and never read.
Prove: list the callers and what each gives. Then take the branch it chose as well.
Not it: a field somebody else sends or reads; a switch operations use from the outside.

**Cannot happen** (96%). A check for null where the type and every caller rule it out, a default after a complete switch, a catch around what does not throw.
Not it: anything that came from outside, whatever its type says. A type on parsed JSON is a claim.
Often the check is worse than useless: it answers "ok" where an error belongs. That is a fault for the first list.

**Checked twice** (86%). The same rule in the caller and the called, on the same side of a boundary.
Not it: once in the browser and once on the server. The server's stays, always.

**Told twice** (75%, and the largest by lines with repeated tests). The same steps in two places.
Before you join: compare line by line. A difference is a fault in one of them, or the reason they are two. Same lines with different promises (bytes by 1000 or by 1024, which error comes first) stay apart. Three short lines are cheaper than a shared function with a flag.

**Type declared twice** (88%). A handwritten type beside the schema, or on both ends of one call.
Derive it from the one that is checked at run time.

**Wrapped for nothing** (100%). A memo over something cheap or whose inputs are always new, `async` with nothing to wait for, an effect that computes what rendering could.
Not it: a stable reference that another memo or an effect depends on; a promise the interface asks for.

**Kept for something old** (73%, but only a fifth of the lines claimed). A fallback for an earlier format, a second address, a reader of old files.
Ask what is out there: stored rows, old clients, files on disk, a rollback to the last release. If the answer is in a database you cannot see, it is a question to the owner and not a cut. When it goes, it goes whole.

## Comments and papers

**Narrates** (86%, tool sees long ones). Says in words what the next line says in code; a banner; a doc comment that repeats the name and the types.
**Tells history** (81%, one in five in part; tool). "Used to", "until now", who found it, what was tried. Long comments in the past tense were right to cut about half the time, single words such as "no longer" or "replaced" almost never told anything: they mostly describe today.
Keep: the reason, the trap, the number that was measured, the link to a fault in somebody else's library, the order that matters. Put them in one or two lines in the present tense.
```
Before  /* We used to read the file first and check the size after, which on the night of the
           big import used all memory. Then we tried streaming, which was slow. Now ... */
After   // Size first: a large file read whole uses all memory.
```
Never touch as words: what a tool obeys (`@ts-expect-error`, `eslint-disable`, `#__PURE__`, `@vitest-environment`), licences, and doc comments that a published package shows its users.

**Out of date** (73%; by lines much less). Docs of a plan that was carried out, a command that is gone, a comment that landed over the wrong function (tool: two doc comments in a row).
Correct it when somebody relies on it; delete it when the code says it better. A record of a decision is not out of date because it is old.

## Tests

**Repeats** (85%). Fails for the same faults as its neighbour. Likeness is no proof: tests that looked 60% alike were repeats only one time in five. Name one fault the first would miss and the second catch. If there is none, one goes.
**Restates** (84%). Holds a constant to itself, or tests that the library works.
**Cannot fail** (58%) and **tests its mock** (50%). These cover a hole. Write the real test, or say aloud that the hole is there. Deleting one makes the suite honest and nothing safer.

## Found on the way

**Silent fallback** (22%). `catch { return [] }`, `?? 0` on something that must be there. Somebody sees an empty list where they should see an error.
**Noise in the log** (32%). Look for the opposite too: the error that is not logged.
**Forced type** (almost never slop). `as any` is a question the author did not answer. The type is wrong or the code is.
Put all three on the list of faults, with what a user would see.

## How far to believe the tool

Its candidates held against that same audit, which it was also tuned on, so expect somewhat less elsewhere. "Confirmed" means that a careful reader had marked the same place and a second one had not been able to save it. The rest is not wrong by that: part of it nobody had marked.

| Kinds | Confirmed |
|---|---|
| silenced, never-worn, never-named, only-calls | 85 to 100% |
| never-said, never-given, only-tests, twice-over | 67 to 82% |
| nobody-home, passed-on, another-name | 56 to 68% |
| told-long | 47%: half of these long stories earn their place |
| essay, never-read | 36%: read them, expect to leave most |
| forced-type | 5%: a question about correctness, not about slop |

It saw 18% of all the places the readers found: half of the comments that tell history, two thirds of the pointless exports, four in ten of the unused names, and next to nothing of repeated logic and repeated tests.
