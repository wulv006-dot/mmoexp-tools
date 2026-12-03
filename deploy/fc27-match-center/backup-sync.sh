#!/bin/sh
set -eu

: "${BACKUP_TARGET:?Set the offsite rsync target}"
exec python3 - "${BACKUP_BASE:-/var/lib/mmoexp-match-center/backups}" "$BACKUP_TARGET" <<'PY'
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path


def verify(bundle):
    if not bundle.is_dir() or bundle.is_symlink() or os.path.lexists(bundle / "INCOMPLETE"):
        raise ValueError("invalid bundle directory")
    actual = set()
    for path in bundle.rglob("*"):
        if path.is_symlink() or not (path.is_dir() or path.is_file()):
            raise ValueError("unsupported backup entry")
        if path.is_file():
            actual.add(path.relative_to(bundle).as_posix())
    if "manifest.json" not in actual:
        raise ValueError("missing manifest")
    actual.remove("manifest.json")
    manifest = (bundle / "manifest.json").read_bytes()
    record = json.loads(manifest)
    if record["version"] != 1 or not isinstance(record["files"], list):
        raise ValueError("invalid manifest version or files")
    created = datetime.fromisoformat(record["createdAt"].replace("Z", "+00:00"))
    if created.tzinfo is None:
        raise ValueError("manifest timestamp requires a timezone")
    expected = [item["path"] for item in record["files"]]
    if ("p2.db" not in actual or set(expected) != actual or len(expected) != len(actual)
            or any(name != "p2.db" and not name.startswith("uploads/") for name in actual)):
        raise ValueError("manifest file set mismatch")
    for item in record["files"]:
        path = bundle / item["path"]
        with path.open("rb") as source:
            if (path.stat().st_size != item["bytes"]
                    or hashlib.file_digest(source, "sha256").hexdigest() != item["sha256"]):
                raise ValueError("manifest checksum mismatch")
    return created, manifest


def sync(base, target):
    command = ["rsync", "-rlt", "--checksum", "--delay-updates", "--protect-args",
               "-e", "/usr/bin/ssh -F /etc/mmoexp-match-center/backup-ssh.conf"
               " -o BatchMode=yes -o StrictHostKeyChecking=yes", "--"]
    verified, problems = {}, []
    for bundle in sorted(base.iterdir()):
        if (bundle.is_dir() and not bundle.is_symlink()
                and not os.path.lexists(bundle / "INCOMPLETE")
                and (bundle / "manifest.json").is_file()):
            try:
                verified[bundle] = verify(bundle)
            except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
                problems.append(f"{bundle.name}: local verification failed: {error}")
    if not verified:
        raise ValueError("; ".join(problems) or "no verified completed backup bundle available")

    # The newest verified bundle goes offsite first, independent of older bundles.
    newest = max(verified, key=lambda bundle: (verified[bundle][0], bundle.name))
    subprocess.run([*command, str(newest), target + "/"], check=True)

    cutoff = time.time() - 14 * 86400
    prune = []
    for bundle, (_, manifest) in verified.items():
        if bundle == newest:
            continue
        try:
            subprocess.run([*command, str(bundle), target + "/"], check=True)
            if bundle.stat().st_mtime >= cutoff:
                continue
            # Independently read the stored copy back from the destination.
            with tempfile.TemporaryDirectory(prefix="match-backup-readback-") as staging:
                subprocess.run([*command, target + "/" + bundle.name, staging + "/"], check=True)
                if verify(Path(staging) / bundle.name)[1] != manifest:
                    raise ValueError("offsite manifest differs from local manifest")
            prune.append(bundle)
        except (OSError, ValueError, KeyError, TypeError, AttributeError,
                subprocess.CalledProcessError) as error:
            problems.append(f"{bundle.name}: {error}")

    # Any problem stops this round's cleanup; every bundle stays for review.
    if problems:
        raise ValueError("cleanup skipped; " + "; ".join(problems))
    for bundle in prune:
        shutil.rmtree(bundle)

try:
    sync(Path(sys.argv[1]).resolve(strict=True), sys.argv[2].rstrip("/"))
except (OSError, ValueError, KeyError, TypeError, AttributeError, subprocess.CalledProcessError) as error:
    print(f"Backup sync stopped: {error}", file=sys.stderr)
    sys.exit(1)
PY
