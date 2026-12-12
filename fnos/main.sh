#!/bin/bash
set -u
pidfile="${TRIM_PKGVAR}/gzschedule.pid"
socket="${TRIM_APPDEST}/app.sock"
export PATH="/var/apps/nodejs_v22/target/bin:$PATH"
running() {
  [ -f "$pidfile" ] || return 1
  pid=$(cat "$pidfile")
  [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null && grep -azFq "${TRIM_APPDEST}/server.cjs" "/proc/$pid/cmdline"
}
case "$1" in
 start)
  running && exit 0
  rm -f "$socket"
  mkdir -p "$TRIM_PKGVAR"
  GZ_DATA_DIR="${TRIM_PKGVAR}/users" SOCKET_PATH="$socket" nohup node "${TRIM_APPDEST}/server.cjs" > "${TRIM_PKGVAR}/app.log" 2>&1 &
  echo $! > "$pidfile"
  for i in {1..20}; do
    running || exit 1
    [ -S "$socket" ] && exit 0
    sleep 0.5
  done
  exit 1
  ;;
 stop)
  if running; then
    kill "$pid"
    for i in {1..20}; do running || break; sleep 0.5; done
    if running; then exit 1; fi
  fi
  rm -f "$pidfile" "$socket"
  ;;
 status) running && [ -S "$socket" ] && exit 0; exit 3;;
 *) exit 1;;
esac
