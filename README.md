# Netwatch

A green-phosphor admin console for network operations, built on the Phosphor
CRT design system (one tube, one phosphor, VT323, scanlines and dotted rules).
It covers the things you actually open a network console for:

- **Overview** — throughput, host CPU/memory/disk, tunnel state, event feed,
  top consumers, recent encrypted runs.
- **VPN settings** — pick WireGuard or OpenVPN; both stacks' profile, kill switch,
  and either the WireGuard peer mesh or the OpenVPN client sessions. Add a peer,
  disable it, copy its config, revoke it.
- **Network watch** — live in/out traffic, per-interface rates and share,
  latency, loss, protocol mix, filterable event stream.
- **Net test** — a tool bench of built-in equivalents for the usual suspects:
  `ping`, `traceroute`, `dig`, `nmap -sT` and `curl -I`, run server-side with
  validated targets (never a shell), bounded output and a recent-runs log.
- **GPU lab** — every adapter the OS enumerates (any brand), live readings from
  `nvidia-smi` where it exists, tuning profiles stored server-side, and two real
  benchmarks (WebGL2 fragment load, WebGPU compute) logged against the profile.
- **Encrypted runs** — the job ledger (sealed / running / failed), key posture,
  rotation countdown, certificates, key states; queue a run or seal one.
- **VM networks** — each guest's address pool, switching a VM onto another
  address, the pool by network, a switch log, and a real scan of this host's
  own private subnets (ARP + ICMP + TCP connect) with the hosts it finds.
- **Users** — sessions, RX/TX per account, quota burn, block/restore access.

Charts are drawn in the theme itself (SVG traces on a hairline phosphor grid,
segmented block meters) — no chart library.

## Run it

```sh
bun install

# 1. the API (real host metrics + demo inventory)
py -3 -m venv .venv                       # once
./.venv/Scripts/python.exe -m pip install -r server/requirements.txt
bash scripts/api.sh                       # background, 127.0.0.1:8000, log: server.log

# 2. the console
bun run dev            # Vite on 127.0.0.1:5364, proxies /api to :8000
```

`bash scripts/api.sh` is the way to (re)start the API. It runs uvicorn **without
`--reload`**, appends to `server.log`, stops whatever is already answering on the
port, waits for `/api/health`, and prints the PID of the process that actually
*owns the listening socket* — register a preview against that PID, not the lower
`launcher` PID it also prints. Because there is no reloader in between, the PID
stays valid until you deliberately restart it.

`bun run api` is still there for hands-on work, but it passes `--reload`: the
reloader owns the parent process and the server runs as its child, so the PID you
see goes stale on the next reload and a preview registered against it is left
pointing at a dead server. `bun run api:install` installs the requirements.

Two more flags manage the running instance:

```sh
bash scripts/api.sh --status   # is the PID in .server.pid alive and answering /api/health?
bash scripts/api.sh --stop     # stop it and remove .server.pid
```

`--status` exits 0 only when the recorded PID is running *and* `/api/health`
answers, prints `DOWN` for a stale pidfile and `DEGRADED` for a process that is
up but not serving, and warns if the port is owned by a different PID than the
one recorded. `--stop` falls back to whatever is answering on the port when there
is no pidfile, and always clears the pidfile.

The console also runs with no API at all: it polls `/api` and, when nothing
answers, keeps every screen alive from a local simulator (top-right badge reads
**API SIM** instead of **API LIVE**).

### One process for both

```sh
bun run build                                   # dist/client + dist/netwatch/index.js
bash scripts/api.sh                             # serves dist/client on :8000
open http://127.0.0.1:8000
```

FastAPI serves `dist/client` with SPA fallback, so the console and its API share
an origin. `server/data/peers.json` keeps peer changes across restarts.

## API

| Route | What it returns |
| --- | --- |
| `GET /api/health` | status, whether psutil and `wg` are available |
| `GET /api/telemetry` | the whole snapshot the console polls every 2s |
| `GET /api/series?points=90` | the server's own history buffer |
| `GET/POST /api/peers`, `PATCH/DELETE /api/peers/{id}` | WireGuard peers |
| `GET /api/vms`, `POST /api/vms/{id}/switch` | guest addresses + switching a VM onto another one |
| `GET/PATCH /api/vpn` | provider (WireGuard/OpenVPN), kill switch, both stacks' settings |
| `GET/POST /api/scan` | last / fresh probe of the local RFC1918 subnets |
| `GET/PATCH /api/gpu` | adapters, vendor readings, tuning profiles (PATCH sets the active one) |
| `POST /api/gpu/runs` | record a benchmark score against the active profile |
| `GET /api/tools` | the NET TEST tool catalogue |
| `POST /api/tools/run` | run one tool (`ping`, `trace`, `dns`, `scan`, `http`) against a target |
| `GET /api/users`, `PATCH /api/users/{id}` | accounts and access |
| `GET/POST /api/runs`, `POST /api/runs/{id}/seal` | encrypted run ledger |
| `GET /api/crypto`, `GET /api/events` | key posture, event buffer |

CORS is open for development; set `NETWATCH_ORIGINS` to tighten it.

**What is real:** CPU, memory, swap, disk, temperature, process count and
network rates come from `psutil`; interface names and addresses come from the
host; peers are read from `wg show` when `wg` is installed, otherwise from the
JSON store. **What is demo data:** users, quotas, certificates, key states and
the run ledger — wire them to your own store in `server/main.py`.

## Edit it

- `src/content.ts` — brand, tool rail, shortcut list.
- `src/styles.css` — the `--ph*` tokens per phosphor (green is the default);
  `data-phosphor` on `<html>` swaps colour, `[C]` cycles it.
- `src/lib/telemetry.tsx` — the poller and the mutation actions every screen
  shares; `src/lib/api.ts` holds the wire types; `src/lib/sim.ts` the fallback.
- `src/components/Charts.tsx` — spark, time chart, segmented meter, bars.
- `src/pages/*` — one file per tool.

Press `?` for keys, `[F]` to stop scanlines and flicker, `1`–`5` to move
between tools. `prefers-reduced-motion` turns decoration off.

## Deploy

`deploy.json` and `wrangler.jsonc` still build the static Worker
(`bun run build`, then the `sites_deploy` tool). A deployed static site shows
the simulator; deploy FastAPI somewhere it can run if you want live host data.

## Icons

The mascot art is the [Fallout vault boy set on icons8](https://icons8.com/icons/set/fallout-vault-boy--green), used under icons8's free licence (attribution is linked in the console footer). The four PNGs live in `public/icons8/` and are painted through a CSS mask, so they take the current theme colour and stay crisp at any size.
