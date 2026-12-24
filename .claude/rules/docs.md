---
paths:
  - "docs/**"
  - ".claude/rules/**"
  - "CLAUDE.md"
  - "README.md"
---

# Documentation rules

These apply to `docs/`, the rules files, `CLAUDE.md` and the README. Most changes add nothing to them. A change that makes a sentence false corrects or deletes it.

Before adding a sentence, ask in this order:

1. **Is it already said** in code, a comment, a test, a lint rule, an issue or another doc? Then add nothing, or a link if a reader needs the way there. One exception: when an open issue changes how someone writes code or deploys, the doc keeps one line with the link.
2. **Does it have a nearer home?** Put it there:
   - What one file must do, or must not: a test or lint rule if one can hold it. Otherwise a comment, and only for what the code can't show.
   - How to use a tool: its `--help` or header comment.
   - Work someone intends to do, checks included: one issue for the group.
   - What was done, tried, measured or seen to work: the pull request description or commit message.
3. **Does it fit the file?** If not, leave it out.

What each file holds:

- **A rules file:** instructions to follow, each with its shortest reason. Text a doc refuses doesn't move there.
- **`CLAUDE.md`:** the rules every change needs, where things live, and the index of docs.
- **The README:** what a stranger needs to run, check and understand the project.
- **A file in `docs/`:** only these.
  - A rule several files must keep together, where changing one alone breaks another and no test catches it.
  - A platform or tool trap that someone writing a new file would hit without opening the file that works around it.
  - Steps a person does by hand: our values, the order and the traps. Link to the vendor for the rest.
  - What a domain word means, without its columns, routes, limits or files.
  - A design or brand standard.
  - A limit we accept and don't plan to fix.
  - A row in an existing table of routes, checks or licences.

How to write it:

- Say what is true now. No history, no "so far" or "not yet". Plans go in issues, except the one line question 1 allows, the reserved words in `docs/domain.md` and where a future asset goes in `docs/assets.md`.
- An issue link points to open work or a recorded decision. It never stands in for the reason.
- Don't describe how code runs step by step, or list files a reader can find by opening the folder.
- Don't add a section that collects leftovers, such as "Not checked" or "Things to know".

`docs/database.md` is generated and exempt.
