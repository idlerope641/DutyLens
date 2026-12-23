# Duty Lens — rules for build agents

A website for iPhone: camera and gallery in one page. It is hosted on GitHub
Pages at https://idlerope641.github.io/DutyLens/ and lives in the private-then-
public repo `idlerope641/DutyLens` (`origin` of this checkout).

## Git

- Push `main` here when the build runs clean. Nothing else, no other remote.
- Never push `node_modules`, `dist`, `build` or the Craft Anything scratch files;
  `.gitignore` covers them.
- GitHub Pages serves the **`docs/` folder**, so the finished site must be copied
  there (`app/` is where the build works; `docs/` is what is published). Keep the
  two identical before committing, and keep `docs/index.html` present.

## Build

- Plain HTML/CSS/JS, no bundler step needed. It must run from static files.
- Camera: `navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } })`,
  which needs HTTPS — Pages provides it.
- Storage: IndexedDB. Provide a "Save to Photos" button for export.
- Layout target: iPhone Safari, full height, safe-area insets respected.
