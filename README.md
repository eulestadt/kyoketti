# Kairos

A web markdown vault at [kairos.phoenix.boston](https://kairos.phoenix.boston) with GitHub, local folder, demo, and Google Drive backends.

## Features

- Connect with GitHub or a local folder (Google Drive sign-in remains in the app, currently hidden)
- Pick or create a vault (GitHub repo or Drive folder)
- File explorer with create / rename / delete / drag into folders
- Markdown editor: source, live preview, WYSIWYG, reading, pure editor
- `[[wiki links]]`, tags, backlinks, outline, and graph view
- Quick switcher (`Ctrl/Cmd+O`), command palette (`Ctrl/Cmd+P`), and vault search
- Autosave (GitHub commits or Drive writes)
- Works offline in the browser (app shell + last-synced vault, with sync when you are back online)

## Setup

1. Create a GitHub OAuth App and/or a Google Cloud project (for Drive)
2. Configure Worker secrets (never commit these):
   - `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
   - `SESSION_SECRET`, optional `APP_ORIGIN`
3. Copy `.env.example` to `.env` for any local Vite vars
4. Install and run:

```bash
npm install
npm run dev
```

You can also use **Try a demo vault** without cloud credentials. After the first successful load, reload while offline to keep working from the cached app and vault.

## Scripts

- `npm run dev` — local development server
- `npm run build` — production build
- `npm run preview` — preview production build

## Deploy

Production auth/API runs on Cloudflare Workers (`kairos.phoenix.boston`).

```bash
npm run build
npx wrangler deploy
```
