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
  exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups -- "$@"
fi
exec "$@"
