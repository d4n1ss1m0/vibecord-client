"""Build desktop trial packages from the bundled Vue UI and official Electron ZIP."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.parse import urlsplit
from zipfile import ZipFile

PACK = Path(__file__).resolve().parent
ROOT = PACK.parent


def unpack_runtime(archive, platform, destination, version):
    name = f"electron-v{version}-{platform}-x64.zip"
    checksums = json.loads((ROOT / "node_modules/electron/checksums.json").read_text())
    with archive.open("rb") as fp:
        if hashlib.file_digest(fp, "sha256").hexdigest() != checksums[name]:
            raise ValueError(f"Electron archive does not match {name}")
    with ZipFile(archive) as z:
        z.extractall(destination)
        if platform == "linux":
            for entry in z.infolist():
                if not entry.is_dir():
                    (destination / entry.filename).chmod((entry.external_attr >> 16) & 0o777)
    (destination / "resources/default_app.asar").unlink()


def bundle_app(runtime, version, origin):
    app = runtime / "resources/app"
    app.mkdir()
    manifest = dict(name="vibecord", productName="VibeCord", version=version, main="electron/main.cjs")
    (app / "package.json").write_text(json.dumps(manifest))
    (app / "deployment.json").write_text(json.dumps({"mediaOrigin": origin}))
    shutil.copytree(ROOT / "dist", app / "dist")
    shutil.copytree(ROOT / "electron", app / "electron")
    if (runtime / "electron.exe").exists() and not all(
        (app / "electron/bin" / name).is_file() for name in ("vibecord-window-audio.exe", "vibecord-fullscreen.exe")
    ):
        raise ValueError("Build native/windows-audio with CMake and copy both executables to electron/bin first")
    shutil.copy2(PACK / "vibecord.png", app)
    shutil.copy2(PACK / "vibecord-tray.png", app)
    notices = []
    packages = json.loads((ROOT / "package-lock.json").read_text())["packages"]
    for folder, package in packages.items():
        if not folder or package.get("dev"):
            continue
        base = ROOT / folder
        for file in sorted(base.glob("*")):
            if file.is_file() and file.name.lower().split(".")[0] in ("license", "licence", "notice", "copyright"):
                notices.extend([f"{folder} {package['version']} ({file.name})", file.read_text(errors="replace")])
    (app / "THIRD-PARTY-NOTICES.txt").write_text("\n\n".join(notices))


def make_windows(temp, runtime, output, version):
    (runtime / "electron.exe").rename(runtime / "VibeCord.exe")
    shutil.copy2(PACK / "vibecord.ico", runtime)
    subprocess.run([os.environ.get("RCEDIT", "rcedit"), str(runtime / "VibeCord.exe"),
                    "--set-icon", str(PACK / "vibecord.ico")], check=True)
    cleanup = temp / "cleanup.nsh"
    with cleanup.open("w") as fp:
        for path in sorted(runtime.rglob("*"), reverse=True):
            winpath = str(path.relative_to(runtime)).replace("/", "\\")
            action = "RMDir" if path.is_dir() else "Delete"
            print(f'{action} "$INSTDIR\\{winpath}"', file=fp)
    subprocess.run(["makensis", "-V2", f"-DOUTPUT={output}", f"-DPAYLOAD={runtime}",
                    f"-DCLEANUP={cleanup}", f"-DVERSION={version}", f"-DICON={PACK / 'vibecord.ico'}",
                    str(PACK / "installer.nsi")], check=True)


def make_linux(temp, runtime, output, args):
    appdir = temp / "VibeCord.AppDir"
    (appdir / "usr/lib").mkdir(parents=True)
    runtime.rename(appdir / "usr/lib/vibecord")
    tools = appdir / "usr/lib/pipewire-tools"
    tools.mkdir()
    for exe in ("pw-dump", "pw-loopback"):
        shutil.copy2(args.pipewire_prefix / "bin" / exe, tools / exe)
    shutil.copy2(args.pipewire_prefix / "share/doc/pipewire-bin/copyright", tools)
    shutil.copy2(PACK / "vibecord.png", appdir)
    shutil.copy2(PACK / "vibecord.desktop", appdir)
    shutil.copy2(PACK / "AppRun", appdir)
    subprocess.run(["appimagetool", "-n", "--runtime-file", args.runtime_file,
                    str(appdir), str(output)], env={**os.environ, "ARCH": "x86_64"}, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("platform", choices=("linux", "win32"))
    parser.add_argument("--electron-zip", type=Path, required=True)
    parser.add_argument("--origin", required=True)
    parser.add_argument("--pipewire-prefix", type=Path, default=Path("/usr"))
    parser.add_argument("--runtime-file", type=Path)
    args = parser.parse_args()
    url = urlsplit(args.origin)
    if url.scheme != "https" or not url.hostname or url.username is not None or url.password is not None or args.origin.rstrip("/") != "https://" + url.netloc:
        parser.error("--origin must be an HTTPS origin")
    if args.platform == "linux" and not args.runtime_file:
        parser.error("--runtime-file is required for Linux")
    manifest = json.loads((ROOT / "package.json").read_text())
    version = manifest["version"]
    filename = f"VibeCord-{version}-x86_64.AppImage" if args.platform == "linux" else f"VibeCord-{version}-Setup-x64.exe"
    release = ROOT / "release"
    release.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=release) as folder:
        temp = Path(folder)
        runtime = temp / "runtime"
        unpack_runtime(args.electron_zip, args.platform, runtime, manifest["devDependencies"]["electron"])
        bundle_app(runtime, version, args.origin.rstrip("/"))
        output = temp / filename
        if args.platform == "win32":
            make_windows(temp, runtime, output, version)
        else:
            make_linux(temp, runtime, output, args)
        output.replace(release / filename)
    print(release / filename)


if __name__ == "__main__":
    main()
