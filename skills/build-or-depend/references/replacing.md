# Replacing a dependency with your own code

The danger is not the code you write. It is what the package did that nobody knew it did.

1. **List the calls.** `weigh.mjs <name>` gives the names and places. Read every call: which options, which kinds of input, what is done with the answer, and what happens when it fails.
2. **Pin down what it does.** Write tests for the package as it is used now, before changing anything. Take the inputs from the real calls, then add empty, very long, wrong type, and whatever the package's own tests have for the names you use. Where it does something odd, note whether anything relies on it.
3. **Write yours** to the same shape as the calls, in one file with a name that says what it does. Only the options that are used. If it grows past what the package's part of the source is, stop: the case for writing it has gone.
4. **Run the same tests against yours.** Then compare the two directly on many made-up inputs while both are installed, and look at every difference:

   ```ts
   for (let i = 0; i < 10_000; i += 1) {
     const input = madeUp(i)
     assert.deepEqual(mine(input), theirs(input), JSON.stringify(input))
   }
   ```

   This finds what neither you nor the tests thought of. Take the comparison away with the package; keep the tests.
5. **Change the callers,** take the package out of the manifest, install from clean, build, test. Look at what else left the lockfile: that is the gain.
6. **Say what is not covered.** If yours leaves out a case on purpose, the function's comment says which.

## Taking out one that is not used

1. Search the repository for the name, also in configs, scripts, container files and deploy settings.
2. Ask what needs it as a peer: `npm explain <name>`, `pnpm why <name>`.
3. Take it out, install from clean, build, run all tests, start the program once.
4. One commit for each.

## Changing to another package

The same steps. In between, put your own function in front of the old one and move the callers to that first. The change itself is then one file, and so is the way back.
