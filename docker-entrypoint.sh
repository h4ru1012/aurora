#!/bin/sh
# Starts aurora as an ordinary NAS user instead of root when PUID is set (see deploy/README.md).
# Without PUID it runs as before (root), so an existing install keeps working until you switch.
set -e
if [ "$(id -u)" = "0" ] && [ -n "$PUID" ]; then
  PGID="${PGID:-100}"
  mkdir -p "$DATA_DIR" "$FILES_ROOT/.aurora"
  # Only what aurora itself keeps (database, thumbnails, trash, unfinished uploads) changes owner.
  # The shared files themselves are left alone.
  find "$DATA_DIR" "$FILES_ROOT/.aurora" \( ! -user "$PUID" -o ! -group "$PGID" \) -exec chown "$PUID:$PGID" {} +
  # PGROUPS (optional, e.g. "101"): extra groups to keep. On Synology a folder may let a user write only
  # through a group such as administrators (101); without it every other group is dropped.
  case "$PGROUPS" in
    '') exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups -- "$@" ;;
    *[!0-9,]*) echo "PGROUPS 는 숫자와 쉼표만 (예: 101 또는 101,1000)" >&2; exit 1 ;;
    *) exec setpriv --reuid="$PUID" --regid="$PGID" --groups="$PGROUPS" -- "$@" ;;
  esac
fi
exec "$@"
