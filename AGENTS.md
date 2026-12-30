# DUC Tool

Offline single-file HTML calculator for steady-state duct-bank ampacity (GPL-3.0). Kevin Harbin owns the repository.

## Project rules

- The signed-off Core specification v1.0.1 in `docs/spec/` is the source of truth. Work reserved to the Extensions specification stays out of scope.
- Cite NEC / NFPA 70, IEEE, and IEC sources by article, section, or table number only, and write equations in this project's own notation. Copyrighted text and tables from those standards stay out of code, comments, the UI, tests, docs, issues, pull requests, and commits.
- IEEE 835 validation data stays private. It never enters the repository, issues, pull request bodies, or CI output. Report pass counts only.
- Every thermal value is checked against a cited source or a worked case. A value without that check is labeled `EXAMPLE DATA`.
- The shipped tool is one HTML file. It makes no network calls at runtime and loads nothing from a CDN. The visit counter (GoatCounter) is on the webpage in `site/` only, never in the tool.
- Any IEC method is labeled `IEC-style, unverified`.
- Rebar is drawn only. It never enters the calculation.
- The repository is public, and GitHub Pages serves the webpage in `site/` and, at `app/`, the tool built from `main`. Changing visibility, creating tags or releases, or publishing the tool anywhere else requires Kevin Harbin's explicit approval. Pull requests are not merged without Kevin.
- The tool assists the engineer of record. The engineer of record decides whether a design complies with the code.

## Agent skills

### Issue tracker

GitHub Issues on kevinharbin/duc-tool via `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five roles (needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: GLOSSARY.md + docs/adr/ at the root. See `docs/agents/domain.md`.
