#!/bin/sh
set -eu

: "${BACKUP_TARGET:?Set the offsite rsync target}"
base=/var/lib/mmoexp-match-center/backups
sent=0
for bundle in "$base"/*; do
    [ -d "$bundle" ] && [ ! -L "$bundle" ] || continue
    [ ! -e "$bundle/INCOMPLETE" ] && [ -f "$bundle/manifest.json" ] && [ -f "$bundle/p2.db" ] || continue
    /usr/bin/rsync -rt --checksum --delay-updates --protect-args \
        -e '/usr/bin/ssh -F /etc/mmoexp-match-center/backup-ssh.conf -o BatchMode=yes -o StrictHostKeyChecking=yes' \
        -- "$bundle" "$BACKUP_TARGET/"
    sent=1
    # Prune a completed bundle only after its own successful transfer.
    /usr/bin/find "$bundle" -maxdepth 0 -mmin +20160 -exec /bin/rm -rf -- '{}' +
done
[ "$sent" -eq 1 ] || { echo 'No completed backup bundle available' >&2; exit 1; }
