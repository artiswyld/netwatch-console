#!/usr/bin/env bash
#
# Manage the Netwatch API on 127.0.0.1:8000.
#
#   bash scripts/api.sh            # (re)start in the background, append to server.log
#   bash scripts/api.sh --status   # is the PID in .server.pid alive and answering?
#   bash scripts/api.sh --stop     # stop it, remove the pidfile
#
# Deliberately no --reload. The reloader runs the server in a child process, so
# the PID you get from `$!` (or from the reloader's own log) is not the process
# holding the socket: it goes stale as soon as anything restarts, and a preview
# registered against it is left pointing at a dead server. This script prints the
# *listener* PID, which is the one to hand to a preview registration.
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

HOST="${NETWATCH_HOST:-127.0.0.1}"
PORT="${NETWATCH_PORT:-8000}"
BASE="http://$HOST:$PORT"
LOG="$ROOT/server.log"
PIDFILE="$ROOT/.server.pid"

case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) WINDOWS=1 ;;
  *) WINDOWS=0 ;;
esac

usage() {
  cat <<EOF
usage: bash scripts/api.sh [--start | --stop | --status | --help]

  (no flag), --start   start the API in the background, or restart the running one
  --stop               stop the API and remove $PIDFILE
  --status             report whether the PID in $PIDFILE is alive and answering
  --help               this text

  env:  NETWATCH_HOST (127.0.0.1)  NETWATCH_PORT (8000)
  log:  server.log                 pidfile: .server.pid
EOF
}

case "${1:-}" in
  ""|--start) ACTION=start ;;
  --stop) ACTION=stop ;;
  --status) ACTION=status ;;
  -h|--help) usage; exit 0 ;;
  *) echo "api: unknown argument '$1'" >&2; usage >&2; exit 2 ;;
esac

# The console is pinned to the project venv; python from PATH is not supported.
if [ -x ".venv/Scripts/python.exe" ]; then
  PYTHON="$ROOT/.venv/Scripts/python.exe"
elif [ -x ".venv/bin/python" ]; then
  PYTHON="$ROOT/.venv/bin/python"
else
  echo "api: no python interpreter found. Create the venv first:" >&2
  echo "     py -3 -m venv .venv" >&2
  echo "     ./.venv/Scripts/python.exe -m pip install -r server/requirements.txt" >&2
  exit 1
fi

# --- helpers -----------------------------------------------------------------
healthy() {
  "$PYTHON" -c "import urllib.request; urllib.request.urlopen('$BASE/api/health', timeout=2).read()" >/dev/null 2>&1
}

pid_alive() {
  if [ "$WINDOWS" = 1 ]; then
    tasklist //FI "PID eq $1" 2>/dev/null | grep -q "[[:space:]]$1[[:space:]]"
  else
    kill -0 "$1" 2>/dev/null
  fi
}

# PID of whatever owns the listening socket on $PORT, or nothing.
listener_pid() {
  local pid=""
  if netstat -ano >/dev/null 2>&1; then
    # Windows: "TCP  127.0.0.1:8000  0.0.0.0:0  LISTENING  1234"
    pid="$(netstat -ano 2>/dev/null |
      awk -v p=":$PORT" '$1 == "TCP" && $2 ~ p"$" && $4 == "LISTENING" { print $5; exit }')"
  fi
  if [ -z "$pid" ] && command -v lsof >/dev/null 2>&1; then
    pid="$(lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null | head -1)"
  fi
  if [ -z "$pid" ] && command -v ss >/dev/null 2>&1; then
    pid="$(ss -lptnH "sport = :$PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2)"
  fi
  [ -n "$pid" ] && printf '%s' "$pid"
  return 0
}

port_free() { [ -z "$(listener_pid)" ]; }

# Run a predicate up to 10s until it holds.
wait_until() {
  local i=0
  while [ "$i" -lt 50 ]; do
    "$@" && return 0
    sleep 0.2
    i=$((i + 1))
  done
  return 1
}

read_pidfile() {
  [ -s "$PIDFILE" ] || return 0
  tr -dc '0-9' <"$PIDFILE"
}

stop_pid() {
  local pid="$1" i=0
  if [ "$WINDOWS" = 1 ]; then
    # A console process has no window to receive a close message, so taskkill's
    # graceful mode never lands on uvicorn; the forced kill is the only form.
    taskkill //F //PID "$pid" >/dev/null 2>&1 || true
  else
    kill "$pid" 2>/dev/null || true
    while [ "$i" -lt 25 ] && pid_alive "$pid"; do
      sleep 0.2
      i=$((i + 1))
    done
    if pid_alive "$pid"; then
      kill -9 "$pid" 2>/dev/null || true
    fi
  fi
}

gone() { ! pid_alive "$1"; }

# --- status ------------------------------------------------------------------
do_status() {
  local pid listener
  pid="$(read_pidfile)"
  listener="$(listener_pid)"

  if [ -z "$pid" ]; then
    echo "api: no pidfile ($PIDFILE)"
    [ -z "$listener" ] ||
      echo "api: note — pid $listener is listening on port $PORT, but this script did not start it"
    return 1
  fi

  if ! pid_alive "$pid"; then
    echo "api: DOWN — pid $pid from .server.pid is not running (stale pidfile)"
    [ -z "$listener" ] || echo "api: port $PORT is now held by pid $listener" >&2
    echo "api: run 'bash scripts/api.sh --stop' to clear the pidfile, or '--start' to relaunch"
    return 1
  fi

  if healthy; then
    echo "api: UP — pid $pid, $BASE/api/health ok"
    if [ -n "$listener" ] && [ "$listener" != "$pid" ]; then
      echo "api: warning — pid $listener, not $pid, owns port $PORT (reloader child?)"
    fi
    return 0
  fi

  echo "api: DEGRADED — pid $pid is running but $BASE/api/health does not answer"
  echo "api: check $LOG; 'bash scripts/api.sh --stop' then '--start' to recover"
  return 1
}

# --- stop --------------------------------------------------------------------
do_stop() {
  local pid
  pid="$(read_pidfile)"

  if [ -z "$pid" ]; then
    pid="$(listener_pid)"
    if [ -z "$pid" ] || ! healthy; then
      echo "api: nothing to stop (no pidfile, nothing answering on port $PORT)"
      rm -f "$PIDFILE"
      return 0
    fi
    echo "api: no pidfile; stopping pid $pid, which is serving $BASE/api/health"
  fi

  if ! pid_alive "$pid"; then
    echo "api: pid $pid was already gone"
    rm -f "$PIDFILE"
    echo "api: removed $PIDFILE"
    return 0
  fi

  echo "api: stopping pid $pid"
  stop_pid "$pid"
  # Both waits may time out; the checks below report why, so they must not trip set -e.
  wait_until gone "$pid" || true
  wait_until port_free || true
  rm -f "$PIDFILE"

  pid_alive "$pid" && { echo "api: pid $pid is still running after SIGKILL-level attempt" >&2; return 1; }
  port_free || { echo "api: pid $pid stopped, but port $PORT is still held" >&2; return 1; }

  echo "api: stopped pid $pid, port $PORT free, removed $PIDFILE"
  return 0
}

# --- start -------------------------------------------------------------------
do_start() {
  if ! "$PYTHON" -c "import uvicorn" >/dev/null 2>&1; then
    echo "api: uvicorn is not installed for $PYTHON. Run:" >&2
    echo "     $PYTHON -m pip install -r server/requirements.txt" >&2
    return 1
  fi

  local existing launch pid i=0
  existing="$(listener_pid)"
  if [ -n "$existing" ]; then
    if ! healthy; then
      echo "api: port $PORT is held by pid $existing but $BASE/api/health does not answer." >&2
      echo "api: refusing to kill an unrelated process. Stop it yourself, or use NETWATCH_PORT." >&2
      return 1
    fi
    echo "api: stopping the instance already on $HOST:$PORT (pid $existing)"
    stop_pid "$existing"
    wait_until port_free || true
  fi

  printf '\n=== %s  start %s on %s ===\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$PYTHON" "$BASE" >>"$LOG"
  nohup "$PYTHON" -m uvicorn server.main:app --host "$HOST" --port "$PORT" >>"$LOG" 2>&1 &
  launch=$!

  pid=""
  while [ "$i" -lt 60 ]; do
    pid="$(listener_pid)"
    if [ -n "$pid" ] && healthy; then
      break
    fi
    pid=""
    sleep 0.5
    i=$((i + 1))
  done

  if [ -z "$pid" ]; then
    echo "api: the server did not answer on $BASE within 30s. Last lines of $LOG:" >&2
    tail -n 15 "$LOG" >&2 || true
    kill "$launch" 2>/dev/null || true
    return 1
  fi

  printf '%s\n' "$pid" >"$PIDFILE"

  echo "api: up        $BASE"
  echo "api: listener  pid $pid    (register a preview against this one)"
  echo "api: launcher  pid $launch  (the nohup/venv shim; it is not the server)"
  echo "api: log       $LOG"
  echo "api: pidfile   $PIDFILE"
  return 0
}

case "$ACTION" in
  status) do_status ;;
  stop) do_stop ;;
  start) do_start ;;
esac
