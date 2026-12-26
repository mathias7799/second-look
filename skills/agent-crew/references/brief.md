# The brief

An agent starts with nothing but this text. Fill in every line, or write "none".

```
Goal: <what is true when you are done, as somebody outside would see it>
Why: <one line, so you can choose well where this brief is silent>
Where: <repository, worktree, branch; work nowhere else>
Yours to change: <paths>
Not yours: <paths>, because <who> is changing them now to <what>. If you need something there, stop and say so.
Settled already: <types, names, routes others build on, with file and line>
Known: <what was found out, what was tried and did not work>
Done when: <the command that shows it, and what it prints>
Leave alone: lock files, generated files, the changelog, version numbers
Not allowed: a longer time limit, a skipped or weakened test, a caught and forgotten error. If that is the only way, stop and say so
Report: DONE, DONE BUT UNSURE, or STOPPED, and then: what you changed for others (names gone, moved or with another shape), what you did not do, what you are unsure of
```

What makes the difference:

- **Say what the others do.** Without it an agent meets a half-made thing and mends it, and now there are two.
- **Point at one place that already does it right.** "Like `src/orders/list.ts`" is worth a page of rules.
- **Give the facts and not your guess.** An agent that is told the cause comes back with that cause confirmed. If you want your guess tested, ask it to disprove the guess.
- **Ask for what is unsure.** Reports sound equally certain about what was run and what was assumed. Ask for the two apart.
- **Say when to stop.** "If the check is still red after three different tries, report what you saw."

## Going on with the same agent

Send a correction to the agent that did the work, and not to a new one: it has read the code already. Start a new one when you want eyes that did not make the mistake.
