# MY ERP SHOP — Windows Electron Desktop Shell & Auto-Update Guide

## Architecture
- **Main Process**: `electron/main.cjs` (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`)
- **Preload Bridge**: `electron/preload.cjs` (frozen allowlisted `window.myErpDesktop` + `window.myErpDesktop.updater`)
- **Auto Updater**: `electron/updater.cjs` (`electron-updater` Generic HTTPS provider → Firebase Hosting, `autoDownload: false`, `autoInstallOnAppQuit: false`)
- **Persistent Update Logs**: `%APPDATA%\MY ERP SHOP\logs\updater.log` (auto-rotated at 512 KB, viewable in ERP Settings → Software Updates → Desktop Update Logs & Diagnostics)
- **Builder Config**: `electron/electron-builder.yml` (`appId: com.myshoperp.desktop`, `target: nsis x64`, `deleteAppDataOnUninstall: false`, `verifyUpdateCodeSignature: true`)
- **Update Hosting**: `firebase.json` (`firebase-updates/updates/` deployed to `https://intricate-hull-0kpm1.web.app/updates`)

> Note: MY ERP SHOP uses **NSIS** (`electron-builder --win nsis --x64`), NOT Squirrel.Windows (`electron-winstaller`). Any `electron-winstaller` warnings do not apply to this build pipeline.

## Data-Safety Guarantees
1. **Firestore Cloud Data** is never deleted, reset, or migrated destructively during updates.
2. **Local Database & Offline Cache** (`%APPDATA%\MY ERP SHOP` — IndexedDB, localStorage, Firebase Auth persistence, local backups) is preserved across every upgrade because `appId` is permanently locked and `nsis.deleteAppDataOnUninstall` is `false`.
3. **Multi-PC Independence**: Each branch computer checks independently and ONLY downloads/restarts when that user explicitly clicks Download / Install & Restart.
4. **Offline & Failure Rollback Safety**: Offline background checks stay completely silent without error popups. If download, SHA-512 verification, digital signature check, or installation fails, the update is aborted and the currently installed version keeps running normally.

## Build Machine Prerequisites (Windows PC)
- **Node.js**: **20.19+ or 22 LTS** (required by `vite@8`, `vitest@5`, and `firebase-tools`)
- Install project dependencies (includes `electron`, `electron-builder`, and `electron-updater`):
```bash
npm install
```
- Optional global Firebase CLI (if not installed globally, `scripts/release-desktop.mjs` automatically falls back to `npx --yes firebase-tools`):
```bash
npm install -g firebase-tools
npx --yes firebase-tools login
npx --yes firebase-tools use intricate-hull-0kpm1
```

## Code Signing (Required for Production Auto-Updates)
Set your Windows Authenticode PFX certificate before building:
```powershell
$env:CSC_LINK="C:\certs\my-erp-shop-codesign.pfx"
$env:CSC_KEY_PASSWORD="YOUR_CERT_PASSWORD"
```

## Build, Verify & Release a New Version
1. Build locally + verify SHA-512 + stage into `firebase-updates/updates/` (does NOT deploy yet):
```bash
npm run desktop:release -- --version 1.0.1
```
2. Re-verify staged artifacts & SHA-512 integrity anytime:
```bash
npm run desktop:verify-release
```
3. Upload to Firebase Hosting:
```bash
npx --yes firebase-tools deploy --only hosting
```
(Or run build + verify + deploy in one command: `npm run desktop:release -- --version 1.0.1 --deploy`.)

4. Open **MY SHOP ERP (as Admin)** → **Settings → 27. Software Updates** and publish version `1.0.1` with Release Notes and the printed SHA-512 hash. All branch computers will see the update banner on next check!
