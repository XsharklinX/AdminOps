# Datos de cada programa del catálogo que solo se pueden saber preguntando fuera, guardados para que la app
# no tenga que preguntar: tamaño de la descarga (MB) y el icono de su web oficial cuando no hay otro mejor.
# Deja scripts/app-meta.json y scripts/app-icons-web/<id>.png. Herramienta de desarrollo (usa winget y la red).
# Uso: python -I scripts/app-meta.py   (tarda unos minutos)
import json
import os
import re
import struct
import subprocess
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "scripts", "app-icons-web")
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) catalog-tool"}


def show(app_id, source):
    cmd = ["winget", "show", "--id", app_id, "--exact", "--accept-source-agreements", "--disable-interactivity"]
    if source == "msstore":
        cmd += ["--source", "msstore"]
    try:
        out = subprocess.run(cmd, capture_output=True, timeout=90).stdout.decode("utf-8", "replace")
    except Exception:
        return {}
    field = lambda k: (re.search(rf"^\s*{k}:\s*(\S+)\s*$", out, re.M) or [None, None])[1]
    return {"home": field("Homepage") or field("Publisher Url"), "installer": field("Installer Url")}


def size_mb(url):
    if not url:
        return None
    for method in ("HEAD", "GET"):
        try:
            req = urllib.request.Request(url, method=method, headers=UA)
            with urllib.request.urlopen(req, timeout=25) as r:
                n = int(r.headers.get("Content-Length") or 0)
                if n > 100_000:
                    return round(n / 1_048_576, 1)
        except Exception:
            continue
    return None


def favicon(app_id, home):
    if not home:
        return False
    host = urllib.parse.urlparse(home).netloc
    if not host:
        return False
    try:
        req = urllib.request.Request(f"https://www.google.com/s2/favicons?domain={host}&sz=64", headers=UA)
        with urllib.request.urlopen(req, timeout=25) as r:
            data = r.read()
    except Exception:
        return False
    # Solo PNG de 32 px o más: un favicon de 16 ampliado se ve peor que la inicial.
    if data[:8] != b"\x89PNG\r\n\x1a\n" or struct.unpack(">I", data[16:20])[0] < 32:
        return False
    with open(os.path.join(WEB, app_id + ".png"), "wb") as f:
        f.write(data)
    return True


def one(app):
    app_id, source = app
    info = show(app_id, source)
    return app_id, {"mb": size_mb(info.get("installer")), "home": info.get("home"), "web_icon": favicon(app_id, info.get("home"))}


def main():
    toml = open(os.path.join(ROOT, "src-tauri", "tools", "apps.toml"), encoding="utf-8").read()
    apps = []
    for block in toml.split("[[app]]")[1:]:
        block = block.split("[[preset]]")[0]
        app_id = re.search(r'^id = "([^"]+)"', block, re.M)
        if app_id:
            apps.append((app_id.group(1), "msstore" if re.search(r'^source = "msstore"', block, re.M) else "winget"))
    os.makedirs(WEB, exist_ok=True)
    with ThreadPoolExecutor(max_workers=6) as pool:
        meta = dict(pool.map(one, apps))
    with open(os.path.join(ROOT, "scripts", "app-meta.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(meta, f, indent=1, sort_keys=True)
        f.write("\n")
    print(f"{len(meta)} programas · {sum(1 for m in meta.values() if m['mb'])} con tamaño · {sum(1 for m in meta.values() if m['web_icon'])} con icono de su web")


if __name__ == "__main__":
    sys.exit(main())
