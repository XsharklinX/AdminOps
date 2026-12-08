# Para los programas del catálogo que no están instalados aquí ni tienen icono de marca: baja su instalador
# con winget (sin instalarlo) y saca el icono del propio instalador, que casi siempre es el del programa.
# Deja scripts/app-icons/<id>.png. Herramienta de desarrollo. Revisar el resultado a ojo antes de darlo por bueno.
# Uso: python -I scripts/app-icons-installer.py <carpeta temporal> <id> [<id>…]
import glob
import json
import os
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "scripts", "app-icons")


def main():
    work, ids = sys.argv[1], sys.argv[2:]
    jobs = []
    for app_id in ids:
        folder = os.path.join(work, app_id)
        os.makedirs(folder, exist_ok=True)
        subprocess.run(["winget", "download", "--id", app_id, "--exact", "-d", folder, "--accept-source-agreements", "--accept-package-agreements", "--disable-interactivity"], capture_output=True, timeout=600)
        exes = glob.glob(os.path.join(folder, "*.exe"))
        if exes:
            jobs.append({"src": max(exes, key=os.path.getsize), "dst": os.path.join(OUT, app_id + ".png")})
        else:
            print("sin .exe:", app_id, [os.path.basename(f) for f in glob.glob(os.path.join(folder, "*"))])
    if jobs:
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
            json.dump(jobs, f)
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", os.path.join(ROOT, "scripts", "app-icons-extract.ps1"), f.name], check=True)
        os.unlink(f.name)
    print("hechos:", [os.path.basename(j["dst"]) for j in jobs if os.path.isfile(j["dst"])])


if __name__ == "__main__":
    sys.exit(main())
