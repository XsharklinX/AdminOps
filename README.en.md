<div align="center">

<img src="src/assets/logo.svg" alt="AdminOps" width="96" />

# AdminOps

**Diagnostics, maintenance and tech support for Windows 10 and 11, in a single app.**

[🇪🇸 Español](README.md) · 🇬🇧 **English**

[![Version](https://img.shields.io/badge/version-1.6.3-22d3ee?style=flat-square)](https://github.com/XsharklinX/AdminOps/releases)
[![Platform](https://img.shields.io/badge/Windows-10%20%7C%2011-0078d4?style=flat-square&logo=windows)](#requirements)
[![Built with Tauri](https://img.shields.io/badge/Tauri%202-Rust%20%2B%20React-a855f7?style=flat-square&logo=tauri)](docs/DEVELOPMENT.md)

</div>

---

> The app's interface and documentation are in Spanish. This page is a summary in English.

## What it is

AdminOps is a desktop app for people who do **tech support**: you get to a PC that is slow, won't
print or can't reach the network, and you have to find out why, fix it and leave a record of what
you did.

It puts in one window what is usually spread across a dozen tools, explains it in plain language,
and adds what Windows lacks: a **memory** of what was changed, when, on which machine and for
which client.

- **Undoable.** Every change stores the exact previous value. Risky ones create a restore point first.
- **Private.** No accounts, no telemetry, no server. Data stays on the PC or on your USB drive.
- **Portable.** Runs from a USB drive with your clients, contacts and settings, leaving nothing on the client's PC.
- **Lightweight.** Rust and WebView2: an installer of about 11 MB.
- **Two modes.** It opens in user mode (the essentials, no administrator); technician mode (everything) asks for the Windows administrator. The header always shows which one is on.

## What it does

| Area | Main features |
| --- | --- |
| **Home** | Live dashboard. Guided troubleshooting. Step-by-step service session with a **PDF report** comparing before and after. |
| **Machine** | Diagnostics ranked by severity. Hardware and temperatures. Security score. Reversible Windows tweaks. Processes grouped by program. Disks: space (with a map, and in seconds as administrator by reading the disk index, like WizTree), health, repair and file rescue. Network: router and Wi‑Fi, devices, speed test, repair and tools. User data: migration, encrypted vault, secure erase and recovery. Record the fault: a screen video with Windows errors, hangs and CPU or disk spikes marked at their second. Displays, keyboard layouts and newly plugged devices. Network usage per program. Change journal, exportable to PDF and Excel. |
| **Support** | Calendar. Teams and mail inside the app. Contacts. Own inventory. Domain people and clients. Step-by-step solutions. |
| **Apps** | Update, bulk-install and uninstall programs; Windows Update with each failure explained and its fix; remove preinstalled apps; templates to prepare a new PC that carry on after a restart. Scan to folder for networked RICOH and EPSON devices. |
| **Administration** | Office workstations, local users, accounts and domain, printers, shared folders, remote access, Windows tools and keyboard shortcuts. |

## Download

Get the latest version from **[Releases](https://github.com/XsharklinX/AdminOps/releases/latest)**:
the installer (`-Setup.exe`), the classic installer (supports `/S` for silent deployment) and the
portable zip.

> [!NOTE]
> AdminOps is not code-signed, so Windows SmartScreen may show *"Windows protected your PC"*.
> Click **More info → Run anyway**. Only download it from this page.

### Requirements

- Windows 10 or 11, 64-bit.
- Microsoft Edge WebView2 (included in Windows 11 and up-to-date Windows 10).
- **Administrator rights** to apply changes. Without them the app is read-only.

## Privacy and responsibility

- No accounts, ads or telemetry. Data is stored locally; saved passwords are encrypted.
- It only connects to the Internet for what you ask: update check, speed test, installing programs with winget and the websites you open inside it.
- Use AdminOps only on machines you own or are authorised to work on. It is provided without warranty: see the **[terms of use](src-tauri/terminos.txt)** (in Spanish).

## Build from source

```bash
npm install
npm run tauri dev        # development
npm run build:release    # installer + portable in release/v<version>/
```

Requires Node.js 22+, stable Rust and the Visual Studio C++ build tools.

**Stack:** Tauri 2 · Rust · React 19 · TypeScript · Vite · Tailwind CSS 4 · WebView2.

## Author

Created by **David Bonilla**. To report a bug, use *Acerca de → Reportar un problema* in the app,
or write to Contactoyerlindavid@gmail.com.

© 2026 David Bonilla. All rights reserved.
