---
type: Cairn Feedback
title: "Keep it verbatim" does not say whose words
description: In Ecos, the brainstorm skill's "what was thought" and "Keep it verbatim", with a dictation that asked to think it through together, raised Claude Code's reasoning_extraction guardrail; the note asks the skill to name the user's words as what is copied.
timestamp: 2026-12-08T00:00:00Z
tags: [feedback, cairn]
---

# "Keep it verbatim" does not say whose words

**Movement:** cairn-brainstorm, writing a brainstorm note from the owner's
dictation, in Claude Code, in the adopter Ecos (release 1.2.0).

**Cost:** while the skill was in use, Claude Code raised its
`reasoning_extraction` guardrail. The exact cause is unknown. The likely
reading: the note's section said "The body says what was thought, in the
order it happened" and "Keep it verbatim", without saying who did the
thinking. The owner's dictation ended "L'idée, c'est qu'on réfléchisse tous
les deux sur ça" — let us both think it through. Together they can read as a
request to copy the agent's own reasoning word for word, which is what the
guardrail watches for. What the owner wanted copied was his own passage.

A second gap showed on the same dictation: it marked no start and no end,
and the skill did not say which part of a message is the passage. The
opening sentence only asked for the note, and the last paragraph asked for
technical feedback, which belongs in the reply, not the note.

**Change to Cairn that would remove it:** name the user's words as the thing
copied. Ecos applied, to `skills/cairn-brainstorm/SKILL.md` and
its `.claude/skills/` copy, in "A brainstorm note":

> Record the brainstorm passage the user supplied, in the order they
> supplied it. Preserve any options they rejected and any reasons they gave,
> in their own words.

and, replacing the "Keep it verbatim" rule:

> **Preserve the user's wording.** Copy the user's brainstorm passage
> verbatim, including hesitations and questions. When the user marks no
> start or end, the passage is their whole message, less any sentence that
> only asks for the note. When the user also asks for technical feedback,
> give it in your reply after the note. Add the closing "waiting for" line
> as a separate editorial line, clearly distinguished from the user's words.

The closing "waiting for" line is kept as it was. The specification's
`spec/index.md` carries the same "what was thought" wording where it
describes `project/brainstorm/`, and would need the same change. The first note written under the new wording is Ecos's
`project/brainstorm/2026-12-08-the-scene-as-a-store.md`; whether the guardrail stays quiet on it has not been tested in a fresh
session.
