# What the advice rests on

| What was found | Where |
|---|---|
| Two agents with a feature each, merged and tested: about 25% success, roughly half of one agent doing both. In a smaller set, 69% with two agents, 47% with three, 30% with four. | CooperBench, arXiv 2601.13295 |
| Of the failures looked at by hand, 42% came from wrong expectations of what the other was doing, 32% from promises not kept, 26% from poor messages. | the same |
| A plan sent in the first message cut merge conflicts from 52% to 29%. Talking more did not raise success. | the same |
| A manager with engineers in worktrees: 59.1 against 53.1 for one agent on writing libraries from scratch, for $8.13 against $1.89 and 1,583 against 693 seconds. Two to four engineers helped, eight did worse. | CAID, arXiv 2603.21489 |
| Own worktrees beat sharing a folder with rules about who edits what (59.1 against 56.1; 63.3 against 55.5). | the same |
| Patches taken from real projects at random almost never broke each other (1 of 834 runs). Patches that used the same helper while it was changed did in 97% of runs. A message describing the finished change repaired 82% of them. | "Passes Alone, Fails Together", arXiv 2609.25396 |

The last one is why `lanes` looks for shared files and `tell` for changed names: clashes are rare in general and near certain at those places.

These are figures for the models and tasks of those papers. Better models move them. Measure your own: how many branches `train` left off, and how long the crew took against your guess for one agent.
