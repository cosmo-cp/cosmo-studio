# Markdown-only CI

Keep the required PR check reporting on every update while avoiding dependency
installation, tests and packaging for documentation-only PRs and main pushes.

A reusable Actions workflow owns classification. It uses checkout and Git history
without installing workspace dependencies. Compare the PR head to its merge base
with the event base, or compare the exact before and after push commits. Only a
nonempty diff exclusively containing Markdown documentation qualifies. Inspect
both sides of renames. Treat Markdown under runtime directories as potentially
executable inputs except for known documentation names.

Callers skip their existing build jobs only on a successful, explicit docs-only
result. GitHub reports a conditionally skipped required job as successful.
Manual runs, missing history, empty diffs and mixed changes take the full path.
Release and signing workflows are independent.

Exercise the classifier with temporary Git histories including divergent branches,
multiple commits, unusual filenames, deletions and renames. Validate both workflow
callers and run the local checks. No migration or external dependency is needed.
Rollback removes the callers' conditions and the classification workflow.

## Build cost

PRs restore the latest compatible main Turbo snapshot. Main publishes at most
one successful snapshot per UTC day and platform per dependency configuration.
Turbo still validates individual task inputs. Run static checks and coverage
on Linux, retain native tests and installers on all platforms. A build-preview
label present when the PR runs requests a downloadable Linux package.
Check cache permissions, platform selection and artifact conditions in regression
tests. Revert the workflow edits to restore per-run saves and uploads.
