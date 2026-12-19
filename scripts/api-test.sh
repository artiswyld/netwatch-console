#!/usr/bin/env bash
#
# Branch-coverage test for scripts/api.sh.
#
#   bash scripts/api-test.sh
#
# Drives every branch of the start/stop/status wrapper and asserts the exit code
# and message for each. It takes over 127.0.0.1:8000 and 127.0.0.1:8011 while it
# runs, so do not point anything else at those ports. Whatever state it found is
# restored on exit: a running API is restarted, temp files and stub copies are
# removed, and every helper process it spawned is killed.
#
set -uo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1

PIDFILE=.server.pid
STUB=scripts/.api-stub.sh
TMP="$(mktemp -d)"
ok=0
bad=0
LISTENER=""
FAKE=""
HOLDER=""
SPAWNED=""
WAS_UP=0

case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) WINDOWS=1 ;;
  *) WINDOWS=0 ;;
esac

line() { printf '\n== %s ==\n' "$*"; }
lpid() {
  local pid=""
  if netstat -ano >/dev/null 2>&1; then
    pid="$(netstat -ano 2>/dev/null | awk -v p=":${1:-8000}" \
      '$1 == "TCP" && $2 ~ p"$" && $4 == "LISTENING" { print $5; exit }')"
  fi
  if [ -z "$pid" ] && command -v lsof >/dev/null 2>&1; then
    pid="$(lsof -nP -iTCP:"${1:-8000}" -sTCP:LISTEN -t 2>/dev/null | head -1)"
  fi
  [ -n "$pid" ] && printf '%s' "$pid"
  return 0
}
freeport() { [ -z "$(lpid "${1:-8000}")" ]; }
kill9() {
  [ -n "${1:-}" ] || return 0
  if [ "$WINDOWS" = 1 ]; then taskkill //F //PID "$1" >/dev/null 2>&1; else kill -9 "$1" 2>/dev/null; fi
  return 0
}
alive() {
  [ -n "${1:-}" ] || return 1
  if [ "$WINDOWS" = 1 ]; then
    tasklist //FI "PID eq $1" 2>/dev/null | grep -q "[[:space:]]$1[[:space:]]"
  else
    kill -0 "$1" 2>/dev/null
  fi
}
track() { SPAWNED="$SPAWNED $1"; }

# A live PID belonging to something else, only ever read, never signalled.
# On Windows this is explorer, which the test must not kill; elsewhere it is a
# sleep that the cleanup reaps.
foreign_pid() {
  if [ "$WINDOWS" = 1 ]; then
    powershell.exe -NoProfile -Command \
      "(Get-Process explorer -ErrorAction SilentlyContinue | Select-Object -First 1).Id" 2>/dev/null | tr -d '\r'
  else
    sleep 300 &
    track "$!"
    printf '%s' "$!"
  fi
}

# A disposable PID that the script under test is expected to kill.
victim_pid() {
  if [ "$WINDOWS" = 1 ]; then
    ./.venv/Scripts/python.exe -c "import time; time.sleep(300)" >/dev/null 2>&1 &
    sleep 2
    local pid
    pid="$(powershell.exe -NoProfile -Command \
      "(Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | Where-Object { \$_.CommandLine -like '*time.sleep(300)*' } | Select-Object -First 1).ProcessId" 2>/dev/null | tr -d '\r')"
    track "$pid"
    printf '%s' "$pid"
  else
    sleep 300 &
    track "$!"
    printf '%s' "$!"
  fi
}

cleanup() {
  kill9 "$HOLDER"
  kill9 "$FAKE"
  for pid in $SPAWNED; do kill9 "$pid"; done
  rm -f "$PIDFILE" "$STUB"
  rm -rf "$TMP"
  if [ "$WAS_UP" = 1 ]; then
    printf '\nrestoring the API that was running before the test\n'
    bash scripts/api.sh || printf 'could not restart the API; run: bash scripts/api.sh\n'
  else
    bash scripts/api.sh --stop >/dev/null 2>&1
    printf '\nAPI left stopped (it was stopped before the test)\n'
  fi
}
trap cleanup EXIT INT TERM

run() { OUT="$("$@" 2>&1)"; RC=$?; }

check() {
  local label="$1" want_rc="$2" needle="$3"
  if [ "$RC" -eq "$want_rc" ] && printf '%s' "$OUT" | grep -qF -- "$needle"; then
    ok=$((ok + 1))
    printf '  ok    %s\n' "$label"
  else
    bad=$((bad + 1))
    printf '  FAIL  %s\n        want rc=%s containing: %s\n        got  rc=%s: %s\n' \
      "$label" "$want_rc" "$needle" "$RC" "$OUT"
  fi
}

check_true() {
  local label="$1" condition="$2"
  if eval "$condition"; then
    ok=$((ok + 1))
    printf '  ok    %s\n' "$label"
  else
    bad=$((bad + 1))
    printf '  FAIL  %s\n' "$label"
  fi
}

waitfree() {
  local i=0
  while [ "$i" -lt 50 ] && ! freeport "${1:-8000}"; do sleep 0.2; i=$((i + 1)); done
}

echo "scripts/api-test.sh — branch coverage for scripts/api.sh"

# --- setup -------------------------------------------------------------------
bash scripts/api.sh --status >/dev/null 2>&1 && WAS_UP=1
kill9 "$(lpid 8000)"
kill9 "$(lpid 8011)"
waitfree 8000
waitfree 8011
rm -f "$PIDFILE"

# --- 1..4 argument handling and the empty state ------------------------------
line "1 --help"
run bash scripts/api.sh --help
check "prints usage" 0 "usage: bash scripts/api.sh"

line "2 unknown flag"
bash scripts/api.sh --nope >"$TMP/out" 2>"$TMP/err"
RC=$?
OUT="$(cat "$TMP/err")"
check "exits 2 with the complaint on stderr" 2 "unknown argument '--nope'"
check_true "nothing on stdout" '[ ! -s "$TMP/out" ]'

line "3 --status with nothing running"
run bash scripts/api.sh --status
check "reports the missing pidfile, exit 1" 1 "no pidfile"

line "4 --stop with nothing running"
run bash scripts/api.sh --stop
check "nothing to stop, exit 0" 0 "nothing to stop"

# --- 5..7 start, healthy, mismatch -------------------------------------------
line "5 start"
run bash scripts/api.sh
check "starts and prints the listener" 0 "api: listener  pid"
LISTENER="$(cat $PIDFILE 2>/dev/null)"
check_true "pidfile holds the listener pid ($LISTENER)" '[ -n "$LISTENER" ] && [ "$LISTENER" = "$(lpid 8000)" ]'

line "6 --status when healthy"
run bash scripts/api.sh --status
check "UP with exit 0" 0 "UP — pid $LISTENER"

line "7 --status with the pidfile pointing at another live pid"
DECOY="$(foreign_pid)"
if [ -n "$DECOY" ]; then
  printf '%s\n' "$DECOY" >$PIDFILE
  run bash scripts/api.sh --status
  check "still UP, but warns which pid owns the port" 0 "warning — pid $LISTENER, not $DECOY"
  printf '%s\n' "$LISTENER" >$PIDFILE
else
  printf '  skip  could not fetch a foreign live pid\n'
fi

# --- 8..11 a foreign listener on the port ------------------------------------
line "8 a listener that is not the API"
bash scripts/api.sh --stop >/dev/null 2>&1
./.venv/Scripts/python.exe -m http.server 8000 --bind 127.0.0.1 >/dev/null 2>&1 &
sleep 2
FAKE="$(lpid 8000)"
printf '%s\n' "$FAKE" >$PIDFILE
run bash scripts/api.sh --status
check "DEGRADED, exit 1" 1 "DEGRADED — pid $FAKE"

line "9 --start over the foreign listener"
run bash scripts/api.sh
check "refuses to kill it, exit 1" 1 "refusing to kill an unrelated process"
check_true "the foreign listener survives" 'alive "$FAKE"'

line "10 --stop with a dead pid in the pidfile"
printf '999999\n' >$PIDFILE
run bash scripts/api.sh --stop
check "reports it was already gone, exit 0" 0 "was already gone"
check_true "the foreign listener is untouched" 'alive "$FAKE"'

line "11 --status with no pidfile but a foreign listener"
rm -f "$PIDFILE"
run bash scripts/api.sh --status
check "no pidfile, notes the port holder, exit 1" 1 "did not start it"

kill9 "$FAKE"
FAKE=""
waitfree 8000

# --- 12 stop's no-pidfile fallback -------------------------------------------
line "12 --stop with no pidfile while the API answers"
bash scripts/api.sh >/dev/null 2>&1
rm -f "$PIDFILE"
run bash scripts/api.sh --stop
check "falls back to the process serving /api/health" 0 "which is serving"
check_true "port 8000 is free afterwards" 'freeport 8000'

# --- 13 stop that cannot free the port ---------------------------------------
line "13 --stop where the port is immediately held by another process"
./.venv/Scripts/python.exe -m http.server 8000 --bind 127.0.0.1 >/dev/null 2>&1 &
sleep 2
HOLDER="$(lpid 8000)"
VICTIM="$(victim_pid)"
printf '%s\n' "$VICTIM" >$PIDFILE
run bash scripts/api.sh --stop
check "stops the pid but reports the port, exit 1" 1 "stopped, but port 8000 is still held"
check_true "the unrelated port holder survives" 'alive "$HOLDER"'
kill9 "$HOLDER"
HOLDER=""
waitfree 8000

# --- 14 stop where the kill does not take (Windows taskkill stubbed) ---------
line "14 --stop where the process survives the kill"
if [ "$WINDOWS" = 1 ]; then
  DECOY="$(foreign_pid)"
  ./.venv/Scripts/python.exe - "$STUB" <<'PY'
import sys
src = open("scripts/api.sh", encoding="utf-8").read()
assert 'taskkill //F //PID "$pid"' in src, "the forced kill moved; update this test"
open(sys.argv[1], "w", encoding="utf-8", newline="\n").write(
    src.replace('taskkill //F //PID "$pid" >/dev/null 2>&1 || true', 'true'))
PY
  printf '%s\n' "$DECOY" >$PIDFILE
  run bash "$STUB" --stop
  check "reports the survivor, exit 1" 1 "still running after SIGKILL-level attempt"
  rm -f "$STUB"
else
  printf '  skip  needs the Windows taskkill path\n'
fi

# --- 15 the venv guard --------------------------------------------------------
line "15 running where no .venv resolves"
cp scripts/api.sh "$TMP/api.sh"
run bash "$TMP/api.sh"
check "explains how to create the venv, exit 1" 1 "no python interpreter found"

# --- 16 the port override -----------------------------------------------------
line "16 NETWATCH_PORT=8011"
run env NETWATCH_PORT=8011 bash scripts/api.sh
check "starts on 8011" 0 "up        http://127.0.0.1:8011"
run env NETWATCH_PORT=8011 bash scripts/api.sh --status
check "status reports 8011" 0 "UP — pid"
run env NETWATCH_PORT=8011 bash scripts/api.sh --stop
check "stops 8011" 0 "port 8011 free"

# --- 17 restart in place ------------------------------------------------------
line "17 restarting over a running instance"
bash scripts/api.sh >/dev/null 2>&1
run bash scripts/api.sh
check "stops the old instance first" 0 "stopping the instance already on 127.0.0.1:8000"
run bash scripts/api.sh --status
check "comes back healthy" 0 "UP — pid"
LISTENER="$(cat $PIDFILE 2>/dev/null)"
check_true "pidfile matches the listener ($LISTENER)" '[ "$LISTENER" = "$(lpid 8000)" ]'

# --- summary ------------------------------------------------------------------
printf '\n%d passed, %d failed\n' "$ok" "$bad"
[ "$bad" -eq 0 ] || exit 1
