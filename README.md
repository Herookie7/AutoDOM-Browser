# AutoDOM Browser

A lightweight, automation-first desktop (Electron) and Android (WebView APK) browser that distills complex web portals into clean, AI-ready structural blueprints and executes reload-persistent JavaScript workflows with visual dry-runs, encrypted password autofill, and built-in safety guards.

**Creator & Developer:** **Anoop Sunarthy**

## Core 4-Step Workflow

1. **Inspect Page (X-Ray Mode):** Extracts interactive inputs, labels, validation rules, tables (with automatic unique row-key detection), pagination controls, and `<iframe>` embeds while stripping decorative layout noise.
2. **AI Prompt Bridge:** Copies a compact JSON Page Blueprint plus concise AutoDOM runtime instructions (and optional CSV/TSV/JSON dataset) for Gemini, ChatGPT, Claude, or any local LLM.
3. **Paste & Visual Dry-Run:** Preview pasted JavaScript with color-coded overlays directly on the live page (`SET`, `CLICK`, `SUBMIT GUARD`, and validation warnings) before modifying anything.
4. **Reload-Persistent Job Engine:** Origin/path-scoped checkpoints survive full page reloads, HTTP POST redirects, table re-sorting, and pagination, with a live floating HUD, Submit Guard pause, `Esc` emergency kill switch, and exportable `.autodom.json` recipes.

## Additional Features

- **Password Vault & Autofill:** Automatic login form detection and capture across submits/redirects, encrypted storage (`safeStorage` on Desktop Electron, Android Keystore `AES/GCM/NoPadding` on Android), Shadow DOM `Saved Login:` autofill bar, and a dedicated `Logins` drawer tab.
- **Desktop & Mobile Viewport Modes:** Mobile-first responsive shell controls with a one-tap **Desktop Mode** toggle (`DESKTOP_UA` + viewport scaling).

## Running Locally (Desktop)

```bash
npm install
npm start
```

Launch **AutoDOM Browser** and open the built-in Start Page portals (`University Marks Portal`, `Controlled SPA Form + Iframe`, or `Portal Sign-In`), or navigate to any live web page in the address bar.

## Building the Android APK

```bash
npm run prepare:mobile
npm run build:apk
```

Outputs `android/app/build/outputs/apk/debug/app-debug.apk`.

## Verification

```bash
npm test         # Unit tests (DOM Distiller, Runtime/Dry-Run, Stores, Vault, Autofill, PromptBridge)
npm run test:e2e # Live Electron Chromium end-to-end test suite
npm run test:all # Full unit + E2E test suite
```

## License

MIT — Copyright (c) 2026 [Anoop Sunarthy](https://github.com/Herookie7/AutoDOM-Browser/blob/main/LICENSE)
