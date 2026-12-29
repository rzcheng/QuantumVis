# Verification records

## browser playground, 2026-12-29

Code revision: `05231b4`, branch `claude/quantum-playground`; only the verification
records changed after it. The playground page is new; the recorded page gained only
links to it. This branch is not merged or deployed. No NVIDIA run took place, and
nothing here is a timing or performance result.

The npm commands used the default configurations and no extra flags. Only environment
variables were set: the preview port, the Python interpreter, and the seed.

| Check | Result |
| --- | --- |
| `npm run typecheck` (TypeScript 5.9.3) | Passed |
| `npm run test:unit` | 261 passed, 0 skipped |
| `npm run test:e2e` | 242 passed, 0 skipped: 26 for the recorded page, 216 for the playground |
| `npm run test:crosscheck`, default seed `20261229` | 5 passed, 0 skipped |
| `npm run test:crosscheck`, seed `docs-1` | 5 passed, 0 skipped |
| `npm run build` (Vite 8.3.0) | Passed; wrote `index.html` and `playground/index.html` |
| Full Python suite | 856 passed, 1005 skipped, 0 failed |
| Ruff 0.15.7 lint / format | Passed; 45 files already formatted |

Environment: Ubuntu 24.04.5 x86-64, Node 22.24.0 (CI uses Node 24), Playwright
1.63.0, Chromium 159.0.8154.112, React/React DOM 19.3.0, Python 3.13.18, NumPy
2.3.5. The 1005 Python skips are 673 NVIDIA device cases, 147 Triton interpreter
cases, and 185 Qiskit comparisons; PyTorch, Triton, and Qiskit were not installed.

### hosted web check failures on this branch

The first version of this record, at `a990570`, listed `npm run test:e2e` as 232
passed. That was true only with `--trace off`, which the record did not say. With
the default configuration, which CI uses, one of the 232 tests failed.

The hosted web check failed for that reason on five commits in a row, `7d5aab4` to
`a239004` ([last failed run](https://github.com/rzcheng/QuantumVis/actions/runs/52452039599)).
The test counts how often the page reads the circuit board's layout during playback
and expects 0. It counted 9, because Playwright's trace snapshots read the scroll
position of every element. The page itself made no such reads. `4b12456` moved the
test to its own file with tracing off for that file only. It still expects 0, and
now also checks that its counter registers a deliberate read.

An earlier run, on `b561bb8`, failed for a different reason: Chromium returned
"Unable to capture screenshot" in a 360px layout test for the recorded page. It did
not recur in later runs, and its cause was not investigated.

On `05231b4` the hosted web check passed with 261 unit, 242 browser, and 5 cross-check
tests ([run](https://github.com/rzcheng/QuantumVis/actions/runs/52454819205)).

### browser simulator against the CPU backend

The amplitude tolerance is `1e-12` absolute, with `rtol=0` and no global-phase
alignment. The saved reference comparison takes the real and imaginary parts
separately; the live comparison uses the magnitude of the complex difference.

| Comparison | States | Largest amplitude deviation |
| --- | --- | --- |
| Saved reference, one gate on a random state | 400 | 1.11e-16 |
| Saved reference, recorded circuit steps | 253 | 9.99e-16 |
| Live, Node, seed `20261229` | 2579 | 5.667e-16 |
| Live, Chromium, seed `20261229` | 2579 | 7.022e-16 |
| Live, Node, seed `docs-1` | 2579 | 8.006e-16 |
| Live, Chromium, seed `docs-1` | 2579 | 5.667e-16 |

For each seed, the numbers shown on the built page also matched the CPU backend
at 608 steps of 39 circuits. That comparison is limited to the displayed
precision: 6 decimals for amplitudes and probabilities, 4 for phases in units of
pi, and 3 for Bloch components. Rerunning the reference exporter gave a file
byte-identical to `tests/fixtures/cpu-reference.json`.

### limits of this record

- The CPU comparisons cover whole gates only. Fractional frames between steps
  have no CPU reference; unit tests check their mathematical properties.
- For a qubit so weakly entangled that its Bloch length rounds to 1.000, the page
  should show `>0.999`. The live check would also accept `1.000` there.
- Only Chromium was tested. Firefox, Safari, physical mobile devices, and screen
  readers were not.

The historical benchmark is unchanged. `benchmarks/results/cpu-m4-pro-2026-09-14.json`
and `public/data/cpu-baseline.json` both still have SHA-256:

```text
a0fa85352314d91e9b5f7647ca9798ecaf3b30854050be7e1b7ac13f851d07a5
```

## publication review, 2026-10-17

The release integrates web head `8b0820e` with `main` at `6efa07f`, including
merged device preparation and evidence guards. No numerical implementation,
tolerance, recorded artifact, or benchmark methodology changed in this review.

- Combined Python 3.12.11 suite: 981 passed, 820 skipped, zero failures;
  the skips are 673 NVIDIA cases and 147 interpreter cases. Qiskit ran.
- Ruff lint/format and `git diff --check` passed; 41 Python files formatted.
- Node 25.5.0: clean locked install, TypeScript/production build, and all 26
  Playwright/Chromium tests passed. Install audit reported zero vulnerabilities.
  Hosted web and Pages workflows use Node 24.
- Independent review confirmed all nine circuit hashes, the byte-identical
  historical benchmark, all 16 median/p95 calculations, and scoped Pages permissions.
- UI text explicitly labels precomputed CPU data, complete CPU call latency,
  and pending NVIDIA measurements. No real-device validation is implied.

Local Python evidence is saved under ignored
`validation/results/ui-release-20261017/`. Other browser engines and physical
mobile devices remain untested. Publication is authorized; this pre-merge
record does not itself prove deployment. The actual deployment result and live
checks are recorded in [issue #3](https://github.com/rzcheng/QuantumVis/issues/3)
and [PR #4](https://github.com/rzcheng/QuantumVis/pull/4). Historical records below
retain their original branch and publication status.

## review refresh, 2026-10-09

Starting revision: `64991da`, branch `codex/web-demo`. The existing implementation
was rechecked before publication for review. No NVIDIA hardware was available.

- Python 3.12.11: 840 passed, 820 skipped, zero failures; the skips remain 673
  device cases and 147 interpreter cases. Qiskit comparisons ran.
- Ruff lint/format, `pip check`, and source/wheel builds passed.
- Node 24.21.0: clean `npm ci`, TypeScript check, and all 26 Playwright tests
  passed. The browser suite builds and serves the production bundle.
- The install exposed [GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q)
  in the transitive development dependency `source-map-js`. Only its lockfile
  entry changed, from 1.2.1 to 1.2.2. Clean install, typecheck, production build,
  and all 26 browser tests passed again; `npm audit` reported zero vulnerabilities.
- Desktop and 360px expanded-metadata screenshots were visually inspected.
  Independent review verified source hashes, benchmark byte identity, and all
  16 median/p95 values against the saved raw trials.

Local Python JUnit is saved under ignored
`validation/results/session-20261009/web-base-tests.xml`. Browser screenshots
remain under ignored `web/test-results/`. This refresh uses the installed
Playwright Chromium cache and an isolated Node 24 runtime in `/tmp`.
Other browser engines and physical mobile devices remain untested.

Hosted checks passed at `89ff50f`:
[CPU/Qiskit](https://github.com/rzcheng/QuantumVis/actions/runs/37897424950),
[interpreter](https://github.com/rzcheng/QuantumVis/actions/runs/37897424973), and
[web](https://github.com/rzcheng/QuantumVis/actions/runs/37897424991).
Python 3.11–3.14 each reported 655 passed and 1005 skips. The separate Qiskit
job passed 185 cases; Triton 3.6.0 and 3.8.0 each passed 147 interpreter cases
with zero skips. Chromium passed all 26 web tests. Compile-only was intentionally
skipped; no device execution occurred. The CPU-job skips include all 673 device,
147 interpreter, and 185 optional Qiskit cases.

Integration remains tracked in [issue #3](https://github.com/rzcheng/QuantumVis/issues/3)
and [draft PR #4](https://github.com/rzcheng/QuantumVis/pull/4), based on
`feat/triton-backend`. This record does not establish merge or deployment.
The historical verification below describes its original session.

## initial verification, 2026-09-16

Verified on 2026-09-16 (America/New_York), on the development Mac. This record
covers the static engineering demo; it is not NVIDIA validation or a performance
improvement claim. The GitHub workflows are prepared but have not run remotely.

## environment and checks

| Check | Result |
| --- | --- |
| Python export tests | 43 passed, 0 skipped |
| Full existing pytest suite plus export tests | 840 passed, 820 skipped, 0 failed |
| Ruff 0.15.7 lint | Passed |
| Ruff format | 41 files already formatted |
| Clean `npm ci` | Passed; lockfile installed successfully |
| Playwright 1.63.0 / Chromium 153.0.8010.12 | 26 passed, 0 skipped |
| TypeScript 5.9.3 | Passed (`tsc --noEmit`) |
| Vite 8.3.0 production build | Passed, base `/QuantumVis/` |
| Diff whitespace check | Passed |

Python export/test environment: Python 3.12.11, NumPy 2.3.5. The final web checks
ran on Node 24.21.0, matching the CI major version. React/React DOM are 19.3.0.
The host's default Node was 25.5.0; an isolated Node 24 runtime was installed
under `/private/tmp/quantumvis-node-runtime` for the final checks. A shared
Playwright cache lock required the isolated browser cache below:

```bash
cd web
PATH=/private/tmp/quantumvis-node-runtime/node_modules/.bin:$PATH \
  PLAYWRIGHT_BROWSERS_PATH=/private/tmp/quantumvis-browsers npm test
```

The 820 Python skips comprise 673 Linux/NVIDIA device cases and 147 Triton
interpreter cases. They are not GPU validation. The existing optional Qiskit
comparisons ran in the full suite. Python simulator code and its existing
workflows were not changed.

## browser inspection

The production preview was opened in the app's real browser and inspected at
1280×900, 390×900, and 360×900. Playwright separately exercises the real production
bundle in Chromium and saves screenshots under ignored `web/test-results/`.
Desktop, mobile, narrow, and malformed-data screenshots were visually inspected.

- Bell/GHZ/interference presets, Initial/Previous/Next, gate selection, keyboard
  focus and all 33 recorded angles work. The π endpoint shows amplitude −i.
- All three targets have four unique, disjoint pairs covering every index, with
  the correct differing bit. Both arrays expose selected indices in text.
- Both benchmark selections reproduce the raw file's converted values in the
  table. The mobile SVG shows all four measured sizes with readable axis text.
- No unwanted page overflow was found, including expanded metadata/source hashes.
  The mobile state table retains all four accessible column headers.
- Section links, keyboard navigation, raw JSON download, loading, missing data,
  malformed schema/JSON, retry, and reduced motion are checked.
- Normal loading produces no browser console errors, JavaScript exceptions, or
  missing assets. Deliberately missing/malformed data yields visible errors.
- Production JS/CSS/JSON use nested `/QuantumVis/` URLs. Unknown routes and missing
  assets return 404, with no SPA fallback.
- The specified text/accent colors exceed 4.5:1 against the page, panel and
  selected-control backgrounds. Other browser engines and physical mobile
  devices were not tested; no screen-reader certification is claimed.

## data provenance

`public/data/circuits.json` was produced by the existing CPU simulator, with
backend/precision, bit order, Python/NumPy versions and source SHA-256 metadata.
Analytical and seeded randomized tests check complex amplitudes and probabilities;
the committed snapshots are also checked against the independent dense oracle.
The exporter imports neither Torch nor Triton.

The benchmark source and exported download are byte-identical. Both have SHA-256:

```text
a0fa85352314d91e9b5f7647ca9798ecaf3b30854050be7e1b7ac13f851d07a5
```

Original source: `benchmarks/results/cpu-m4-pro-2026-09-14.json`. Recorded timestamp:
2026-09-15T01:38:52.119259+00:00; Apple M4 Pro; complex128; Python 3.12.11; NumPy
2.3.5; seed 20260914; 5 warmups and 31 trials per case. The original dirty-tree
flag, historical project name, revision and source hashes remain unchanged.

## handoff

The local production preview is [http://127.0.0.1:4173/QuantumVis/](http://127.0.0.1:4173/QuantumVis/).
See [README.md](README.md) for normal export/dev/test/build commands and the
remaining Pages setup. No push, merge, Pages enablement, or publication occurred.
The user's pre-existing untracked `docs/web-demo-build-prompt.md` was preserved.
