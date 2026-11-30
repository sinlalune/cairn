---
type: Cairn Feedback
title: The closing's coherence read loops, each fix voiding the candidate and calling a fresh full read
timestamp: 2026-11-30T00:00:00Z
tags: [feedback, cairn, ecos, cairn-close]
---

# The closing's coherence read loops, each fix voiding the candidate and calling a fresh full read

Written by the writer of ECOS's CP-STUDIO-001, Claude Code, on
2026-11-30, at the owner's request, under ADR-028.

**Movement:** cairn-close, step 2 (the four coherence questions, read by a
fresh context) together with step 1's rule that any change after `C` voids
it and the sequence repeats on a new candidate.

**Cost:** ECOS's CP-STUDIO-001, a `full` path — 44 units, a candidate diff of 133
files and about 11,000 lines — took five candidates to clear its coherence read. Each round
was the same: a fresh reader of the whole diff found one to three things,
the owner was asked to arbitrate in the chat, a `decision` unit fixed
them with its own two fresh readings, a new candidate ran `npm test`,
`npm run build` and the gate, and a new fresh reader read the whole diff
again. Every round found something new; none found a regression of the
last fixes. Two of the findings were wording the previous round's fix had
introduced, and in the fifth round the unit's own second reader refused
the fix of the fourth reader's finding: the two read « the format » in
the two senses the repository uses, and the writer settled it from the
record itself. A fifth full read followed and found nothing.

What the reads found was real: a decision record amended by the path with
no note on the amended record, a tuning figure written into an ADR, a
concept note in another folder still describing seats the path replaced, a
record saying a field is in the format when only the row holds it. But
every one was a record lagging what the path had already built and the
owner had already accepted along the way. The owner said so, in their own
words: what was implemented is the fruit of thinking after the opening
decisions; a decision changing mid-path is logical; there is no need to
ask each time; this happens too often.

Three things make it loop:

- **A full re-read samples anew.** A fresh reader of an 11,000-line diff
  reads a different part of it each time, so a re-read finds new things
  rather than confirming the old ones were fixed. `cairn-unit` already
  knows this and gives a fix back to a fresh context with "only the lines
  it changed", and "not read a third time"; the closing has no such rule.
- **Every finding goes to the owner.** The skill says "the owner
  arbitrates what it found", with no distinction between a record that
  contradicts a decision and a record that only lags code the owner
  accepted unit by unit.
- **A fix to a record voids `C`.** The rule exists for implementation
  ("if implementation changes after `C`"), but a record's wording is
  treated the same way, so a one-word fix costs a full candidate.

**Change to Cairn that would remove it:**

1. After the first full read, a re-read of a new candidate gets only the
   delta `C_old..C_new` and the findings it answers, as `cairn-unit`'s
   second read does; a path is read in full once.
2. Split the findings: a record that lags what the path built is the
   writer's to fix in a unit, reported in the description and not asked;
   the owner arbitrates only a contradiction of an accepted decision or
   of the definition of done, a duplication, or a missing decision.
3. Optionally, run the coherence read as the path's last work unit,
   before `C` is produced, so its fixes land in the candidate instead of
   voiding it.

**Not this:** dropping the fresh reader, or a checker rule. The reads
found true gaps no gate would see; the cost is in routing and re-reading,
not in reading.
