// Genera src/assets/app-icons.json: el icono de cada programa del catálogo (src-tauri/tools/apps.toml) que
// tiene marca en simple-icons (CC0). Va dentro de la app para que el catálogo se vea sin internet.
// Uso: node scripts/app-icons.mjs   (tras tocar el catálogo o esta tabla)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as si from "simple-icons";

// id de winget → nombre del icono en simple-icons. Lo que no tiene marca ahí se queda sin entrada:
// la pantalla pone el icono real si el programa está instalado y, si no, su inicial.
const SLUG = {
  "Google.Chrome": "googlechrome",
  "Mozilla.Firefox": "firefoxbrowser",
  "Mozilla.Firefox.ESR": "firefox",
  "Brave.Brave": "brave",
  "Opera.Opera": "opera",
  "Opera.OperaGX": "operagx",
  "Vivaldi.Vivaldi": "vivaldi",
  "TorProject.TorBrowser": "torbrowser",
  "7zip.7zip": "7zip",
  "VideoLAN.VLC": "vlcmediaplayer",
  "Spotify.Spotify": "spotify",
  "GIMP.GIMP.3": "gimp",
  "Audacity.Audacity": "audacity",
  "OBSProject.OBSStudio": "obsstudio",
  "ShareX.ShareX": "sharex",
  "Gyan.FFmpeg": "ffmpeg",
  "Inkscape.Inkscape": "inkscape",
  "BlenderFoundation.Blender": "blender",
  "KDE.Krita": "krita",
  "9NKSQGP7F2NH": "whatsapp",
  "Telegram.TelegramDesktop": "telegram",
  "Zoom.Zoom": "zoom",
  "Discord.Discord": "discord",
  "Mozilla.Thunderbird": "thunderbird",
  "AnyDesk.AnyDesk": "anydesk",
  "TeamViewer.TeamViewer": "teamviewer",
  "OpenVPNTechnologies.OpenVPN": "openvpn",
  "OpenVPNTechnologies.OpenVPNConnect": "openvpn",
  "Citrix.Workspace": "citrix",
  "TheDocumentFoundation.LibreOffice": "libreoffice",
  "ONLYOFFICE.DesktopEditors": "onlyoffice",
  "Apache.OpenOffice": "apacheopenoffice",
  "Notepad++.Notepad++": "notepadplusplus",
  "Obsidian.Obsidian": "obsidian",
  "Notion.Notion": "notion",
  "Google.GoogleDrive": "googledrive",
  "Dropbox.Dropbox": "dropbox",
  "JGraph.Draw": "diagramsdotnet",
  "Nextcloud.NextcloudDesktop": "nextcloud",
  "qBittorrent.qBittorrent": "qbittorrent",
  "AutoHotkey.AutoHotkey": "autohotkey",
  "WiresharkFoundation.Wireshark": "wireshark",
  "Malwarebytes.Malwarebytes": "malwarebytes",
  "Bitwarden.Bitwarden": "bitwarden",
  "KeePassXCTeam.KeePassXC": "keepassxc",
  "Veeam.VeeamAgent": "veeam",
  "Valve.Steam": "steam",
  "EpicGames.EpicGamesLauncher": "epicgames",
  "ElectronicArts.EADesktop": "ea",
  "Ubisoft.Connect": "ubisoft",
  "GOG.Galaxy": "gogdotcom",
  "Git.Git": "git",
  "Python.Python.3.12": "python",
  "Python.Python.3.13": "python",
  "OpenJS.NodeJS.LTS": "nodedotjs",
  "DBeaver.DBeaver.Community": "dbeaver",
  "Postman.Postman": "postman",
  "Intel.IntelDriverAndSupportAssistant": "intel",
  "Dell.CommandUpdate": "dell",
  "Lenovo.SystemUpdate": "lenovo",
  "Corsair.iCUE.5": "corsair",
  "RazerInc.RazerInstaller.Synapse4": "razer",
  "MSI.MSICenter": "msi",
  "Asus.ArmouryCrate": "asus",
  "HP.ImageAssistant": "hp",
  "Microsoft.DotNet.DesktopRuntime.6": "dotnet",
  "Microsoft.DotNet.DesktopRuntime.8": "dotnet",
  "Microsoft.DotNet.DesktopRuntime.9": "dotnet",
  "Microsoft.DotNet.DesktopRuntime.10": "dotnet",
  "Oracle.JavaRuntimeEnvironment": "openjdk",
  "EclipseAdoptium.Temurin.21.JRE": "eclipseadoptium",
  "Duplicati.Duplicati": "duplicati",
};

// Programas cuya web oficial enseña el logo de la empresa, no el del programa: mejor la inicial.
const WEB_NO = new Set(["SumatraPDF.SumatraPDF", "Microsoft.PowerToys", "WinDirStat.WinDirStat", "M2Team.NanaZip", "PDFArranger.PDFArranger"]);

// Dibujados aquí (color, trazo de 24×24) para los programas sin icono de marca libre cuya web solo enseña el
// logo de la empresa. Son señales sencillas, no el logotipo oficial.
const TERMINAL = "M4.5 7.2l1.9-1.9L13 12l-6.6 6.7-1.9-1.9L9.2 12zM12.5 16.5h7v2.6h-7z";
const SCREEN = "M3 4h18v12H3zM9 18h6v2H9z";
const OWN = {
  "Microsoft.Teams": ["5059c9", "M5 6h14v3h-5.5v10h-3V9H5z"],
  "Microsoft.WindowsTerminal": ["3a3d41", TERMINAL],
  "Microsoft.PowerShell": ["2671be", TERMINAL],
  "Microsoft.PowerBI": ["f2c811", "M15.5 3h4v18h-4zM10 8h4v13h-4zM4.5 13h4v8h-4z"],
  "Microsoft.SQLServerManagementStudio": [
    "cc2927",
    "M4 5.5C4 4.1 7.6 3 12 3s8 1.1 8 2.5S16.4 8 12 8 4 6.9 4 5.5zM4 8.6c1.6 1.2 4.6 1.9 8 1.9s6.4-.7 8-1.9v3.9c0 1.4-3.6 2.5-8 2.5s-8-1.1-8-2.5zM4 15.6c1.6 1.2 4.6 1.9 8 1.9s6.4-.7 8-1.9v2.9c0 1.4-3.6 2.5-8 2.5s-8-1.1-8-2.5z",
  ],
  "Microsoft.RemoteDesktopClient": ["e8590c", SCREEN],
  "Microsoft.WindowsApp": ["0078d4", SCREEN],
  "Microsoft.PowerToys": ["0f6cbd", "M4 4h7v7H4zM13 4h7v7h-7zM4 13h16v7H4z"],
  "Adobe.Acrobat.Reader.64-bit": ["b30b00", "M12 4l8 16h-4l-1.4-3H9.4L8 20H4zm0 6.5L10.6 14h2.8z"],
};

const toml = readFileSync(new URL("../src-tauri/tools/apps.toml", import.meta.url), "utf8");
const ids = [...toml.matchAll(/\[\[app\]\]\s*\r?\nid = "([^"]+)"/g)].map((m) => m[1]);
const out = {};
const missing = [];
const count = { real: 0, marca: 0, web: 0, nada: [] };
const png = (dir, id) => {
  const file = new URL(`./${dir}/${id}.png`, import.meta.url);
  return existsSync(file) ? "data:image/png;base64," + readFileSync(file).toString("base64") : null;
};
for (const id of ids) {
  const key = id.toLowerCase();
  // 1. El icono real, sacado de un equipo que lo tiene instalado (scripts/app-icons-local.py).
  const real = png("app-icons", id);
  if (real) {
    out[key] = real;
    count.real++;
    continue;
  }
  if (OWN[id]) {
    out[key] = OWN[id];
    count.marca++;
    continue;
  }
  // 2. El de la marca (simple-icons).
  const slug = SLUG[id];
  const icon = slug && si["si" + slug[0].toUpperCase() + slug.slice(1)];
  if (slug && !icon) missing.push(`${id} → ${slug}`);
  if (icon) {
    out[key] = [icon.hex.toLowerCase(), icon.path];
    count.marca++;
    continue;
  }
  // 3. El de su web oficial (scripts/app-meta.py), salvo los que se sabe que no son del programa.
  const web = WEB_NO.has(id) ? null : png("app-icons-web", id);
  if (web) {
    out[key] = web;
    count.web++;
  } else count.nada.push(id);
}
// Tamaño de la descarga de cada programa, en MB (lo midió scripts/app-meta.py).
const metaFile = new URL("./app-meta.json", import.meta.url);
if (existsSync(metaFile)) {
  const meta = JSON.parse(readFileSync(metaFile, "utf8"));
  const sizes = Object.fromEntries(ids.filter((id) => meta[id]?.mb).map((id) => [id.toLowerCase(), meta[id].mb]));
  writeFileSync(new URL("../src/assets/app-sizes.json", import.meta.url), JSON.stringify(sizes) + "\n");
}
console.log(`real ${count.real} · marca ${count.marca} · web ${count.web} · sin icono ${count.nada.length}: ${count.nada.join(", ")}`);
const stale = Object.keys(SLUG).filter((id) => !ids.includes(id));
writeFileSync(new URL("../src/assets/app-icons.json", import.meta.url), JSON.stringify(out) + "\n");
console.log(`${Object.keys(out).length} iconos de ${ids.length} programas → src/assets/app-icons.json`);
if (missing.length) console.log("No están en simple-icons (quitar de la tabla):\n  " + missing.join("\n  "));
if (stale.length) console.log("Ya no están en el catálogo:\n  " + stale.join("\n  "));
