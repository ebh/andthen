---
paths:
  - "assets/**"
  - "public/**"
  - "tools/build/icons.ts"
  - "tools/build/renderIcons.ts"
  - "app.json"
  - "app.config.ts"
---

# Asset rules

These apply when you add, change or move an image, icon, font or other static file. `docs/assets.md` holds the layout, what uses each icon and where each future kind of file goes. Read it first.

- **Hand-made art goes in `assets/brand/` and nowhere else.** Every icon, splash and favicon size is made from it.
- **Never edit a generated file.** `assets/generated/` and the icons in `public/` are made by `tools/build/renderIcons.ts` on `pnpm install` and are not in git. Change the source, then run `pnpm icons`.
- **A new icon size or output is one line in `PNG_OUTPUTS`** (`tools/build/icons.ts`), plus the config that names it. `tools/build/icons.test.ts` fails when `app.json`, `public/manifest.json` or `public/index.html` names an icon the script does not make.
- **An image that one screen shows sits beside its component in `src/ui/`**, and the component imports it.
- **`public/` holds only what is served unchanged at a fixed address**: `index.html`, `manifest.json` and similar hand-written files, plus the generated icons. `public/_headers` and `public/_redirects` are server config that Cloudflare reads, not served files.
- **A third-party image or font records its licence in `docs/assets.md`.** The repo is public.
