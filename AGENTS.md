# Current repair: Table hover handle reachability / 4.249.3 candidate

Accepted master is `60c1fea7458f787a84bbca1746f1e493d9e19e78` (4.249.2,
PR33 accepted). The user now reports that the visible row and column reorder
handles cannot be reached with the pointer. Work on
`fix/table-hover-handle-reachability`; read
`docs/LOCAL_TABLE_HOVER_HANDLES_4_249_3.md`. Older current headings below are
retained history, not unfinished modules or current accepted identities.

Repair the existing handle approach and preserve drag ownership, source identity,
undo/redo, document/read-only cancellation and the whole-note save policy.
Keep Lexical/Ant Design, schema14 and dependency versions unchanged. Preserve
all original assertions, failed evidence, complete local/product CI gates,
independent Windows installation lifecycle, all native matrices and budgets.
Add actual native gutter dwell, hit-target and click/drag evidence; a mocked
component rectangle is not native visibility or hit-testing acceptance.

The explicit patch version is 4.249.3. Current upgrade starts from the accepted
4.249.2 installer; retain all historical installers and the independent
4.248.0-to-4.248.1 upgrade. Only complete current-source/current-binary evidence
and independent review permit merge. Keep main at its accepted identity and
record final acceptance in the PR/evidence, not a status-only source commit.

# Current module: complete Notepad Table operations / 4.249.2 candidate

The user explicitly selected the whole Notepad Table workflow. Accepted master
is `2e7418a00ba02a5c0f6eb2e0e58b0664b2044ec7` (4.249.1, PR32 accepted).
Work on `fix/notepad-table-operations-4-249-2`; read
`docs/LOCAL_TABLE_OPERATIONS_4_249_2.md`. The older current headings below are
retained history, not unfinished scope. Keep main at its accepted identity.

Preserve the actual Lexical 0.51.0 and Ant Design architecture, schema14,
dependency graph and whole-document save/draft/quit policy. Cover existing
insertion, cell/row/column operations, selection, clipboard, merge/split,
resize/reorder, presentation and session restoration. Do not invent row-level
APIs or sorting/filter/pagination features without existing product entry points.
Keep all original assertions and negative/failed evidence. The original default
Vitest, test:ui, Electron, Go and build gates, current product CI, independent
Windows installation lifecycle and all existing native matrices remain required.
Add real Table workflows without replacing existing gates or raising budgets.
Current upgrade starts from the accepted 4.249.1 installer; preserve historical
4.248.0-to-4.248.1 upgrade and all old binary pins. Only exact current-source and
current-binary evidence plus independent review permits PR merge. Record final
acceptance in the PR/evidence, not a status-only source commit.

# Historical repair: focus and hover stability / 4.249.1 candidate

Accepted master is `e9da2419e073af155d9a8458c8508ce8d03b600b` (4.249.0).
PR29/Issue28 are accepted history. New user-reported focus rings and sidebar/notebook
hover movement are tracked in Issue31 on `fix/ui-focus-hover-stability-4-249-1`.
Read `docs/LOCAL_UI_FOCUS_HOVER_4_249_1.md` and current remote identities first.
Do not resume PR30 or reopen historical failures as current without evidence.

Keep the existing Ant Design architecture, schema14, dependencies and original
save/draft/quit/data semantics. Repair pointer/keyboard focus and hover layout
together, including the active name dialog's duplicated input border. Preserve
all original assertions, full local regressions, six native matrices and budgets.
Add genuine baseline rejection and current UI measurements; a component fixture
is not full application or backend acceptance. The current upgrade baseline is
4.249.0; preserve the independent original 4.248.0-to-4.248.1 upgrade and historical
installer hashes. Exact current product/native evidence and independent review
must pass before PR merge. main stays unchanged. A retained merged branch is
maintenance only. Record final state in Issue31/PR/evidence, not a status-only
source commit. The older headings below are retained historical instructions.

# Current module: complete UI control migration / 2F.116 / 4.249.0 candidate

The accepted master baseline is `1c8ec5689847a580ce307b9157fbbc8c1ac43a8f` (4.248.1).
Continue the existing PR29 branch `fix/local-ui-consistency-2f116`; do not resume
the narrower PR30 candidate or the already accepted image/history repairs.
Read `docs/LOCAL_UI_CONTROL_AUDIT_2F116.md`, `docs/LOCAL_UI_RECOVERY_2F116.md`
and the actual current remote HEAD before any publication. The older headings
below are retained history, not current release or acceptance identities.

The hash-verified 38-file recovery from `08a32519697f462384349ac1c41a751b99b4f6e2`
is now part of the working candidate. Do not reapply its archived manifest over
newer sources. Preserve every original assertion and failed report. The six
NoteComparison boundaries are independent test cases with the original 5-second
budget. Source coverage, Linux tests, native control rendering, current installer
acceptance and merge are distinct facts; none alone establishes module completion.

Deliver the entire existing application control migration: official component
geometry/theme, real popup and keyboard ownership, form/ref/disabled/IME behavior,
and all original save/draft/quit/data policies. Keep schema14 and the dependency
graph. The release metadata and active synthetic acceptance bindings are 4.249.0;
real historical installer pins must never be relabeled as this candidate.
Retain the original historical upgrade check and independently verify the current
4.248.1-to-candidate upgrade from the actual packaging receipt. Keep all original
installation lifecycle gates. Main stays untouched. Merge only after current
source, complete regression, native Windows/install evidence and independent
review are complete. Record final acceptance in the PR and evidence, not another
status-only source commit.

# Historical repair: local image insertion recovery / 4.248.1 candidate

Accepted master is f989a5d74a81875311d9ab09dab4c062237889ca (PR25 merged). Continue existing fix/local-image-upload-recovery-4-248-1. Read docs/LOCAL_IMAGE_UPLOAD_RECOVERY_4_248_1.md and actual remote HEAD before writes. Repair toolbar/paste image recovery together; preserve existing save/draft/reading/quit policy, node serialization, upload API and schema14. No new business module/cloud work. Current session may lack GitHub write/PR/merge tools; record actual capabilities without disguising local changes as remote commits. A retained merged branch is maintenance, not a product blocker. The older Active headers below are historical context.

# Active verification repair: native helper lifecycle / product 4.248.0 unchanged

Current accepted master is8538e3f41729f245721ef6dff531c6431182a14d; PR23/2F115 is accepted. Continue the existing fix/native-helper-lifecycle-4-248 branch. Read docs/NATIVE_HELPER_LIFECYCLE_4_248.md and actual remote receipts. This task fixes verifier event/cleanup truthfulness; no new product feature, version bump, cloud work or bulk branch deletion. Preserve original startup/request/disposal budgets, all business assertions and independent Windows verification. The earlier instructions below are retained history; their old accepted baseline is not current.

# Current local module: 2F.115 / 4.248.0 history review workspace

Accepted remote baseline: master `ca1a6c6479b23be43a17d3b6c39e032e6fde61c9`, tree `e0f90bc655d805fd0a704a4d31b2c55b41f27d1b`, version4.247.1. PR22 merged and Issue21 completed after productCI1782 and independent Windows96. Do not reopen the old publication block, 94/95 row-border rejection or unfinished asynchronous test follow-ups as current defects. Actual remote objects and final PR evidence override older source headings.

Read `docs/LOCAL_HISTORY_REVIEW_2F115.md`, `docs/DEVELOPMENT_HANDOFF.md`, `docs/KNOWN_ISSUES.md`, `docs/STAGE_REVIEW_PROTOCOL.md`, and `docs/ASSISTANT_EXECUTION_INCIDENTS.md` before changes. Historical instructions are retained without edits in `docs/history/AGENTS-before-2F115.md`; their old stage, branch, tool availability and acceptance statements are not current facts.

Deliver the WHOLE local history review workflow: Settings entry, full ordinary-note selection, complete retained snapshot index, explicit historical selection, atomic current/historical read, bounded exact text/raw difference navigation, original guarded source opening, privacy-confirmed revalidated download, cancellation/retry/stale refusal and real current-version Windows/install acceptance. No restoration, pruning or second note-body write path. Historical restoration remains owned by the existing editor. Keep schema14, dependency graph, original save/draft/quit policy and all existing installation gates.

Work from actual latest accepted master on `feature/local-history-review-2f115`. Reconstructed local Git roots are tree-recovery artifacts, not remote history; never force-push them. main stays untouched. Source-ready, local-tests-passed, current-HEAD CI, current-binary native acceptance and actual merge are separate states. Never predeclare Windows or module completion. Next module/cloud/multidevice work is blocked until the current full workflow is accepted.

Before code-bearing publication run the unfiltered default Vitest suite, original test:ui, Electron and complete Go tests plus builds. Keep errors and original assertions. Catalog integrity is not a test run. Use committed package-lock; never fall back from npm ci to install. If network is unavailable, use only identified verified archives and label their use accurately. Test data is isolated synthetic data, not the user's machine.

All active acceptance version anchors and synthetic source bindings must match4.248.0. Use current product/merge trees, real new installer and full old lifecycle checks, never the4.247.1 package renamed or Windows96 green for this stage. Version increments are explicit, not during builds. Store final acceptance in PR/independent records, not a status-only source commit.

Preserve the46 historical issues and12 assistant execution incident classes and original failed attempts. Do not repeat unchanged failed operations or overload chat with raw logs. Re-read HEAD when a write receipt is uncertain. Poll the same workflow at least90seconds apart; at30 external calls checkpoint and reassess. Stop any specifically blocked tool write; do not disguise it or bypass a safety denial. These practices do not establish or cure ChatGPT stream-failure causes. Do not ask the user to perform our execution work.
