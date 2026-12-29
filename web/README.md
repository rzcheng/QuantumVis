# QuantumVis static site

Two static React + TypeScript pages:

| Page | Source | States shown |
| --- | --- | --- |
| `/QuantumVis/` | `src/App.tsx` | Recorded: exported CPU circuit states, the Triton kernel's index arithmetic, and the historical M4 Pro CPU baseline |
| `/QuantumVis/playground/` | `src/playground/` | Simulated: circuits the reader builds, computed in the browser |

React and React DOM are the only runtime dependencies. There is no Python
runtime, GPU runtime, service, or client-side routing. The recorded page runs no
simulator and does not interpolate between states; the playground does both.

## local development

Use Node 24 LTS (`nvm use` in this directory), with npm:

```bash
cd web
npm ci
npm run dev
```

Open http://127.0.0.1:5173/QuantumVis/ or http://127.0.0.1:5173/QuantumVis/playground/.
The committed JSON assets mean npm commands do not require Python, except
`npm run test:crosscheck`. Fetches and download links use Vite's `BASE_URL`.

## playground

The page has a drag-and-drop circuit builder with keyboard controls, gate
settings, undo, five preset circuits, step-by-step playback, an amplitude and
phase view, one Bloch sphere per qubit, and lessons on Bell states, GHZ states,
Deutsch-Jozsa, and Grover search.

A circuit is one ordered operation list, like the Python `Circuit`: one operation
per column and per step. Gates, matrices, and bit order match the Python package
(X, Y, Z, H, S, T, RX, RY, RZ, CX, CZ; q0 is least significant). Every circuit
starts from `|0...0>`. States are never renormalized.

| Path under `src/playground/` | Role |
| --- | --- |
| `types.ts` | Gate names, circuit and state types, editor limits |
| `sim/` | State-vector simulator (one `Float64Array` each for real and imaginary parts), fractional gates, Bloch vectors |
| `model/` | Circuit edits and validation, undo history, presets, share links |
| `playback/` | Step cursor, timing, and the state for each frame |
| `lessons/` | Lesson text, circuits, and task checks |
| `components/`, `workspace/` | The interface, and the state that joins it together |

`sim/`, `model/`, and `lessons/` use no React or browser UI code, so the unit
tests run them directly in Node.

### limits

- 1 to 6 qubits and at most 128 operations, so every amplitude stays visible.
  The limits are in `types.ts`; the simulator itself has no cap.
- No measurement, sampling, noise, mixed states, or custom gates. Probabilities
  are computed from the amplitudes.
- The page reports no timings. Playback speed is an animation setting.

### frames between steps

Whole steps show the simulator's stored states. While playback moves across a
gate `U`, each frame applies the fractional gate `U^t`, with `t` from 0 to 1, or
from 1 to 0 when going back. Rotations scale their angle; the other gates use the
power that reaches `U` with its exact global phase; CX and CZ apply the power
only where the control is 1. Each frame is therefore a valid normalized state,
but the frames are an illustration, not a model of how hardware applies a gate.

The Python backend has no fractional gates, so **no check against the CPU covers
these frames**. Unit tests check them for unitarity, composition, continuity,
exact endpoints, and known square roots. With `prefers-reduced-motion`, playback
moves from step to step and shows no frames in between.

### share links

A link holds the whole circuit in its query string; nothing is uploaded.

```text
/QuantumVis/playground/?c=1.3.H0_CX0-1_RZ2~1.5707963267948966&step=2
```

`c` is `version.qubits.operations`, with operations joined by `_`:

| Text | Meaning |
| --- | --- |
| `H0` | Single-qubit gate on its target |
| `RZ2~1.5707963267948966` | Rotation on its target, then the angle in radians |
| `CX0-1` | Control, then target (also for CZ) |

Angles use the shortest decimal that reads back to the same double, so a decoded
circuit is bit-exact. `step` is optional: it is clamped to the circuit, and a link
without it opens at the last step. Malformed, oversized, or unknown-version links
show an error and load the Bell pair instead.

**Version 1 is frozen.** Existing links must keep opening the same circuit, so a
change to the format needs a new version number and must still read version 1.
`tests/unit/share.spec.ts` holds fixed v1 links for this.

### checks against the CPU backend

Both checks use an absolute tolerance of `1e-12` with `rtol=0` on complex128
amplitudes, and no global-phase alignment.

**Saved reference.** `tests/fixtures/cpu-reference.json` holds CPU states for 400
single-gate cases and 41 circuits. The unit tests compare the browser simulator
with it, without Python. `tests/test_simulator_reference.py` in the repository
root checks the file against a fresh CPU run and independent dense operators.
From the repository root:

```bash
python scripts/export_simulator_reference.py
python -m pytest -q tests/test_simulator_reference.py
```

Rerun the exporter after changing the exporter itself or any CPU module listed in
its `CPU_MODULES`; the pytest check fails with `stale source_sha256` until then.
Review the diff before committing: more than last-digit changes in the amplitudes
mean that the CPU semantics changed.
If the case list changes, also update the counts in both test files.

**Live cross-check.** This rebuilds circuits in Python and compares every step:

```bash
cd web
QUANTUMVIS_PYTHON=.venv/bin/python npm run test:crosscheck
```

It covers the default circuit, all presets and lesson circuits, and seeded random
circuits. It runs the simulator in Node and in Chromium, then reads the numbers
shown on the built page, which it can compare only to their displayed precision.

- `QUANTUMVIS_PYTHON` is an interpreter with `quantumvis` installed. The default
  is `python3`. A relative path starts at the repository root, not `web/`.
- `QUANTUMVIS_CROSSCHECK_SEED` selects the random circuits: 1 to 64 letters,
  digits, `_`, or `-`. The default is fixed. CI uses its run ID, so set the seed
  printed in a CI log to repeat that run.

## export recorded data

From the repository root, with the existing CPU package installed:

```bash
python -m pip install -e '.[dev]'
python scripts/export_web_demo.py
python -m pytest -q tests/test_web_export.py
```

The exporter runs every prefix, including the initial state, using `Circuit` and
`CPUSimulator`: Bell, three-qubit GHZ, and H–RZ(θ)–H at 33 recorded angles from
0 through 2π in π/16 increments. It stores full-precision real/imaginary values
and probabilities as finite JSON. Metadata records the actual CPU backend,
complex128 precision, bit order, Python/NumPy versions, and SHA-256 hashes of
the exporter and imported CPU sources. Imported files must match the checkout.
No Torch or Triton is imported. Exports are deterministic in an unchanged source
and software environment; no wall-clock timestamp or changing git state is added.

`benchmarks/results/cpu-m4-pro-2026-09-14.json` is copied byte-for-byte to
`public/data/cpu-baseline.json`. The original contains H/RX, 8/12/16/18 qubits,
low/high targets, 5 warmups and 31 trials per case. Its timestamp, old project
name, dirty-tree flag, source hashes and raw samples are historical provenance.
The UI converts nanoseconds to milliseconds only for display. p95 is a
percentile, not a confidence interval. See the [methodology](../docs/benchmarking.md).

## checks and production preview

See the [local verification record](VERIFICATION.md) for exact results and limits.

```bash
cd web
npm run typecheck
npx playwright install chromium
npm test
npm run build
npm run preview
```

Open http://127.0.0.1:4173/QuantumVis/ or its `playground/` page. `npm test` runs
two suites in order:

| Command | Covers |
| --- | --- |
| `npm run test:unit` | `tests/unit/`: simulator, saved CPU reference, fractional gates, circuit model, links, playback, lessons. No browser, server, or build |
| `npm run test:e2e` | `tests/demo.spec.ts` and `tests/playground/`: both pages of the production build in Chromium |

`npm run test:crosscheck` is separate because it needs Python; see
[checks against the CPU backend](#checks-against-the-cpu-backend).

The browser suite builds the production bundle and starts its own preview on port
4174; set `QUANTUMVIS_WEB_PORT` to use another port. For the recorded page,
it checks controls, all angles, unique complete pair mappings for all targets,
benchmark conversion, loading/error/retry behavior, keyboard navigation, raw
downloads, nested asset URLs, reduced motion, contrast, and page overflow at
1280/390/360px. Screenshots for human inspection are saved under ignored
`test-results/`; they are not decorative snapshot assertions. The benchmark plot
uses a compact view box on mobile to keep all measured sizes and labels visible.

Run repository checks separately from the root:

```bash
python -m pytest
ruff check .
ruff format --check .
git diff --check
git status --short
```

No NVIDIA measurements or real-device validation are added by this demo.
The kernel panel illustrates logical index ownership, not physical CUDA threads.
Circuit recordings use complex128 CPU values; the illustrated Triton storage is
split float32. Display rounding and near-zero phase suppression do not modify
the exported data.

## deployment

Vite uses base `/QuantumVis/` and static multi-page mode (no SPA fallback).
`npm run build` writes both pages, `dist/index.html` and
`dist/playground/index.html`; the inputs are listed in `vite.config.ts`.
`web.yml` is independent of the existing lightweight Python CPU workflow and
uses Node 24, npm's lockfile, TypeScript, a production build and browser tests.
Its separate `crosscheck` job also installs the Python package and runs the live
cross-check. No optional GPU packages are installed by web CI.

`pages.yml` builds/tests on pushes to `main` or manual dispatch and checks the
repository's default branch for both build and deployment. Non-default manual
runs skip both jobs. Only the deploy job has Pages write/OIDC permissions.
The default branch was verified as `main`; update the push filter if renamed.

The site URL is https://rzcheng.github.io/QuantumVis/. Repository setup uses
**Settings → Pages → GitHub Actions** and restricts the `github-pages`
environment to `main`. Merging to `main` starts the tested Pages workflow;
manual redeploys must also select `main`. Confirm the deploy job succeeds and
check the live circuit controls, JSON downloads, and playground before calling a release
published. Release results are tracked in [issue #3](https://github.com/rzcheng/QuantumVis/issues/3).
Source/documentation links are pinned to the implementation commit used when
the demo was built.
