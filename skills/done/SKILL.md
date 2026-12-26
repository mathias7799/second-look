---
name: done
description: Checks your own change before anybody else sees it. Reads only the lines this branch wrote and finds what was left behind, such as a function that was there already, a copy that lacks the fix the other one has, code and options nothing calls, a test that cannot fail, a colour that does not exist, or comments that tell the story of the change. Then takes the leftovers out and proves that the behaviour is the same. Use before a commit, a pull request, a merge or a hand-over, before saying that a coding task is finished, after an agent or several agents wrote code, and when asked to "check my changes", "clean up the diff", "is this ready", "review this before I push".
argument-hint: "[the branch to compare with, or nothing]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/second-look.mjs" *), Bash(git diff *), Bash(git status *)
---

# Done?

```bash
node "${CLAUDE_PLUGIN_ROOT}/second-look.mjs" branch $ARGUMENTS
```

If that variable is empty, the command lies two folders above this file. Without a branch it compares with the main one, or with the last commit if you are on it.

1. **Read the whole diff once as if somebody else wrote it.** Does it do what was asked, all of it, and nothing besides? A leftover from a first attempt is seen here and by no tool.
2. **Open each finding.** Did you write something that was there already? Use the one that was there. Did a copy get the fix and the other not? That is a fault: say so. Did you leave an option, a text, an export or a test for a plan that changed? Take it out, whole.
3. **Only what this change wrote is yours.** What was wrong before goes in one line at the end, and not into this diff.
4. **After a clean-up, prove it:** `node "${CLAUDE_PLUGIN_ROOT}/skills/cut-slop/scripts/same.mjs" --base <ref>` says which files are the same word for word but for comments, which only lost code, and who still asks for what is gone. Then the project's own checks.
5. **Tests:** if the change could break something that matters, does a test fail when it does? `skills/prove-tests` breaks it on purpose and shows you. No tests here? Then run the thing once yourself, and say that this is all you know.
6. **What is intentional, keep, with the reason:** `second-look keep <id> "why"`. What you fixed is noticed by itself.

End with what changed, what you checked and how, and what you did not. If nothing was found, say that in one line and stop: a small clean change needs no ceremony.
