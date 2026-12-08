"""Install this revision over the verified v56 entry. Run from its release directory."""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ATLAS = Path("/opt/mmoexp-tools-preview/app/static/leonida-atlas")
INGRESS = Path("/opt/mmoexp-tools-ingress")
CADDY = INGRESS / "Caddyfile"
INDEX = ATLAS / "index.html"
APP = Path("/opt/mmoexp-gta6-news")
UNIT = Path("/etc/systemd/system/mmoexp-gta6-news.service")
WANT = Path("/etc/systemd/system/multi-user.target.wants") / UNIT.name
SAVE = HERE / "before"
ORIGINAL = "b94a590557e5280488b50e80609ff398796cff1e60a36ac0788c5a2a1627ec07"
ROOT = "/tools/gta6/leonida-atlas/api/news/feed"


def sha(body):
    return hashlib.sha256(body).hexdigest()


def replace(path, data, mode=0o644):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        temp.write(data)
        temp.flush()
        os.fsync(temp.fileno())
    os.chmod(temp.name, mode)
    os.replace(temp.name, path)


def cmd(*args):
    subprocess.run(args, check=True)


def confirm_feed(url, host=None):
    req = urllib.request.Request(url, headers={"Host":host} if host else {})
    with urllib.request.urlopen(req, timeout=35) as response:
        feed = json.load(response)
    if not feed.get("items") or feed["mmoexpSync"]["state"] != "ok":
        raise RuntimeError("Live feed not ready")


def restore():
    meta = json.loads((SAVE / "plan.json").read_bytes())
    for path in (INDEX, CADDY):
        if sha(path.read_bytes()) not in (meta[path.name], sha((SAVE / path.name).read_bytes())):
            raise RuntimeError(f"Newer changes detected in {path}")
    replace(INDEX, (SAVE / INDEX.name).read_bytes())
    if CADDY.read_bytes() != (SAVE / CADDY.name).read_bytes():
        replace(CADDY, (SAVE / CADDY.name).read_bytes())
        cmd("systemctl", "restart", "mmoexp-tools-ingress")
    if WANT.is_symlink() and WANT.resolve() == UNIT:
        WANT.rename(SAVE / "boot-link")
    if UNIT.exists():
        cmd("systemctl", "stop", UNIT.name)
    print("Previous entry and routing restored; mirror data retained.")


def install():
    html, config = INDEX.read_bytes(), CADDY.read_bytes()
    if sha(html) != ORIGINAL or (SAVE / "plan.json").exists():
        raise RuntimeError("Unexpected entry or existing release record")
    if UNIT.exists() or APP.exists() or WANT.is_symlink():
        raise RuntimeError("Existing installation needs an explicit upgrade plan")
    marker = b"\t\t@tools path /tools /tools/*"
    if config.count(marker) != 2:
        raise RuntimeError("Unexpected ingress structure")
    binds = set(re.findall(rb"(?m)^\s*bind ([0-9.]+)\s*$", config))
    if len(binds) != 1:
        raise RuntimeError("Expected one IPv4 ingress binding")
    ingress_ip = binds.pop().decode("ascii")
    changed = config.replace(marker, b"\t\timport /opt/mmoexp-gta6-news/news.caddy\n" + marker)
    entry = html
    assets = []
    for path in sorted((HERE / "public").glob("*.js")):
        body = path.read_bytes()
        name = path.stem + "." + sha(body)[:12] + ".js"
        prev = ("assets/js/" + path.name + '"').encode()
        if entry.count(prev) != 1:
            raise RuntimeError("Expected frontend component missing: " + path.name)
        entry = entry.replace(prev, ('assets/js/' + name + '"').encode())
        assets.append((ATLAS / "assets/js" / name, body))
    SAVE.mkdir()
    shutil.copy2(CADDY, SAVE / CADDY.name)
    shutil.copy2(INDEX, SAVE / INDEX.name)
    replace(SAVE / "plan.json", json.dumps({CADDY.name:sha(changed), INDEX.name:sha(entry)}).encode())
    APP.mkdir()
    try:
        for name in ("proxy.py", "news.caddy"):
            replace(APP / name, (HERE / name).read_bytes())
        replace(UNIT, (HERE / UNIT.name).read_bytes())
        cmd("systemctl", "daemon-reload")
        cmd("systemctl", "enable", "--now", UNIT.name)
        for attempt in range(4):
            try:
                confirm_feed("http://127.0.0.1:18916" + ROOT)
                break
            except OSError:
                if attempt == 3:
                    raise
                time.sleep(2)
        candidate = HERE / "candidate.Caddyfile"
        replace(candidate, changed)
        cmd(str(INGRESS / "caddy"), "validate", "--config", str(candidate), "--adapter", "caddyfile")
        for dest, body in assets:
            replace(dest, body)
        if CADDY.read_bytes() != config or INDEX.read_bytes() != html:
            raise RuntimeError("Concurrent update detected")
        replace(CADDY, changed)
        cmd("systemctl", "restart", "mmoexp-tools-ingress")
        confirm_feed("http://" + ingress_ip + ROOT, "www.mmoexp.com")
        replace(INDEX, entry)
        print("Installed", sha(entry))
    except BaseException:
        restore()
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["install", "rollback"])
    action = parser.parse_args().action
    (install if action == "install" else restore)()
