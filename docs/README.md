# gaurav7902.github.io

Personal portfolio, live at <https://thegorav.xyz>. Plain HTML, CSS and ES
modules: no build step.

## Run locally

The site uses ES modules and `fetch`, so open it through a local server
(double-clicking `index.html` won't work):

```bash
python3 -m http.server 8000   # then open http://localhost:8000
```

## Structure

```
index.html            page markup
styles.css            all styling (theme = CSS variables, see :root / [data-theme])
contributions.md      open-source contributions, parsed by the site
data/projects.js      projects + group projects (edit this to add a project)
data/github.json      GitHub snapshot, refreshed weekly by a workflow
js/main.js            entry point
js/ui.js              theme, email copy, and toast
js/hero.js            hero page-view badge
js/atlas.js           interactive project network
js/atlas-physics.js   D3 simulation and adjustable repulsion
js/atlas-edge-force.js  keeps unrelated edges apart
js/projects.js        project cards and filter chips
js/contributions.js   reads contributions.md
js/github.js          shared live GitHub store (snapshot first, then the API)
js/heatmap.js         contribution calendar and repository-activity fallback
js/drawer.js          project details popup, deep links, and card navigation
js/palette.js         Ctrl/Cmd+K command palette
scripts/sync-github.mjs
.github/workflows/sync-github.yml
```

## Everyday edits

- **Add a project:** add an object to `PROJECTS` in `data/projects.js`
  (the fields are documented at the top). Set `featured: true` to show it in
  the default view and `homepage` for a live-demo button.
- **Link related projects:** add a pair of repository names to
  `ATLAS_LINKS` in `data/projects.js`. Use `home` as an endpoint to link the
  Atlas logo.
- **View counts:** the heading uses a Hits.sh badge for today's and total page
  views. It loads on the published portfolio and skips local previews.
- **Add a contribution:** add a `- <url>` line under a heading in
  `contributions.md`. New headings become new filter chips.
- **Refresh GitHub numbers now:** run the "Sync GitHub data" workflow, or
  `node scripts/sync-github.mjs`.
- **Contribution calendar:** add the optional `GH_PAT` repository secret to the
  sync workflow. It is used alongside `GITHUB_TOKEN` for the GraphQL calendar;
  the UI falls back to repository activity when no calendar is available.
