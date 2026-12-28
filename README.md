# Billing App — 100% Offline Single-Branch POS & Billing

**Billing App** (`v1.2.0.0`, Build `20261228.1200`) is a standalone, **100% Offline** single-branch POS & retail billing application with the exact same UI and workflow design, built to operate completely without internet or Firebase/cloud dependencies.

## Latest Release — v1.2.0.0 (2026-12-28)
- **Direct Local Disk (SQLite WAL) & Shop Wi-Fi / LAN Sync**: Connect mobile phones directly to the Windows PC (`shop-data/shop.sqlite`) over local Shop Wi-Fi with zero cloud or Firebase required.
- **Persistent Saved Sessions**: Mobile login stays saved with automatic reconnect across reloads, phone lock/unlock, and Wi-Fi drops until explicit **Logout** or **Reset**.
- **2-Way Live Sync & Safety**: Real-time SSE updates, duplicate-bill protection, optimistic conflict checks, branch isolation, and verified SQLite backup/restore (`shop-data/backups/`).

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
