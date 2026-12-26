# The way through each kind

## A function that is copied

1. Put the copies beside each other and list every difference, however small. Differences are either faults somebody mended in one copy only, or needs that differ.
2. A fault mended in one: the other copy still has it. That is a bug with a place; say so, apart from the clean-up.
3. Choose the home: the lowest part all callers may import. If there is none, that is the finding.
4. Move the best copy there with a test of the differences. Point one caller at it, run the tests, then the others. Take the copies out.

If joining needs a third argument that only says which caller it is, stop: they are two functions.

## One shape in several places

1. Find the side that is checked when the program runs (a schema that parses, a database table). That one is the source, for it is the only one that can be right by itself.
2. Derive the others from it: `z.infer`, `z.output`, `typeof table.$inferSelect`, `Pick`, `Omit`, a type made from the API's description.
3. Fields that differ come first. Is a field missing on one side sent and dropped, or read and never there? Follow one value from the form to the database and back.
4. A shape across a network must also bear yesterday's version on the other side. Add first, take out later, never both at once.

What is meant to stay apart: what is saved from what is shown, input before it is checked from input after, another firm's API from your own words for the same thing.

## A loop

`map` names the fewest imports to take out. Ways to take one out, the cheapest first:

1. Only types go that way: `import type`. The loop is gone when the code runs. Between packages, move the type down as well.
2. The thing imported is in the wrong place: move it to the part that uses it, or down to one that both lean on.
3. The lower part calls the upper one back: let the upper one hand in a function.
4. They cannot be told apart: they are one part, so join them.

Never by importing later inside a function. That hides the loop from the tool and leaves it for the reader.

## A file that does everything

Long is not the trouble; changing for many reasons is. `hot` shows files that change often, and `git log --format=%s -- <file>` shows why. If the reasons fall into groups, the groups are the new files. If each change is about the same thing, leave it whole.

Move one group at a time, without changing it, and let the old file pass the names on until the callers have moved. Then take that out too.

## Two files that always change together

- One thing written twice: join it.
- A rule both know (a format, a list of names, an order of steps): give the rule one home.
- Two halves of one feature in two places: often fine. Put them closer if nothing speaks against it.
