# Judging what the tools found

## A fault or a choice?

Ask in this order and stop at the first yes.

1. Does it say something? A red button for deleting, a larger size on a television, a quieter style for a second action. Then it is a choice; check that it is made the same way everywhere.
2. Is it written down? A comment, a design document, a commit that gives a reason. Then ask whether the reason still holds.
3. Would somebody notice it going from one page to the next, or with the two beside each other? If not, leave it on a list for the next time that code is touched.
4. Otherwise it is a fault.

## Which side wins

1. What the owner, the brief or the design skill in use has decided.
2. The side that works: contrast that can be read, a target that can be hit, text that fits.
3. The direction the product is moving in. After a redesign the newest kind wins, however few there are of it yet.
4. Only then the most used one, counted by `sheet` on pages people see and not by lines of code.

Two good sides and nothing to choose by is a question for the owner: a picture of both, one recommendation, and what it costs. Your own taste is not on the list. If you think the whole look could be better, say it in one line apart from the findings, and leave it at that unless they ask.

## What each count means

| Found | Usually the cause | Usually the mend |
|---|---|---|
| A class with a colour name that does not exist | copied in from another project, or a token was renamed | the token that was meant. Look at the page first: if nothing is drawn there today, this one comes before the others |
| A colour written out that a token has | written before the token, or copied from a design file | use the token |
| Palette classes beside named tokens | a component copied in, or chart and status colours | the token, unless the colour is there to tell things apart |
| Two colours less than 2 apart | the same colour picked twice | keep one |
| A colour near no token | a missing token, or a picture's own colour | name it if it is used in three places or more, otherwise leave it |
| Many type sizes a pixel apart | sizes chosen page by page | the project's own scale, and the nearest step. A size far from the others is often meant |
| Two kinds that are almost one (`sheet`) | one kind written twice from memory, or a copy changed by hand | the kind most used on pages people see, unless the newer one is where the design is going |
| Several kinds of one button | no shared component, or one with too many options | one component with the few kinds that mean something |
| Two words that look alike and are two ideas (cancel a dialog, disconnect a service) | nothing: the reader needs both | keep both, and see that each is used for its own idea only |
| One idea with several words | each page written by somebody else | one word in a short glossary, then the texts, then a check that holds it |

## Order of work

1. What is broken on a phone: sideways scroll, text cut or printed on text, targets that cannot be hit.
2. Words: cheap to change and seen by everybody.
3. The main button, the field and the dialog: they carry most of the look.
4. Colours and type.
5. Corners, shadows and movement.

Small changes that each can be looked at and undone beat one large restyling. After each, the same sheet again.

## Reporting

For each cause: a picture with both sides, the places, the side that should win, the change, and its size. At the top, the three that matter most. At the end, what is already coherent and what was not looked at.
