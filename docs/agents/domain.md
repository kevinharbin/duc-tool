# Domain docs

Single-context layout. Shared vocabulary and decisions live at the repository root:

- `GLOSSARY.md` — terms for this repo
- `docs/adr/` — architecture decision records

Both are created lazily. Add a file only when a term or a decision needs a home.

## Before exploring

Read `GLOSSARY.md` and the ADRs in `docs/adr/` that touch the area you are about to work in. If either is absent, proceed silently.

## While writing

Use the glossary's vocabulary in issue titles, test names, and proposals. When a change conflicts with an ADR, flag that conflict explicitly. Record a new ADR to supersede the old one; do not override it quietly.
