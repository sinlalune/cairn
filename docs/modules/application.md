---
type: Cairn Module Note
title: The reference tools
description: What lives under tools/ — the checker, the live-view generator, the audit scaffold, the post-mortem reader, the rule-catalogue generator, the greenfield pilot, the initializer and the configuration loader — how they find the specification, and how they are tested.
tags: [module, cairn, tools]
timestamp: 2026-09-15T00:00:00Z
---

# The reference tools

`tools/` is one of this repository's two source roots, and the area this note
covers: dependency-free Node scripts that evaluate the protocol the
[specification](../../spec/index.md) states.

| Tool | Does |
| :-- | :-- |
| `cairn-config.mjs` | validates `cairn.config.json` against `cairn-config.schema.json` before any rule runs; holds the two GitHub functions the post-mortem and the installer import, since it loads no configuration on import and the kit ships it |
| `cairn-check.mjs` | the checker: every blocking and advisory rule, reported by exit code; discovers the two normative layouts ([paths](../../spec/reference/paths.md), [path template](../../spec/reference/path-template.md)) plus read-only `<digits>-CP-*/index.md` compatibility witness inputs for identity, collision, and integrity checks without admitting witnesses as new live registrations; compares append-only and relocated record blobs byte-for-byte and reports unreadable step records and required Markdown reads as `inconclusive` rather than masking mutations or emitting false orphans/passes |
| `cairn-active.mjs` | regenerates the live view of running paths and the roadmap register's state cells — a path's from its `status:`, dated from its journal entry when done; a milestone's from the paths its row names and the table under the heading ending with its short name — or checks the view is current, exiting 1 when it is not, and says a stale cell without refusing it, since neither closing commit may carry the register; reports a roadmap register still carrying the installer's row while any path is registered; refuses to write on malformed/unreadable declarations or duplicate ids/branches to preserve existing single-identity requirements |
| `cairn-audit.mjs` | scaffolds the closing review of one exact candidate: on `pull-request` the request's description, in the order the template gives, with the definition of done read item by item from the record, plain or boxed; on `manual-git` the closing record in the path folder (refusing read-only `<digits>-CP-*/` witness folders and malformed/unreadable declarations or duplicate ids/branches before writing, preserving existing requirements). In both, the coherence section opens on the line naming its reader, carries under each of the first three questions what the tool can see — the decision records the diff touches, the running paths whose `writes:` meet this one's, the architecture pages changed with no record beside them — and asks a deferral for its file under the backlog |
| `cairn-postmortem.mjs` | the mechanical half of a post-mortem; facts only, and no reading of it reaches an exit code; reads the two normative layouts and read-only `<digits>-CP-*/index.md` compatibility witness inputs, preserving exact step bytes and surfacing unreadable files, malformed declarations, or duplicate ids/branches on stderr without throwing |
| `cairn-rules.mjs` | regenerates the rule catalogue and the rule-to-requirement linkage on the [conformance page](../../spec/reference/conformance.md); this repository's, not installed |
| `cairn.mjs` | the `cairn` command: `init` installs the thin kit, `status` reads the lock, `update` rewrites every pristine file and prints what the release changes in an edited one (`--take <path>` hands over the release's version of one), `adopt` turns a lock-less installation into one; the package's, not installed |
| `cairn-pilot.mjs` | the greenfield pilot as a command: drives a throwaway repository from `init` to `done` on one transport — on `pull-request`, the registration too, through a `register/` branch and a merge that keeps its commit — green at every gate, and reports provenance, installed inventory, live-view lines, closure commits, scripted confirmation marker, and protocol files written; this repository's, not installed |
| `*.test.mjs` | the tools' own suite, run by `npm run cairn-test`: the pure half of every rule against `evaluate()`, and adversarial fixtures against real installed repositories |

## How the tools find the specification

The specification lives at `spec/` in the root of this repository, beside its
concept wiki at `spec/concepts/`, which the configuration binds as
`roots.concepts`. The checker's Markdown corpus — the files whose links are
checked and whose links keep a concept from being an orphan — is the
documentation plane, the project plane, `skills/`, `feedbacks/` and the parent of
the concept root, so the specification is read wherever a host binds its wiki; `links` skips the
files and folders the configuration declares under `linkExemptions`, each with
its reason, and they still count as linking a concept. `concept-orphan` and
`concept-growth` read that root **recursively** and name a note by its path
under it — `learning/cache.md`, not `cache.md` — because an adopter's root is
three folders (ADR-011 d2) and two of them may hold the same word. A link
counts as reaching the note only if it reaches the folder the note is in;
`conceptLinkTargets` resolves a link as GitHub does — against the linking
file's folder, or the repository's root after a leading `/` — and keeps it
when it lands under the declared root, whatever the root is named — never
from the frontmatter, which a reader does not follow — and is pure because
the whole of `concept-orphan` turns on it. The rule generator
writes into the conformance page, not into the specification index, which
it would lengthen for no reader.

## The rules

The checker's rules, blocking and advisory, are counted in
[the weight budget](../../spec/reference/conformance.md#the-weight-budget) and
inventoried on the [conformance page](../../spec/reference/conformance.md),
which also records where every 0.2 name went. One invocation form judges a
tree — `cairn-check [--base <ref>] [--branch <name>] [--json]`, and on a path
branch the base defaults to the trunk — and one answers a question and exits:
`cairn-check --scope-digest <record>#definition-of-done`. The configuration is
schema 2.

**The profile line.** Every run reports the enforcement profile and the two
transports the configuration declares — as a third header line, or as the
`profile` object under `--json` — and nothing about the host. The checker
asks the host nothing and makes no network call (ADR-029): the reading of
GitHub's trunk rules that stood behind this line, with the token its workflow
step carried, is deleted, and a fixture proves the run green with `fetch`,
`http`, `https` and `net` made to throw and a token offered.

**What it reads of a path.** The opening acceptance from the record's own
`## Opening acceptance` block; the checkpoint from the resume section; the
registration commit as the trunk commit in which the record became `running`,
and, on `pull-request` registration off a path branch, the commit in the
change under review that declares it, refused unless it is not a merge,
touches the record's folder and the live view alone, is parented on
`base_commit`, and is all the comparison carries;
the branch's tip from the local ref, else `HEAD` when the checkout is detached,
else the remote-tracking ref. The range from a path's base to its candidate is
read as this path's own commits alone, where a draft is resolved by the later
commit that publishes the unit it was drafting, and an edited step record is
answered by a later step of the same path binding the blob it replaces to the
blob it adds. It reports a `running` or `ready` record whose `current_step` is not its last
step file, and refuses nothing for it. It reads the record of the review
movement in the newest unit
kept in a ledger — the unit under review — and reads nothing of that section
beyond whether it is empty. It validates `depends_on:` and knows two routes;
the live-view generator marks each live path unblocked or names what it waits
on.

**What it reads of an integration.** From the same range: the commit in which a
record reached `done`; its isolated closure delta (the single commit's diff,
the working tree changes, a faithful `pull-request` closure merge's second
parent, or on `manual-git` the delta above the clean merge tree), restricted to
that path's closure surface; its declaration fields against the `ready` record
via `closureFieldErrors` (plus unchanged `subject_commit` once declared at
`ready`); whether that commit is a merge object carrying the edit, refused on
`pull-request` integration except for a faithful single-path closure merge
(first parent already containing `C` with current `ready`, second parent one
isolated non-merge closure directly on the first parent, identical tree), while
the `--no-ff` merge remains the integrating unit on `manual-git`; and whether
the `ready` the branch declared is behind it, read from any parent of the
arrival — a merge has two and an octopus more, and the declaration may sit on
any (ADR-027).

**The comparison every other rule inherits.** `comparison` judges the base the
run was given before any changed-file rule reads it. A base that does not
resolve is reported rather than thrown on; a base that resolves to the commit
under judgement is reported too, off a path branch, because a push compared
with itself yields no changed files and every rule keyed on them is skipped
under a green run. Both are `inconclusive`: a reading not made, not a violation
found. Closure follows the configured transport: on `pull-request` the checker proves
the candidate, its closure surface, the opening digest and the trunk drift from
Git and reads no review; on `manual-git` it also reads the closing record.

## The post-mortem

`cairn-postmortem.mjs` prints one line per reading, for one path or for every
path record, and closes on a line saying where the judgement is. The readings
are the ones [ADR-014](../adr/ADR-014-two-tools-of-1-1.md) decision 1 names,
with one widening: it watches the branch for `ready` **or** `done`, because a
branch that declared `done` is the incident a post-mortem is opened for, and a
reading that watched for `ready` alone would answer *not written yet* about it.

The predicates it judges with, and the Git plumbing under them, are imported
from `cairn-check.mjs`: a record's two shapes, its history in a range, the
metadata it declared at a commit, whether a ref exists, the blob that added a
step record. Its own are the rendering of each fact into a line, the two
GitHub readings — a branch's red runs, counting the run it is printed in
when the workflow says that run is red, and how long a request stayed open
or that it was closed unmerged — and what it takes from the working tree
rather than from Git: every path record, and each step's current content.
The remote's slug and the one GitHub request come from `cairn-config.mjs`.

On the trunk it reads the paths whose records changed between `--base` and
HEAD — the arrival the checker judged — and where none changed, prints the
checker's failure against the same base first and no path at all.

## The kit

**What `npx cairn-protocol init` writes.** The reference tools, every skill
under `skills/` — `cairn-update` among them — the folder indexes of both
planes, `feedbacks/` and the project root's `backlog/` with their indexes, and
the host files — the configuration, the bootloader, the binding, the package
scripts, the live view, a module note, the workflow on the `ci` profile and
the request template on `pull-request` integration. What that comes to is
measured by the release and bounds nothing (ADR-022 d2, ADR-031 d1). The
feedbacks index names the type a note carries, `Cairn Feedback`, and how a
note about Cairn reaches the protocol's repository; the backlog index says
what an item file holds and that the path taking it deletes it. A repository
that already has either index keeps its own: the next `update` reports it as
newly managed, and lists it to reconcile where it differs from the kit's.

The documentation plane it writes is the one 1.1 decided: `docs/inputs/` for
what the project had before the protocol, the architecture root with its
index, the modules root, and a concept root of three folders — `cairn`,
`product`, `learning` — each with its own index and none at the root. Every
role root is the one the configuration declares, and is derived under the
documentation root only where none is; the plan refuses itself if a path it
writes below the repository's root falls under no declared root and outside
the kit's own folders — `tools/`, `skills/`, `cairn/`, `.github/`. The
documentation index is the map: it links them and says where a surface page
goes, one per surface as they are written, that such a page opens with one
worked example and links its API's documentation, and that its line goes in
the README where the repository has one.
The configuration declares `transport.registration: manual-git`, the one
registration sequence `cairn-open` ships, whatever `--transport` answers for
`transport.integration`. The bootloader carries the five absolute rules of 1.0
about paths and two that reach a session with no path open: an abstraction
explained persists as a concept note, and an explanation is written for the
reader who is learning it.

**What it does not copy.** No specification: every link it writes into one is
pinned to the commit the kit was cut from, so a repository installed today
still resolves to the text it was installed from.

**The stance and the harness.** At `init`, `update` and `adopt` the kit
fetches Ponytail's two skills, `ponytail` and `ponytail-review`, from the
plugin's latest release on GitHub and installs them under `skills/` as kit
files; the lock names the version and whether this run read it, the pointer
page lists them with it, and `status` prints it. Offline or on a failed fetch
the command says in one line that Ponytail was not read and keeps the copies
the lock owns, each at its bytes on disk and its digest in the lock, so an
edit stays an edit and a copy installed by hand is never claimed; a copy the
lock owns that is gone keeps its lock entry, and `status` and that `update`
name it missing until a run that reads Ponytail restores it — nothing at a
first `init`; `status` never fetches and plans with those copies. The
stance is never copied from the package's own tree, which in this repository
is an installation that holds one. `CAIRN_PONYTAIL` names a local copy of
the plugin's repository to read instead, which is how the suite runs with no
network.
Every skill under `skills/` — the kit's and the stance — is also written to
`.claude/skills/`, where Claude Code loads skills: a copy, owned by the lock
like the original, since a link is a second thing to digest and breaks on a
Windows checkout. Codex reads `AGENTS.md` and needs no second location.

The two files ADR-013 offered for removal are kept, each
for its own worth and neither for a number — the configuration schema, which
no tool reads but every editor does, on the one file an adopter hand-edits;
and the project plane's index, because the manifesto commits to a tree where
every folder is navigable from its index.

**What the installation knows about itself.** `cairn.lock.json` records the
digest of every kit file as the kit wrote it, which is what lets `status` tell
an edit from an installation and `update` rewrite the first and keep the
second. Two digests are deliberately of the host's own content — the live
view as its generator wrote it, and the host's configuration as `update` and
`adopt` migrate and write it — and the lock names them under `hostBaseline`, so
`status` reads them as `host` and *pristine* means *what the kit wrote* for
every other file. Every page the kit generates is stamped with the day the
release was cut — the stamp's, else the source commit's — so two runs of one
release on two days write the same bytes and the lock does not move on the
clock. `cairn/README.md` is generated at `init` and at every `update` and
nothing on it is written by hand: the installed release and the commit it was
cut from, the release notes, the six chapters and the skills linked at that
commit, every file the kit owns, the files the repository declined, and the
files an update could not rewrite. `status` prints the release notes' link at
the package's commit under the line that says a newer release exists, and
says so when the package is older than the installation instead. The chapters
are six headings of one page, so each is linked at its own anchor, slugged
from its title rather than written out beside it. The bootloader's *start
here* list ends on it.

**What `update` does, and what it refuses.** A file that still holds exactly
what the kit wrote is rewritten when its template changed — whoever owns it,
because pristine means nothing of the adopter's is in it and a review would
protect nothing. An edited file is never rewritten: `update` prints what the
release changed in it, using Git's own `diff --no-index` against the template
in a temporary file rather than a diff written here, and ends its report with
the files to settle by hand. The pointer page carries that same list to disk,
so the work outlives the terminal. A host file the repository had before the
kit carried it is kept, reported as newly managed, and on that list when it
differs from the release's. `update --take <path>` replaces one named edited
file with the release's version, shows the lines it discards, moves that
file's lock entry with it, and touches nothing else but the pointer page,
which follows it. It refuses a path
the **lock** does not carry: the plan says what the release would install,
the lock says what this repository received, and `init` skips a
`package.json` the adopter already had — so taking "the release's version"
of that would overwrite a real manifest with the kit's template.

`update --decline <path>` names a host file the kit must not write, now or at
any later update — the configuration excepted, which every tool reads. The
lock keeps the name in `declined` and no digest for it, so `status` reads the
file as declined rather than missing, whether the repository deleted it or
kept its own; the name stays through a release that does not carry the file,
so one that brings it back does not write it. `update --take <path>` takes a declined file back: it writes the
release's version and moves the name out of `declined`; for a name the
release does not carry it only moves the name, so the next release that
carries the file writes it.

A file counts as **to reconcile** while it is kept and what is on disk
differs from the release's template; the live view never does. That is a
fact about now, recomputed each run, rather than a comparison with the lock:
the lock records what the kit *would* have written, so a second update at the
same release would find it equal to the template and drop a file nobody had
settled. `status` and `update` build their plan through one function and read
it through one predicate, which plans the pointer page's lists and reads the
plan again — so `status` names no rewrite `update` will not make, and the
page lists exactly what the report does.

**What `init` and `adopt` refuse.** `adopt` refuses `protected` beside
`manual-git` registration from the two declarations alone. On `manual-git`
registration both read, once, whether the trunk requires a pull request of
the owner: the trunk's rulesets on GitHub, with `GITHUB_TOKEN`, `GH_TOKEN` or
`gh auth token`, a ruleset that requires a request refusing unless it lets
this owner bypass it always or does not apply to them. Other rules that can
turn a push away — required checks, restricted updates, classic branch
protection — are not read, and a reading that finds no ruleset in the way
says in one line that those were not read. The refusal names the two ways out — a bypass,
or `pull-request` registration, which `init` takes as `--registration`.
Without a remote, a remote on GitHub, a token or an answer, the command says
in one line that it did not read and writes what was asked. The checker is
not touched: the reading is the installer's, at the owner's terminal, before
a file is written.

**What `adopt` does.** It is the migration from a 0.2 installation: it keeps
the host's answers, replaces the tools, adds the skills, and reports the
shapes the kit no longer defines rather than deleting anything of the
adopter's. Under that list it names the manifest and the workflows that
still call a stale file — a path, a glob that matches one, or one
`npm run` of a script that does; a stale page is never counted as called —
and says the gate is red until they go. A Markdown file of either plane whose
relative links resolve nowhere is reported as a shape that wants a
`linkExemptions` declaration, its links read as the checker's `links` rule
reads them and a link to a file the adoption writes counting as resolved. The
lock it writes digests the migrated configuration it actually wrote, not the
one a fresh install would have generated, so the next `status` does not call
an untouched file edited. `update` and `adopt` both plan from
the host's own declaration, so a repository that declared `pull-request`
registration keeps it, and the binding generated beside it — which prints both
transports — never contradicts the file it sits next to.

**The two host files an adopter's host reads.** The workflow matches this
repository's own where the two are meant to: the push trigger on the trunk
alone, the base per event, set once on the job so the checker and the
post-mortem read one range, the post-mortem step that runs on the checker's
failure, says the run is red and posts once on the request, and actions at
versions that run on Node 24. It differs in one place, and the test
says so — this repository runs its own suite before the gate, and the kit
installs no suite and names none. The request template opens with the three
plain lines and the surface link, then the definition of done item by item,
before the ledger; its *Coherence* section opens with the line naming the
reader, as this repository's does, and every blank in it is backticked, so
the forge strips none as an HTML tag — a test asserts no bare one survives.
The pilot's record writes its definition of done as a plain list;
`cairn-audit` reads such a list as it reads a boxed one (ADR-042).

The checker's path readers accept the two normative layouts — flat `CP-<id>.md`
and folder `CP-<id>/index.md` ([paths](../../spec/reference/paths.md),
[path template](../../spec/reference/path-template.md)) — and also read existing
`<digits>-CP-*/index.md` records as read-only compatibility witness inputs only.
Witnesses are checked for identity, duplicate-id/branch collisions, and record
integrity across all four readers, never written or renamed, and never admitted
as new live registrations under either `manual-git` or `pull-request`
registration. Any permanent decision on keeping or retiring that witness layout
belongs in a separate ADR outside this module note.

[`cairn-pilot.test.mjs`](../../tools/cairn-pilot.test.mjs) also exercises offline
update-through-closure fixtures built from the `1.2.0` tag
(`d6183c084ada77f32ebfe34b062c2b4bbc0bc333`) via `git archive` (no network, no
vendoring, installer unchanged). Both pristine and locally customized
installations open an update path under `1.2.0` and run it through closure
under the candidate checker, integrating on `manual-git` with
`git merge --no-ff --no-commit` so `status: done`, the regenerated live view,
and a non-circular journal entry (`trunk_before` instead of a self-SHA) land
inside the merge commit itself, gated against the pre-merge trunk `--base` (and
likewise in `cairn-pilot.mjs` for `manual-git` without changing `pull-request`
semantics). An adverse check confirms a committed `manual-git` merge missing its
journal entry is refused by `journal-entry`. On every arriving `done`, `journal-entry` reads committed closure evidence from the closure commit's exact Git tree (`loadJournalAt(commit)` and committed-only `closureDeltaFiles(commit, parents)`), requiring the new journal entry to persist byte-identical at `HEAD`, keeping dirty-tree refusals via `pendingWorkingFiles()` on `acceptance` and preserving legitimate pending pre-commit checks when no `done` commit exists yet. Non-array `closureFiles` (`null` or `undefined`) is reported as `inconclusive` with no fallback to historical journal matches. It validates the new matching journal entry's exact `cairn.subject_commit`, and on `pull-request` validates `cairn.integration_commit` as the first-parent trunk commit that actually brought candidate `C` onto the trunk — verifying `trunkPoint` unconditionally against actual trunk candidates (`TRUNK_BASE_CANDIDATES`), supporting delayed closures, preserving `manual-git` non-circular journals and existing historical entries, and reporting shallow/truncated history or unreadable git/journal evidence as `inconclusive`. Pre-update evaluation runs the
candidate tools from a disposable copy of the repository because
`tools/cairn-config.mjs` resolves `REPO` from `import.meta.url`.

Observed baseline discrepancies in the unchanged current installer's update
preview (recorded findings, not contract guarantees): `cairn.lock.json` is
always rewritten though omitted from `action: 'write'`,
`project/coding-paths/ACTIVE.md` appears under `action: 'keep'` with
`reconcile: false` after registration even though `applyUpdate` runs
`generateView()`, and a pristine `.claude/skills/<name>/SKILL.md` copy is
overwritten independently when its `skills/<name>/SKILL.md` twin is kept with
local edits. Updating from `1.2.0`'s stamped date (`2026-09-29`) to a newer
commit date also rewrites pristine host index and module files whose
`timestamp:` frontmatter follows `releaseDay()`. A separate fixture demonstrates
an incompatible active-path hold between two explicit rule sets with no
transition agreement: the hold is a procedural review decision made before
writes, not an automated check enforced by the kit.

`cairn-check` also narrowly admits a 2-parent `pull-request` closure merge via
`faithfulClosureMergeState()` only when its first parent already contains
candidate `C` and currently declares `status: ready`, its second parent is one
isolated non-merge closure commit whose sole parent equals that first parent,
and the merge tree equals the second parent's tree (`inconclusive` when Git
evidence is shallow or unreadable).

Relevant reader, compatibility, and fixture suites:
[`cairn-check.test.mjs`](../../tools/cairn-check.test.mjs),
[`cairn-active.test.mjs`](../../tools/cairn-active.test.mjs),
[`cairn-audit.test.mjs`](../../tools/cairn-audit.test.mjs),
[`cairn-postmortem.test.mjs`](../../tools/cairn-postmortem.test.mjs),
[`cairn-fixture.test.mjs`](../../tools/cairn-fixture.test.mjs),
[`cairn-pilot.test.mjs`](../../tools/cairn-pilot.test.mjs),
[`cairn-cycle.test.mjs`](../../tools/cairn-cycle.test.mjs)
(the `CP-CAIRN-021` apples-to-apples baseline suite running the same bounded
`src/clamp.js` defect and `node:test` check across `git-review`, pinned
`cairn-1.2.0`, pinned `post-020-host` `42be70f`, and a local `experimental`
harness with shared pre-edit openings, concurrent-entrant conflict checks
reusing `patternsMeet`, automatic tool-invocation event counts in pinned
regimes separate from scripted decisions and unavailable real prompts/hosted
metrics, lost-working-copy recovery from bare Git refs, review-lifecycle
guards (unique requests, nonblank distinct participants, exact five-field
request-to-verdict matching including transcripts, append-only blob checks,
strict-ancestor vs grouped-publication receipt-ref order proofs, duplicate
in-flight orders, altered/fabricated transcripts, stale/late verdicts,
self-reviews, unknown statuses, and post-candidate
product/help/docs/unclassified-metadata edits), delegated integration guards
(reusing recovery restrictions with a shared vocabulary covering `*`,
`integrate`, `merge-to-main`/`merge`, and known effects — failing closed on
unknown or invalid owner restriction entries while allowing an authorized merge
under a known `deploy`-only hold — unresolved-draft history replay with no blanket metadata exemption, fresh
`fetch --prune` removing stale tracking refs distinct from revocation, and
review-lifecycle proofs; verifying exact candidate, scope digest, `writes:`,
unrelated vs overlapping intervening trunk changes, missing/inaccessible/unknown-validity
proofs, later restrictions, `manual-git` revocation replay when a parent preserves
an earlier approval, and separation of merge from deploy or bundled unauthorized
effects before any remote side effect), post-integration and journal verification
across `manual-git` and simulated `pull-request` (evaluating freshly initialized
bare remote readers with no working tree or local branch state; anchoring
post-merge recovery solely in the actual `origin/main` first-parent integration
merge and its immutable second parent `parents[1]` — never the mutable
`origin/path/<id>` tip, including when a `pull-request` journal is pending,
after branch deletion, or after later unrelated branch notes — while preserving
pre-merge missing-branch refusal; binding exact reviewed candidate, full
`git merge-tree --write-tree` landed-tree fidelity against `parents[1]`
including validated metadata with only the `manual-git` journal exception,
strict boolean requirement flags, and transport-specific committed journal
evidence — non-circular `trunkBefore` inside the `manual-git` merge commit vs
separate post-merge `pull-request` commit naming `integrationCommit`;
distinguishing `not-integrated`, `integrated-journal-pending`,
`integrated-journal-committed`, `deferred-observation-pending`, `distributed`,
and `complete`; and proving repeated resume triggers neither a second merge nor
premature closure across missing, altered, deleted, corrupt, or mismatched
evidence, silent merge edits, and unrelated later trunk work), protected-trunk
closure variant comparison on a disposable bare remote whose `pre-receive` hook
refuses non-merge pushes to `refs/heads/main` (proven with negative tests
before opening, closure, and journal publication; comparing Variant A
evidence-only `close/*` PR — genuine pinned `1.2.0` `d6183c08` blocking
`acceptance` refusal with `bypassRequired: true` versus `post-020-host`
`42be70f0` ADR-048 admission with `bypassRequired: false` on the exact same
landed history, plus 6 adverse controls and fresh-clone concordance — against
Variant B closure derived from the integration merge and durable evidence
reusing S08/S12 helpers plus a new `unresolved-draft` guard in
`evaluatePostIntegration` on `mergedTip`, with 7 adverse controls covering
tampered merge trees, absent candidates, pre-merge merged `REV-01` revocations
(not post-merge revocation replay), unresolved drafts on `mergedTip`, pending
observation/distribution obligations, and pre-merge self-review refusal; install the hook before opening in both variants with
upfront negative tests and non-bypass `register/*` merges, assert exact
counted metrics, and measure that a direct plain `pull-request` journal push is
also rejected by the hook so `pull-request` Variant B still requires a `--no-ff`
journal merge whereas `manual-git` lands its journal inside the single
integration merge; reporting local hook simulation, live GitHub rulesets,
required checks, merge-button semantics, and human time savings honestly as
`simulated`/`unavailable`), and no active kit changes), and
[`cairn-protected-closure.test.mjs`](../../tools/cairn-protected-closure.test.mjs)
(the pinned `940708e04bc891c158c09d128e4c8c1190fd3921` baseline-vs-candidate
suite for `CP-CAIRN-020`, covering registration, closure surface/field
protection, exact Git-tree journal references, faithful PR closure merges,
preserved `manual-git`, and fresh-clone concordance using local `pre-receive`
hooks — not a live GitHub ruleset/check proof).

## Experimental cycle synthesis (`CP-CAIRN-021`, S14)

**Verdict (owner decision: *Consigner l’échec et terminer le bilan*):** the
experimental derived-from-merge closure variant (Variant B) **fails the
recommendation threshold** and is **not adopted**. The active kit, checker,
rules, and skills remain unchanged; the current ADR-048 evidence-only `close/*`
closure PR (`42be70f01e0e7a15440a9d341685131d94013566`) is retained. Per the
owner's decision, no prototype repair was applied to `evaluatePostIntegration`
or `resumePostIntegration` in `tools/cairn-cycle.test.mjs`. A documented
negative result retains the current rule rather than authorizing adoption.

### Reproduced Variant B safeguard failures (not green guarantees)

Alongside the S13 Variant B positive controls, S14 records two reproducible
real-history negative cases against a clean control on a bare remote with a
`pre-receive` hook rejecting non-merge pushes to `refs/heads/main`:

| Case | Independent violation proof on `origin/main` | Observed `resumePostIntegration` verdict | Classification |
| :-- | :-- | :-- | :-- |
| Clean control | `src/clamp.js` equals `FIXED_CLAMP_JS`; `node --test src/clamp.test.mjs` passes; no `REV-01.json` | `ok: true`, `state: 'complete'`, `closureReady: true` | Clean baseline |
| PR `journal/*` merge also reverting `src/clamp.js` to `SEED_CLAMP_JS` | `src/clamp.js` on `origin/main` equals `SEED_CLAMP_JS`; `node --test src/clamp.test.mjs` fails (`ok: false`) | `ok: true`, `state: 'complete'`, `closureReady: true` | **Failed safeguard** (false green) |
| `DEL-01` revoked by `REV-01` on trunk before integration; simulated external merge lands branch, then clean `journal/*` merge | `executeDelegatedIntegration` refuses (`approval-revoked`, `integrated: false`); `REV-01.json` revoking `DEL-01` exists on `origin/main` | `ok: true`, `state: 'complete'`, `closureReady: true` | **Failed safeguard** (false green) |

Both failures share the same root cause: `evaluatePostIntegration` anchors its
landed-tree check only at `integrationCommit` against `parents[1]`, never
verifying subsequent `journal/*` merge commits on `origin/main` and never
replaying `approvals/` revocations against `origin/main`. S13's `withdrawn`
control only exercised pre-merge `executeDelegatedIntegration`, and S13's
`self-review` control left the branch unmerged — neither proved post-merge
safeguarding.

### Cross-regime comparison (unprotected vs protected kept separate)

All figures below come directly from the recorded disposable-repository runs
(`S01` and `S13`). Commits and pushes are never conflated; `protocolPrompts`
and `publications` are reported as `unavailable` where not directly instrumented;
all automated actors are `scripted`/`simulated`.

**Unprotected `pull-request` baseline (`S01` harness after `S02` shared-opening fix, no `pre-receive` hook):**

| Regime | Commits | Remote content pushes | Branch deletes | Trunk writes | Protocol artifacts | Human decisions | Observed fixture events | Real prompts / site deployments / time savings |
| :-- | --: | --: | --: | --: | --: | :-- | --: | :-- |
| `git-review` | 2 | 2 | 0 | 1 | 0 | 1 (scripted) | 0 | `unavailable` |
| Pinned `cairn-1.2.0` (`d6183c08`) | 6 | 5 | 1 | 3 | 4 | 2 (scripted) | 12 | `unavailable` |
| `post-020-host` (`42be70f0`) | 6 | 5 | 1 | 3 | 4 | 2 (scripted) | 12 | `unavailable` |
| `experimental` (shared pre-edit opening, no opening re-confirm, no intermediate narrative) | 4 | 3 | 0 | 2 | 2 | 1 (scripted) | 2 | `unavailable` |

**Protected-trunk bare remote (`S13`, `pre-receive` hook rejecting non-merge pushes to `refs/heads/main`):**

| Variant | Commits | Remote content pushes | Branch deletes | Trunk writes | Authored artifacts | Bypass required | Verdict |
| :-- | --: | --: | --: | --: | --: | :-- | :-- |
| Variant A — `1.2.0` (`d6183c08`) evidence-only `close/*` PR | — | — | — | — | — | **Yes** (`acceptance` blocking) | Refused (comparison baseline) |
| Variant A — `42be70f0` (ADR-048) evidence-only `close/*` PR | 7 | 6 | 0 | 3 | 4 | **No** | Admitted; 6/6 adverse controls refused; retained |
| Variant B — `pull-request` (`DEL-01` + `journal/*` `--no-ff` merge) | 11 | 8 | 0 | 4 | 6 | No (local hook) | **Failed** (2 S14 false greens; more writes/commits/artifacts than A) |
| Variant B — `manual-git` (single merge carrying journal) | 7 | 4 | 0 | 2 | 5 | No (local hook) | Incomplete / **not recommended** (same post-merge revocation gap) |

### Controls, shifted costs, recommendation threshold, and limits

- **Non-equivalent controls:** `S01` ran without a `pre-receive` hook; `S13`/`S14`
  ran with one. In `S13`, Variant A tested genuine pinned `cairn-check.mjs`
  verdicts (`1.2.0` vs `42be70f0`) while Variant B tested the custom
  experimental prototype (`evaluatePostIntegration`/`resumePostIntegration`).
  Direct plain `pull-request` journal pushes were rejected by the hook, forcing
  Variant B `pull-request` to land its journal via a `--no-ff` merge commit —
  increasing commits (`11` vs `7`), remote content pushes (`8` vs `6`), trunk
  writes (`4` vs `3`), and authored artifacts (`6` vs `4`) relative to
  Variant A. Costs were **shifted, not removed**.
- **Missing upfront closure proof (Variant B):** opening feasibility via
  `register/*` merge was proven upfront, and direct plain journal pushes were
  proven rejected, but Variant B did not establish an upfront non-bypass
  post-integration closure proof comparable to Variant A's real checker check on
  the landed closure tree.
- **Recommendation threshold:** on the simple bounded correction, the
  `apples-to-apples` suite showed fewer commits (`4` vs `6`), protocol
  artifacts (`2` vs `4`), and observed fixture events (`2` vs `12`; real human
  prompts remain `unavailable`) when dropping the redundant opening
  confirmation and intermediate narrative in an unprotected single-pass
  harness, and `S04` showed bare-remote recovery worked only after persisting
  `scopeText` bound to `scopeDigest` (two fresh-session blind handoff reads,
  distinct from scripted actors). However, under protected-trunk closure,
  Variant B failed authorization and integrity control (both S14 false greens)
  and added ceremony on `pull-request`. **Decision: retain the current rule
  and ADR-048 closure PR.**
- **Explicit limits:**
  - The bare-remote `pre-receive` hook only refuses pushes to `refs/heads/main`
    with fewer than 3 `git rev-list --parents` tokens (i.e. it accepts any local
    merge commit push). It is **NOT** proof of live GitHub rulesets, required
    status checks, or merge-button semantics.
  - All approvals, delegations, revocations, reviews, and transport events in
    automated tests are `scripted`/`simulated` (only the two `S04` blind reads
    used fresh independent sessions).
  - Live GitHub Pages deployment counts (`publications`), `protocolPrompts` in
    `S13`/`S14`, and `humanTimeSavings` are `unavailable` and never inferred
    from automated runs.

## Experimental coordination fixture (`tools/cairn-coord.test.mjs`)

[`cairn-coord.test.mjs`](../../tools/cairn-coord.test.mjs) runs `31` automated
tests on disposable Git repositories outside `package.json`'s `"files"` delivery
list. Active kit tools (`tools/cairn-check.mjs`, `tools/cairn.mjs`), installed
skills, workflows, ADRs, and specification remain untouched.

### Skill discovery, local composition, and updates (`M01`–`M05`, `M10`, `D05`–`D09`)

- **Shared index & unified resolver:** `buildSkillIndex` reads repo-local
  `SKILL.md` frontmatter directly with provenance (`gitCommit`, `sha256`),
  access prerequisites, and explicit precedence — no parallel catalogue, no
  personal `HOME`/`XDG_CONFIG_HOME` config, and no automatic installation.
  `resolveMethod` is the sole authority reading current files, exact-scope
  `project/skill-precedence.json`, and current `availableTools`;
  `project/skill-index.json` is a discovery aid (`stale` flag only).
- **Local methods & updates:** `D05` deduplicates checks only on identical
  result and conditions while retaining `keyboard`; `D06` rejects scoped
  overrides that weaken `independent-review`; `D07` blocks only the affected
  unavailable local method; `D08` (`applyExperimentalUpdate`) updates only
  proven pristine managed files under `skills/` (unknown baseline or
  project-owned paths preserved byte-for-byte; guarantees credited only from
  currently `resolved` kit providers or explicitly authorized, scoped project
  supplements) — distinct from the unchanged
  `tools/cairn.mjs` installer; `D09` proposes improvements without installing.

### Action eligibility, causal review evidence, and consultation (`D01`–`D04`, `D14`–`D15`, `R04`, `R06`)

- **Separated interpretation & authorization:** `authorizeAction` separates
  scripted reader interpretation (`scripted-reader`) from deterministic
  authorization (no keyword classifier, no default-to-edit, literal `=== true`
  mandate + matching scope + resolved required method for edits; `D04` refuses
  unexecuted checks when active tools lack prerequisites).
- **Causal Git evidence & single decision:** `readReviewGate` inspects real
  Git blobs and strict ancestry (`--full-history`, `git merge-base --is-ancestor`)
  keyed by `(requestId, resultDigest)` — never commit subjects, timestamps, or
  `refs/remotes/*` caches (offline `'none' | 'committed-local'`).
  `readValidatedClearance` layers on `readReviewGate` (no parallel gate) and
  checks every originating `requested`/`cleared` pair in Git history (including
  merge-reopened requests), clean `HEAD:project/review-request.json`,
  single-originating-revision `project/mission.json` (`readMissionBase`), and
  `--full-history` `Cairn-Session:` contributors across non-metadata files
  (`candidateContributors`). Bare `status: 'cleared'`, adverse
  `changes-requested`, wrong/conflicting/missing designations, orphan
  clearances, deletion-after-invalid-clearance, uncommitted approvals, dirty
  candidates, unattributed in-mission commits, and merged reviewer edits all
  fail closed; clean legacy non-mission records without review fields are
  explicitly tagged `legacy-simulated`.
- **Unified across three surfaces:** `authorizeAction`, `verifyHandoff`, and
  `guardedScopedWrite` all reuse `readValidatedClearance`. For exact matching
  shared records carrying incomplete, adverse, or non-shallow `--full-history`
  pending evidence (`await-review`, never equating two `null` proofs),
  `verifyHandoff` permits read-only consultation (`status: 'shared-hold'`,
  `readOnlyConsultation: true`, `clearanceSource: 'none'`, explicit
  `holdReason`) while blocking handoff, resumption, duplicate requests, and
  product/doc edits (including on fresh remote clones). For mission/review-field
  records, only validated favorable evidence yields
  `verified-shared`/`proven-shared` (`never-requested` stays
  `verified-shared`/`'none'`, `legacy-simulated` stays tagged);
  shared evidence never infers writer rights (`authorizesWrites: false`).
  No-subagent handoff (`buildNoSubagentHandoff`) preserves
  `handoff-pending-review` with `reviewCompleted: false`.

### Delegation, single-writer, returns, budget, and scope (`M06`–`M09`, `R04`–`R06`, `D10`–`D13`, `C03`–`C06`, `C09`)

- **Single-writer & cross-process lease (`M06`, `R05`, `C04`):**
  `initWriterLease`, `transferWriter`, and `guardedWrite` bind writes to
  canonical per-worktree state (`.git/cairn-writer-lease.json`) with atomic
  `openSync(..., 'wx')` locking. Unresponsive writers leave published state
  readable without presuming unpublished drafts. `S15` runs two **cooperative
  standalone** Node child processes sharing one canonical worktree (distinct
  from `S24`'s **linked `git worktree`**), rejecting stale `structuredClone`
  leases, mismatched roots, and spoofed `msg.actorSession` (workers bind
  mutations to immutable `SESSION_ID` argv).
- **Relay cascade (`M07`, `D13`, `C09`):** `evaluateCascade` runs three real
  Node child processes (`primary`, read-only `third`, independent `parallel`)
  with immutable `SESSION_ID` argv, IPC sender-channel binding, stop
  generation, and zero sleeps. Required actors and pending ops derive from
  recorded `delegations` and `ops`; `primary` originates addressed
  `relayFrames` that the coordinator withholds then routes unchanged; spoofed
  and stale acks fail; retriggered `start-op` and post-stop `parallel` writes
  are refused; local completion never claims global success while `parallel`
  runs.
- **Returns, independence & no-subagent handoff (`M08`, `M09`, `D14`, `D15`):**
  Version-bound return checks reject late, unversioned, mismatched, and adverse
  returns; prevent duplicate requests after recovery; block role-renaming and
  contributor-becomes-reviewer (including merged side branches) until a
  distinct fresh reviewer approves; and preserve pending state on no-subagent
  handoff. Separating new out-of-scope suggestions from deviations, `R07`
  handoff-note enforcement, and mechanically withholding realization
  conversations from reviewers remain **untested** in the fixture.
- **Shared paid credit (`M06`, `D11`, `C06`):** `reserveSharedCredit`,
  `confirmSharedCredit`, and `lookupVersionResult` coordinate two real Node
  child processes across distinct disposable missions via an atomic
  `budget.lock` (`EEXIST` returns `'lock-busy'`, lookups fail closed to
  `null`). Credit is reserved on disk before mock dispatch (`calls.log` count
  `1`, `reservedBeforeDispatch: true`), pending reservations block `M2` and
  restarted `M1`, wrong/duplicate confirmations cannot free credit, exhaustion
  blocks newer version `vA2` without substituting `vA`, and free work proceeds.
- **Paired `D10`/`D12`, `R04`, `R06` & `C05`:** On identical disposable
  Git repos varying only the mandate path boundary, `D10` passes with one
  writer (`0` implementation delegates from `dispatchImplementation`), locks
  candidate edits during `await-review`, allows independent parallel work in a
  **linked `git worktree`** (`git worktree add -b parallel-work`) without
  altering the reviewed digest, clears via one fresh `S-rev-1` approval
  (`dispatchIndependentReview`), and unlocks after committed validated
  approval. `D12` stops before writing forbidden shared `src/shared/clamp.js`
  (`forbiddenPaths` overrides `allowedPaths`, bytes unchanged, `1` narrow
  scripted escalation, zero live owner calls), passes via local adaptation in
  `src/app.js`, and continues unaffected work in `src/unrelated.js`.
  Automated updating of declared file lists for unlisted in-mandate files
  remains **untested**.
- **Bounded adverse correction & historical independence (`S30`):** Only a
  valid, independent, committed `changes-requested` verdict with a non-empty
  `findingId` permits bounded corrective writes inside the existing mandate via
  `guardedScopedWrite(..., { correctionFor: { requestId, resultDigest, findingId } })`.
  General resume (`authorizeAction`), duplicate review requests on an unchanged
  digest, scope expansion (`forbiddenPaths`/unlisted paths), and favorable
  handoff (`verifyHandoff`) remain blocked. Old adverse verdicts stay preserved
  in Git history and are cleared only by an explicit `supersedes` link
  (`requestId`, `resultDigest`, `findingId`, strict ancestry, new digest,
  distinct fresh non-contributor reviewer across multi-hop chains).
  `candidateContributors(repoDir, targetRef)` evaluates reviewer independence
  at each approval commit while still checking cleanliness and attribution at
  `HEAD`.
- **Positive guarantee coverage & enforced update validation holds (`S31`, `D06`/`D08`):**
  `entryResolution` requires positive `guarantees:` coverage of mandatory
  project-override floors (`cairn-unit` requires `independent-review`) and
  never trusts absence of `drops_guarantees`. `applyExperimentalUpdate` derives
  new requirements directly from incoming kit frontmatter vs pre-update on-disk
  `SKILL.md` frontmatter, preserves customized and unmanaged files
  byte-for-byte, separates `declaredCapabilities` from `checksPerformed` (`[]`),
  credits only resolved kit providers or explicitly authorized, scoped,
  currently resolved project supplement providers, and persists merged
  `project/validation-holds.json` (in `S32`, in-mandate preparation proceeds
  with `validationStatus: 'held'` while `verifyHandoff` /
  `evaluateAffectedValidation` enforce the affected validation boundary).
- **Affected validation boundary & authorized composition (`S32`, `D06`/`D08`):**
  `VALIDATION_HOLDS_REL` and `VALIDATION_CHECKS_REL` are excluded from
  `candidateResultDigest` (`REVIEW_METADATA_FILES`) so validation evidence
  never changes its own candidate digest. In-mandate preparation proceeds
  consistently across `authorizeAction` and `guardedScopedWrite` while
  surfacing `validationStatus: 'held'` (keeping pending/adverse/bounded
  correction review protections intact). `evaluateAffectedValidation` (wired
  into `verifyHandoff` across local and fresh clones) requires a live
  authorized provider AND a committed observed `passed` proof in
  `project/validation-checks.json` matching the exact current `resultDigest`.
  `buildSkillIndex` permits explicitly authorized, scoped, currently available
  composition (`composedBy`) when a project override omits (never drops) a
  required guarantee; capability composition never substitutes for an
  independent verdict.
- **Persistent validation obligations & non-replayable observed checks (`S33`, `D08`):**
  `evaluateAffectedValidation` unions `project/validation-holds.json` across
  full Git history (`git log --full-history`) plus the working tree so
  committed deletion or empty replacement (`held: []`) never clears an
  obligation. `runObservedValidationCheck` executes a real deterministic local
  subprocess (`spawnSync`), recording `exitCode`, `outputSha256`, unique
  `runId`, `supersedesFailureSha`, and
  `provenance: 'cooperative-local-subprocess'` (explicitly distinct from
  cryptographic authentication). Bare scripted `{ observed: true }` blobs,
  replayed `runId`s, and restored prior `passed` blobs after a failure are
  refused until a genuinely newer observed passing run links to the failure
  commit.
- **Single rerun clearing merged concurrent failures (`S34`, `D08`):**
  `runObservedValidationCheck` accepts optional `supersedesFailureShas`
  alongside scalar `supersedesFailureSha` (single-link compatible; conflicting
  mixed usage fails closed). `evaluateAffectedValidation` requires strict
  ancestry of all exact failures and exact, duplicate-free set equality
  against all `leafFailures` (rejecting missing, partial, duplicate, or foreign
  references). Verified in a real Git merge inheriting one evidence file
  (`-X ours`), using a real Node subprocess comparing `src/app.js` against an
  external disposable rule JSON with boundary execution counting across local
  and fresh clones. Cooperative provenance limits remain unchanged.
- **Explicit owner-reported recurrence suggestions (`S35`, `D09`):**
  `suggestFromOwnerRecurrence` reacts only to `signal.explicitRecurrence === true`
  (no mining, no threshold, no new registry), separates
  `interpretationSource: 'scripted-reader'` from live `sourceLookup: 'live-project-and-kit'`
  via `buildSkillIndex` (never trusting `signal` or a stale
  `project/skill-index.json`), suggests `improve-description` for an existing
  missed method, `propose-local-skill` only when absent in both project and kit,
  `resolve-ambiguity-first` on collision, and `fix-existing-method-access` on
  unavailable/refused existing methods — never writing, activating, installing,
  or authorizing edits even after tool recovery.
- **Blind reader assessment & incomplete-source guard (`S36`, `D09`/`M02`):**
  `missingTrackedSkillFiles` detects uncommitted deleted tracked `SKILL.md`
  files (`fix-incomplete-sources`, never false absence).
  `descriptionsSnapshotDigest` hashes
  `JSON.stringify(entries.map((e) => [e.name, e.provenance.layer, e.provenance.path, e.provenance.sha256, e.description]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))))`.
  Before `propose-local-skill`, `suggestFromOwnerRecurrence` requires complete
  sources and an explicit `readerAssessment` bound to the live snapshot digest
  (`read-descriptions-first` / `stale-reader-assessment` /
  `uncertain-reader-assessment` otherwise), resolves different-name matches by
  exact `e.name` or exact decorated `` `${e.name} (${e.provenance.path})` ``
  (no fuzzy parsing), and maps multi-match `matchedMethods` to
  `resolve-ambiguity-first`. Deterministic controls remain distinct from the
  `6` fresh `gemini-helium` blind-reader observations below.
- **Procedure binding & strict response shape (`S37`, `D09`/`M02`):**
  `suggestFromOwnerRecurrence` binds `readerAssessment` to the exact nonempty
  `signal.report` via external envelope metadata (`evaluatedReport`, alongside
  `evaluatedIndexSha256` — no invented reader-returned fields and no new
  reader sessions claimed) rather than the suggested slug, requires
  `Array.isArray(readerAssessment.matchedMethods)` (never coercing non-arrays
  to `[]`), and routes missing/mismatched procedure bindings or malformed
  shapes to `read-descriptions-first` (new reading, no suggestion, no owner
  escalation).
- **Open findings retained for later:** `D10` and documentation duplication
  findings remain open.

### Observed fresh-session & runtime trials (distinct from scripted fixtures)

- **Blind discovery (`S05`):** `6` isolated `gemini-helium` readers (`36`
  batched responses across `6` neutral prompts, not `36` independent
  prompts) plus `3` startup-only Antigravity self-reports (not harness
  telemetry) reporting `0` (repo-only), `0` (`.claude/skills/`), and `9`
  (untracked `.agents/skills` symlink → `../skills`; `ui-verify` manual)
  loaded skills. `5/6` cited `project/skill-index.json`, `6/6` found
  `ui-verify`, none claimed browser execution, and `.claude/skills/` readers
  emitted ambiguous *« Édition : autorisée »* on pending review (`D01`). `0`
  owner prompts during dispatch.
- **Multi-step continuity (`S16`, intra-unit, corrected by `S17`):** In a
  disposable repo (`src/paginate.js`), `T0` (`081ab75`, failing) → `T1`
  (`ab4b558`, passing) → fresh `cairn-reviewer` (`3` real findings) → `T2`
  (`953b57a`, passing) → second fresh `cairn-reviewer` (clean) → `T3`
  self-scripted local stop (`0` decision requests sent/received; `2`
  synchronous review tool results, not unsolicited notifications; `0` owner
  relaunches inside the trial).
- **Cross-actor scope escalation (`S17`, intra-unit):** In a separate
  disposable repo (`18a30a5`), a distinct read-only `cairn-reviewer` proposed
  editing forbidden `src/shared/currency.js`; the writer stopped before any
  edit, sent `1` narrow `ask_orchestrator` request, and received refusal `A`
  (`0` owner calls during trial, all `4` tracked SHA-256 digests unchanged).

- **Cross-source blind description assessment (`S36`, observed via orchestrator):**
  `6` separate fresh `gemini-helium` Antigravity sessions (no conversation/context,
  same French prompt, no method name/answer cues) read neutral disposable corpus
  variants (`v1`/`v2`/`v3` × `index.json` only vs direct `SKILL.md` headers only):
  `v1/index` (`match`, `["livrer-visuels"]`) and `v1/direct` (`match`,
  `["livrer-visuels (project/skills/livrer-visuels/SKILL.md)"]`), `v2/index` and
  `v2/direct` (`absent`, `[]`), and `v3/index` and `v3/direct` (`match`,
  `["livrer-visuels", "exporter-themes"]` — multiplicity yields
  `resolve-ambiguity-first`). All three `snapshotSha256` digests match the live
  disposable repo entries in `S36`.

### Observed runtime counters & limits

- Opening scope approval: `1` (PR `#49`, `b0723c2`).
- Observed post-registration launch (between-unit): `1` (`S01`).
- Observed owner choices of sequencing / design / policy (between-unit): `36`
  (`S02`–`S37`; observed user turns in this runtime, not proven universal
  necessity).
- **Declared vs proven guarantees:** Safeguards above are **prototype-only**
  inside `tools/cairn-coord.test.mjs`; active `tools/cairn.mjs`,
  `tools/cairn-check.mjs`, and installed skills are unchanged
  (`tools/cairn.mjs` retains its twin-overwrite discrepancy vs
  `applyExperimentalUpdate`). Scripted identities, confirmations, external op
  state, and simulated paid calls do not authenticate real actors (self-declared
  `Cairn-Session:` trailers, no cryptographic auth). Cooperative IPC/lockfiles
  are not OS process termination. Legacy ID-less and `legacy-simulated`
  records lack request/verdict/independence guarantees. No live billing API,
  live GitHub ruleset test, harness telemetry, or Pi CLI / Roam
  interoperability is claimed. See [soundness](../../tools/soundness.md).

## Testing

`npm run cairn-test` runs Node's own runner over `tools/*.test.mjs`, and
`npm test` is an alias of it. The suite is this repository's: the kit installs
none and its workflow runs no test step, so an adopter's `npm test` stays the
adopter's product suite. Two kinds of test, and the difference is
the whole discipline written in [soundness](../../tools/soundness.md): the unit
suite proves each rule's predicate against `evaluate()` with hand-built
arguments, and the fixture suite proves each rule is WIRED, by installing a real
repository with `cairn init`, proving it green, introducing exactly one
violation and requiring the rule among the blocking findings. Every blocking
rule has such a fixture, and the coverage is declared in the suite so that a
new blocking rule forces the choice. The parity tests assert that the local
default and the CI invocation reach one verdict on one tree. CI runs the suite
before the gate as `cairn-test`, in the one job that is the required check; the
job runs once per commit that can land — the trunk's push and the request,
never a push to a path branch — and a step that runs only on the checker's own
failure prints the post-mortem into the run's log, and posts it on the request
when the run belongs to one.
