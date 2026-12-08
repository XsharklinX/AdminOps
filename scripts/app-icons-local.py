# Saca de ESTE equipo el icono real (48 px) de los programas del catálogo que estén instalados y lo deja en
# scripts/app-icons/<id>.png. Después, `node scripts/app-icons.mjs` los mete en src/assets/app-icons.json,
# por delante del icono de marca. Herramienta de desarrollo: no va en la app.
# Uso: python -I scripts/app-icons-local.py
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import winreg

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "scripts", "app-icons")
SUFFIX = {"x64", "x86", "bit", "bits", "version", "user", "system", "machine", "installer", "setup", "stable", "release", "es", "en", "us", "mx", "edition", "desktop", "app", "for", "windows"}
# Programas de la Tienda (o con otro nombre en el registro): id del catálogo → trozo del nombre del paquete.
APPX = {
    "Microsoft.WindowsTerminal": "Microsoft.WindowsTerminal_",
    "9NKSQGP7F2NH": "WhatsAppDesktop_",
    "Microsoft.Teams": "MSTeams_",
    "Microsoft.WindowsApp": "MicrosoftCorporationII.Windows365_",
    "M2Team.NanaZip": "NanaZip_",
    "Microsoft.PowerShell": "Microsoft.PowerShell_",
}
# Nombres del registro que no empiezan como el del catálogo.
ALIAS = {
    "Microsoft.OneDrive": "Microsoft OneDrive",
    "Microsoft.Office": "Microsoft 365",
    "Microsoft.PowerToys": "PowerToys (Preview)",
    "Microsoft.EdgeWebView2Runtime": "Microsoft Edge WebView2 Runtime",
    "Microsoft.VCRedist.2015+.x64": "Microsoft Visual C++ 2015-2022 Redistributable (x64)",
    "Adobe.Acrobat.Reader.64-bit": "Adobe Acrobat (64-bit)",
    "CodecGuide.K-LiteCodecPack.Standard": "K-Lite Codec Pack",
    "Microsoft.PowerShell": "PowerShell 7-x64",
    "Microsoft.SQLServerManagementStudio": "SQL Server Management Studio",
    "Microsoft.PowerBI": "Microsoft Power BI Desktop",
}


def tokens(s):
    return [t for t in re.split(r"[^0-9a-záéíóúñü]+", s.lower()) if t]


def extra(want, have):
    if not want:
        return None
    if have and have[0] == "microsoft" and want[0] != "microsoft":
        have = have[1:]
    if have[: len(want)] != want:
        return None
    rest = have[len(want) :]
    return len(rest) if all(any(c.isdigit() for c in t) or t in SUFFIX for t in rest) else None


def installed():
    out = []
    for hive, flag in ((winreg.HKEY_LOCAL_MACHINE, winreg.KEY_WOW64_64KEY), (winreg.HKEY_LOCAL_MACHINE, winreg.KEY_WOW64_32KEY), (winreg.HKEY_CURRENT_USER, 0)):
        try:
            root = winreg.OpenKey(hive, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", 0, winreg.KEY_READ | flag)
        except OSError:
            continue
        for i in range(winreg.QueryInfoKey(root)[0]):
            try:
                k = winreg.OpenKey(root, winreg.EnumKey(root, i))
                name = winreg.QueryValueEx(k, "DisplayName")[0]
            except OSError:
                continue

            def val(v):
                try:
                    return str(winreg.QueryValueEx(k, v)[0]).strip()
                except OSError:
                    return ""

            icon = val("DisplayIcon")
            m = re.match(r"^(.*),\s*-?\d+$", icon)
            if m:
                icon = m.group(1)
            icon = os.path.expandvars(icon.strip().strip('"'))
            if not os.path.isfile(icon):
                loc = os.path.expandvars(val("InstallLocation").strip('"'))
                exes = [e for e in glob.glob(os.path.join(loc, "*.exe")) if not re.search(r"unins|setup|install|update|crash|helper|report", os.path.basename(e).lower())] if os.path.isdir(loc) else []
                icon = max(exes, key=os.path.getsize) if exes else ""
            if icon:
                out.append((name, icon))
    return out


def appx_logo(part):
    for base in glob.glob(os.path.join(os.environ["ProgramFiles"], "WindowsApps", "*" + part + "*")):
        best = None
        for pat in ("*44x44Logo.targetsize-48_altform-unplated.png", "*44x44Logo.targetsize-48.png", "*AppList.targetsize-48_altform-unplated.png", "*AppList.targetsize-48.png", "*44x44Logo.scale-200.png", "*StoreLogo.scale-200.png", "*StoreLogo.png"):
            hits = glob.glob(os.path.join(base, "**", pat), recursive=True)
            if hits:
                best = hits[0]
                break
        if best:
            return best
    return None


def main():
    toml = open(os.path.join(ROOT, "src-tauri", "tools", "apps.toml"), encoding="utf-8").read()
    apps = re.findall(r'\[\[app\]\]\s*\nid = "([^"]+)"\s*\nname = "([^"]+)"', toml)
    progs = installed()
    os.makedirs(OUT, exist_ok=True)
    jobs, done, missing = [], [], []
    for app_id, name in apps:
        target = os.path.join(OUT, app_id + ".png")
        if app_id in APPX:
            logo = appx_logo(APPX[app_id])
            if logo:
                shutil.copyfile(logo, target)
                done.append(app_id)
                continue
        want = tokens(ALIAS.get(app_id, re.sub(r"\s*\(.*?\)\s*$", "", name)))
        hits = [(extra(want, tokens(n)), p) for n, p in progs]
        hits = [h for h in hits if h[0] is not None]
        if hits:
            jobs.append({"src": min(hits)[1], "dst": target})
            done.append(app_id)
        else:
            missing.append(name)
    if jobs:
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
            json.dump(jobs, f)
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", os.path.join(ROOT, "scripts", "app-icons-extract.ps1"), f.name], check=True)
        os.unlink(f.name)
    got = [a for a in done if os.path.isfile(os.path.join(OUT, a + ".png"))]
    print(f"{len(got)} iconos reales de {len(apps)} programas en scripts/app-icons/")
    print("No instalados aquí: " + ", ".join(missing))


if __name__ == "__main__":
    sys.exit(main())
