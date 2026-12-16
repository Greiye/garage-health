# Garage Health

Vehicle maintenance tracker with a 3D health map. It's built for any vehicle, and the first profile is a 2001 Mustang 3.8 V6 with the T-5.

- **3D model**: a stylized, parametric vehicle (coupe, sedan, hatch, SUV or truck) where every maintainable item is its own mesh. Each part's color comes from its health: green is good, yellow is watch, orange is due soon, red is overdue or bad and **blinks**, and grey means no data. You can orbit, zoom, tap a part, use x-ray or hide the body, and use the exploded view.
- **Every part is tracked the same way**: brand, model, part number, manufacture date (DOT code for tires), install date and miles, price, vendor, warranty, measurements (tread, pads, battery voltage, compression…), replacement history, photos and active issues.
- **Health** is the worst of four signals: the service interval (miles or months), the component's age, its latest measurement, and active flags (symptoms you report, live OBD alerts, trouble codes).
- **Service log**: each entry has a date, miles, type, cost, shop, labor hours, notes, the parts it touched and the parts it replaced. It can carry **before and after photos plus PDF, WebP or photo receipts**. Logging a service resolves that part's flags.
- **Tire rotation** offers rearward cross, forward cross, X, front-rear and side-to-side patterns. Each tire keeps its own position history.
- **OBD**:
  - **Live**: connects over Bluetooth Classic to an ELM327 (Android app). It reads coolant, RPM, speed, fuel trims, O2 sensors, MAF, timing, load, IAT and voltage. Out-of-range values flag the parts behind them, for example high LTFT flags the intake gaskets, MAF and O2 sensors.
  - **Trouble codes**: reads stored and pending codes, which light the related parts (misfires blink the plugs, wires and coils). Codes can be cleared after a confirmation.
  - **CSV import** from OBD Fusion, OBDroid and Torque. Columns are matched by name and units are converted to °F and mph. Each import gets a chart and min/avg/max stats, and out-of-range readings can be flagged onto parts in one click.
  - **Demo adapter**: a simulated adapter for trying all of this in a browser.
- **Specs** sheet per vehicle: fluids, capacities, torque values and part numbers. Mustang fluids, capacities and filter/plug numbers come from the 2001 owner guide; torque values are still marked "verify".
- **Parts catalog** (Specs → Parts catalog): everything you can buy or make for the vehicle, grouped as fluids, filters, gaskets, seals, wear items, replacement parts, sensors, hardware and fabricable items. Each line has spec, capacity, part numbers and how to fabricate it where that makes sense, and links to the parts it serves (also shown on each part's page). Unconfirmed numbers are marked "verify". Lines are editable and export to CSV.
- **Inspect**: a 150+ point inspection (220 points for the Mustang) and a battery of 39 tests (compression, leak-down, vacuum, cooling pressure, block test, fuel pressure, injector balance, battery load, charging, voltage drop, parasitic draw, fuel trims, O2, backpressure, brake measurements, suspension play, ride height, clutch slip and more). Every check and test maps to parts. Measurements pass or fail against limits automatically. Finishing a run flags watch/fail items on their parts (yellow/orange/red on the model, critical safety items blink), clears flags for items that now pass, marks passed parts green and saves measurements (tread, pads, battery, compression) into each part's history.
- **Garage**: multiple vehicles built from templates, configuration options that decide which parts exist, custom parts, odometer history, and a full JSON backup including photos.

## CSV export
- **Garage → Export CSV:** service log, parts & health (every part with brand, part number, install date and miles, interval, last service, health and active issues), tires (current and removed, with DOT age, tread and position history) and costs by year and system.
- **Log tab → Export CSV:** the service log.
- **OBD session → Export CSV:** uses OBD Fusion-style `Name (unit)` columns, and the file re-imports into the app.
- **Inspection → Export CSV:** every check with its result, value, note and the parts it covers, plus test results.

On Android, exports open the share sheet so you can save to Files or Drive, or email them.

## Run locally (development)

```bash
npm install
npm run dev        # http://localhost:5173 (also reachable from your phone on the same Wi-Fi)
```

## PC app (GitHub Pages)

The CI/CD pipeline (below) publishes the web build on every push to `main` at
**https://greiye.github.io/garage-health/**. Open it in Chrome or Edge and click the install icon in the address bar to run it as a desktop app (it works offline too).

One-time setup: go to repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.

**Live OBD on PC** (Chrome or Edge, using Web Serial):
- **Bluetooth ELM327:** pair it in Windows **Settings → Bluetooth & devices** (PIN 1234 or 0000). Windows then creates a COM port. In the app, go to **OBD → Connect adapter (COM/USB)** and pick "Standard Serial over Bluetooth link". If two show up, the outgoing one is usually the lower number.
- **BLE adapter** (OBDLink CX, Vgate iCar Pro BLE, etc.): no pairing needed. Use **OBD → Connect BLE adapter** and pick it from the list.
- **USB ELM327:** plug it in and pick its port. If it doesn't respond, try a different baud rate (38400, then 115200 or 9600).

**Data** is stored on each device. Turn on sync (below) to keep the phone and PC matched, or move it by hand with **Garage → Export backup** and **Restore backup**.

## Sync phone ⇄ PC (GitHub)
Records, photos and receipts sync through a **separate private repo** that you own. They are never stored in this app repo.
1. Create a private repo, e.g. `garage-health-data`, with a README so it isn't empty.
2. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) limited to that repo, with **Contents: Read and write**.
3. In the app, go to **Garage → Sync phone ⇄ PC → Set up**. On a fresh device, use "Already using it on another device? Sync from GitHub" on the first screen.

The app syncs when it opens, when you return to it, and about 15 seconds after a change. The header icon shows the state, and tapping it syncs right away. If both devices changed records before syncing, you choose which copy to keep. The other copy is saved under `garage/conflicts/`, and Git history keeps every version. The token stays on the device and is never included in backups or synced data.

## CI/CD pipeline

`.github/workflows/ci.yml` runs on every pull request and every push to `main`:

```
unit tests ─→ build web ─┬→ staging ─→ production (GitHub Pages)   [main only]
terraform fmt/validate ──┤
OBD-II serial tests ─────┘
unit tests ─→ Android debug APK                                    [main only]
```

| Stage | What it does | Fails the run when |
|---|---|---|
| **Unit tests** | `npm run test:coverage` (Vitest, 86 tests): the ELM327 protocol layer against a simulated adapter, OBD-II PID and trouble-code decoding, sensor spike filter, health scoring, wear and MPG math, warranty, CSV import, share-link encryption, vehicle templates and the inspection checklist. | A test fails, or coverage of the logic modules drops under 85% lines / 65% branches. |
| **OBD-II integration** | Installs `socat`, then `npm run test:integration`: the same protocol scenarios as the unit run, but over a real pseudo-terminal pair (see [OBD-II protocol layer](#obd-ii-protocol-layer)). | Any protocol scenario fails, or `socat` is missing. |
| **Build web** | Stamps the commit SHA into `version.txt` and runs `vite build` once. The `web-dist` artifact is what production ships. | The build breaks. |
| **Infra** | `terraform fmt -check`, `init` and `validate` on both modules in `infra/`. Runs `plan` for `infra/github` only if a `TF_GITHUB_TOKEN` secret exists. | Terraform is badly formatted or invalid. |
| **Staging** | Builds the `Dockerfile` (which runs the tests again inside the image), then `terraform plan` + `apply` of `infra/staging` starts it as a container on the runner. `deploy/smoke.sh` checks the pages load and that `version.txt` matches the commit. `terraform destroy` always runs afterwards. | The image doesn't build, the container doesn't come up, or a smoke check fails. |
| **Production** | Only on `main`, only after staging passes. Deploys the same `web-dist` artifact to GitHub Pages, smoke-tests the live URL until it serves this commit, then pushes a `prod-YYYYMMDD-HHMMSS-<sha>` tag. | The deploy or the live smoke test fails. |

Production is never built separately from what was tested: one artifact moves through the stages.

### Rollback

Every production deploy leaves a `prod-*` tag. To go back:

1. **Actions → Rollback production → Run workflow**.
2. Enter the `prod-*` tag (or any commit SHA) to restore.

It rebuilds that commit, redeploys it to Pages and smoke-tests that the live site reports that SHA. A plain `git revert` on `main` also works; it goes through the full pipeline.

### Infrastructure as code (`infra/`)

- **`infra/staging`**: Docker provider. Runs the image as `garage-health-<environment>` with a health check. CI targets the runner's Docker daemon; set `docker_host` (e.g. `ssh://user@homeserver`) to run the same module against any Docker host.
- **`infra/github`**: GitHub provider. Declares the `staging` and `github-pages` deployment environments and limits production deploys to `main`. CI only validates it. To apply by hand with a fine-grained token (Administration: read/write on this repo):
  ```bash
  cd infra/github
  export GITHUB_TOKEN=...   # never commit it
  terraform init
  terraform import github_repository_environment.production garage-health:github-pages
  terraform plan && terraform apply
  ```

### Run it locally

```bash
npm test                                    # unit tests
docker build -t garage-health:dev .         # tests + build inside the image
cd infra/staging && terraform init && terraform apply -var image=garage-health:dev
../../deploy/smoke.sh http://localhost:8080
terraform destroy -var image=garage-health:dev
```

### Cost

$0 a month. GitHub Actions minutes are free for public repositories, GitHub Pages hosting is free, and staging is a throwaway container on the CI runner, so there is no cloud account, VM or paid service to keep running. The private `garage-health-data` sync repo is not touched by CI. If staging moved to a hosted VM later, a small instance would be the only new cost, and `infra/staging` already supports a remote Docker host.

## OBD-II protocol layer

Every adapter link (Bluetooth Classic on Android, Web Serial and BLE on PC) goes through the same stack:

```
Elm327 (src/obd/elm327.js)       init, Mode 01/02/03/04/07, voltage, one command at a time
  └─ PromptTransport             CR-terminated command out, bytes in until the ">" prompt, timeout
       └─ write()                ObdSerial plugin / Web Serial / Web Bluetooth / Node tty
pids.js · dtc.js                 decode data bytes to °F, mph, %, V and trouble codes
```

**ELM327 conversation.** The adapter takes one CR-terminated command and answers with zero or more lines, then a `>` prompt. A second command sent before the prompt aborts the first (`STOPPED`), so `Elm327.cmd()` queues every command. `init()` sends `ATZ`, `ATI`, `ATE0` (echo off), `ATL0` (no linefeeds), `ATS1` (spaces), `ATH0` (no headers), `ATAT1` (adaptive timing), `ATSP0` (automatic protocol), then `0100`. The first OBD request makes the adapter search for the bus (`SEARCHING...`); `ATDP`/`ATDPN` report what it found (`A1` = J1850 PWM on the 2001 Mustang, `A6`–`A9` = CAN). The `0100`/`0120`/`0140` bitmaps say which PIDs the PCM supports: bit *n* of the 4 bytes after `41 00` means PID *n*+1, and the last bit says the next range exists.

**Replies the app accepts.** A Mode 01 reply is `41 <pid> <data…>` (Mode 02 freeze frame: `42 <pid> 00 <data…>`). On J1850, Mode 03/07 send one `43`/`47` line per three codes padded with `00 00`. On CAN they carry a count byte, and more than two codes arrive as an ISO-TP multi-frame message (`00C`, then `0: 43 05 …`, `1: …`) that the parser reassembles. `ATRV` must read like `14.1V`.

**What counts as no value.** `NO DATA`, `CAN ERROR`, `BUS ERROR`, a line flagged `<DATA ERROR`, non-hex noise, too few bytes, a reply for a different PID, or two `?` in a row all read as `null`, never as a number. `STOPPED` or one `?` is retried once. A command that gets no prompt in time rejects with `Timeout on <cmd>`; the poller skips that PID and carries on. A late reply to a timed-out command can still land on the next one, which is why every reply is checked against the PID it was asked for.

### Simulated adapter (`sim/elm327/`)

A software ELM327 v1.5 with a simulated vehicle, used by the tests and runnable by hand:

- `simulator.js`: AT command set (`Z`, `WS`, `D`, `I`, `@1`, `E`, `L`, `S`, `H`, `AT`, `SP`/`TP`, `DP`, `DPN`, `PC`, `RV`, common no-op settings, `?` for anything else), auto protocol search, Modes 01, 02, 03, 04 and 07, J1850 and CAN framing (headers and checksums with `ATH1`), and `STOPPED` when interrupted.
- `profiles.js`: `mustang2001` (J1850 PWM, PIDs up to 0x19, P0171 and P0174 stored) and `can2012` (CAN 11/500, extended PID ranges).
- Fault injection, per command: `raw` (any reply text), `silent` (no reply), `noprompt`, `late` (reply after a delay), `garble`, `truncate` and `echo` (a clone that ignores `ATE0`).
- `serial.js`: creates a virtual null-modem cable with `socat pty,raw,echo=0,link=… pty,raw,echo=0,link=…`, attaches the simulator to one end and gives the app's `PromptTransport` the other.

```bash
npm test                    # includes the protocol scenarios over an in-process loopback
npm run test:integration    # the same scenarios over a socat pty pair (needs socat)
npm run sim:obd             # run the simulator; prints a /dev/pts-style path to connect to
screen <that path> 38400    # then type ATZ, ATSP0, 0100, 010C, 03 …
```

`npm run sim:obd -- --profile can2012 --latency 40` picks the CAN car and slows replies down; `--port <tty>` attaches to an existing serial device instead of creating a pair.

## Android app (needed for the Bluetooth ELM327)

**Option A, Android Studio:**
```bash
npm install
npm run cap:sync   # builds the web app and copies it into android/
npm run cap:open   # opens Android Studio → Run on your Pixel (USB debugging on)
```

**Option B, GitHub Actions:** push this folder to a GitHub repo. the `Android debug APK` job in `.github/workflows/ci.yml` builds a debug APK on every push to `main` (after the unit tests pass), and you download it from the run's Artifacts. To install it, allow "Install unknown apps" for your browser or file manager.

### Connecting the adapter
1. Plug the ELM327 into the OBD port and turn the key to ON.
2. Pair it in **Android Settings → Bluetooth** (the PIN is usually `1234` or `0000`).
3. In the app, go to **OBD → Find adapter** (or **Enter MAC**). Allow the "Nearby devices" permission.
4. Close OBD Fusion and OBDroid first, because only one app can hold the Bluetooth link.

**2001 Mustang note:** 1996–2003 Fords use **SAE J1850 PWM**. Many cheap ELM327 clones don't support PWM. If OBD Fusion works with your adapter, this app will too, since it uses the same ELM327 commands.

## Project layout

```
src/data/templates.js   part catalog generated from vehicle options + presets (Mustang specs)
src/data/catalog.js     generic parts catalog generated from vehicle options
src/data/catalogs/*     per-vehicle catalog data (part numbers, specs, capacities)
src/data/inspection.js  inspection checklist + test battery generated from options, scoring
src/data/health.js      health scoring (interval, age, measurement, flags → color, blink)
src/data/repo.js        vehicles, services, components, rotation, flags (IndexedDB via Dexie)
src/scene/carModel.js   parametric 3D vehicle, one mesh group per part slot
src/scene/viewer.js     Three.js viewer: picking, colors, blink, x-ray, explode
src/obd/elm327.js       ELM327 protocol, Bluetooth/Web Serial/BLE transports, demo adapter, poller
src/obd/promptTransport.js  shared ">"-prompt framing and timeouts for every transport
src/obd/pids.js         PID decoders + live alert rules
src/obd/dtc.js          DTC parsing, descriptions, code → part mapping
src/obd/csvImport.js    OBD Fusion / OBDroid / generic CSV import
src/ui/*                panels and forms
test/*.test.js          Vitest unit tests for the logic modules and the protocol layer (loopback)
test/integration/       protocol tests over a socat pseudo-terminal pair
test/support/           shared OBD-II protocol scenarios
sim/elm327/             simulated ELM327 + vehicle, pty plumbing, CLI
Dockerfile, deploy/     container build, nginx config, smoke test script
infra/staging           Terraform: staging container (Docker provider)
infra/github            Terraform: GitHub deployment environments
.github/workflows/      ci.yml (test → build → staging → production, APK) and rollback.yml
```

Data stays on the device (IndexedDB). Use **Garage → Export backup** to move it or keep a copy.

## Not built yet
- Push reminders and notifications
- Cloud sync between phone and PC
- PDF service-history export
- Loading your own `.glb` model per vehicle
