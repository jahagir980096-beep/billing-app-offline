# Billing App — 100% Offline Single-Branch POS & Billing

**Billing App** is a standalone, **100% Offline** single-branch POS & retail billing application with the exact same UI and workflow design, built to operate completely without internet or Firebase/cloud dependencies.

## Key Features
- **100% Offline Local Storage**: All invoices, inventory, purchases, repairs, parties, cashbook, daily cash, vouchers, staff, and reports are saved locally in an isolated IndexedDB database (`billing_app_offline_v1`) with rolling recovery snapshots.
- **Super Admin Access**: Full Super Admin control (role management, settings, branch configuration, reports, backup & restore) works 100% offline.
- **Single-Branch Architecture**: Pre-configured with **1 active Main Branch (`BR-001`)** that Super Admin can edit (shop name, address, phone, logo, password, printer config). Creating additional active branches is disabled to keep operations simple and single-branch.
- **Full Offline Backup & Restore**:
  - One-click **JSON Backup & Restore**
  - **ZIP Full Backup & Restore**
  - **Daily Excel Backup**
  - **Local Folder Auto-Backup** & Rolling Recovery Points

## Default Offline Credentials
> Change these passwords from inside **Settings / Staff / Branch Management** after first login.

- **Super Admin**:
  - Username: `jahagir` (or `admin` / `jahagir8525@gmail.com`)
  - Password: `admin1234`
  - PIN: `1234`
- **Main Branch (`BR-001`)**:
  - Username: `branch1`
  - Password: `1234`

## Import into Google AI Studio
1. Open [Google AI Studio](https://aistudio.google.com) and go to **Build**.
2. Click the **`+` (Add files)** button in the prompt box → **Import from GitHub**.
3. Select `jahagir980096-beep/billing-app`.

## Local Development
```bash
npm install
npm run dev
```

## Production Build & Tests
```bash
npm run lint
npm run build
npm test
```
