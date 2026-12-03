#!/bin/sh
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export BACKUP_BASE="$tmp/local" BACKUP_TARGET="$tmp/offsite"
mkdir -m 0700 "$BACKUP_BASE" "$BACKUP_TARGET" "$tmp/bin"
export PATH="$tmp/bin:$PATH"

# Copy into the simulated destination, with optional independent readback faults.
cat >"$tmp/bin/rsync" <<'STUB'
#!/bin/sh
set -eu
while [ "$1" != -- ]; do
    [ "$1" != -e ] || { echo "Local rsync must not use SSH" >&2; exit 2; }
    shift
done
shift
source=$1
destination=$2
case "$source" in
    */offsite/*)
        [ "${READBACK_FAULT:-}" != interrupted ] || exit 23
        cp -R "$source" "$destination"
        case "${READBACK_FAULT:-}" in
            file) echo "corrupt" > "$destination/$(basename "$source")/p2.db" ;;
            manifest) printf '\n' >> "$destination/$(basename "$source")/manifest.json" ;;
        esac
        ;;
    *) cp -R "$source" "$destination" ;;
esac
STUB
chmod +x "$tmp/bin/rsync"

bundle() {
    path="$BACKUP_BASE/$1"
    mkdir -p "$path/uploads"
    printf 'database fixture' >"$path/p2.db"
    printf 'nested file fixture' >"$path/uploads/sample.txt"
    python3 - "$path" "$2" <<'PY'
import hashlib
import json
import sys
from pathlib import Path
bundle = Path(sys.argv[1])
files = []
for path in sorted(p for p in bundle.rglob("*") if p.is_file()):
    content = path.read_bytes()
    files.append({"path": path.relative_to(bundle).as_posix(),
                  "bytes": len(content), "sha256": hashlib.sha256(content).hexdigest()})
(bundle / "manifest.json").write_text(json.dumps({"version": 1, "createdAt": sys.argv[2], "files": files}))
PY
    touch -t 202001010000 "$path"
}

bundle old 2020-01-01T00:00:00Z
sh "$here/backup-sync.sh"
test -d "$BACKUP_BASE/old" # A single aged backup must survive.
bundle latest 2020-01-02T00:00:00Z
mkdir "$BACKUP_BASE/interrupted"
touch "$BACKUP_BASE/interrupted/INCOMPLETE"
for fault in file manifest interrupted; do
    if READBACK_FAULT="$fault" sh "$here/backup-sync.sh"; then
        echo "Expected backup sync to fail on $fault" >&2
        exit 1
    fi
    test -d "$BACKUP_BASE/old"
    test -d "$BACKUP_BASE/latest"
done
# A damaged older bundle must not block the newest upload or allow any cleanup.
rm -rf "$BACKUP_TARGET/latest"
bundle broken 2019-12-31T00:00:00Z
echo "tampered" >"$BACKUP_BASE/broken/p2.db"
if sh "$here/backup-sync.sh"; then
    echo "Expected backup sync to report the damaged bundle" >&2
    exit 1
fi
test -f "$BACKUP_TARGET/latest/p2.db"
test -d "$BACKUP_BASE/old"
test -d "$BACKUP_BASE/broken"
test ! -e "$BACKUP_TARGET/broken"
rm -rf "$BACKUP_BASE/broken"
sh "$here/backup-sync.sh"
test ! -e "$BACKUP_BASE/old"
test -d "$BACKUP_BASE/latest"
test -f "$BACKUP_TARGET/old/uploads/sample.txt"
test -f "$BACKUP_BASE/interrupted/INCOMPLETE"
test ! -e "$BACKUP_TARGET/interrupted"
# A changed source cannot replace a verified root-owned destination bundle.
echo 'changed fixture' >"$BACKUP_BASE/latest/p2.db"
bundle latest 2020-01-03T00:00:00Z
if sh "$here/backup-sync.sh"; then
    echo 'Expected a destination manifest collision' >&2
    exit 1
fi
test "$(cat "$BACKUP_TARGET/latest/p2.db")" = 'database fixture'
echo 'backup-sync tests passed'
