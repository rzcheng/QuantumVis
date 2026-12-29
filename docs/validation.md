# Validation records

## Browser playground, 2026-12-29

Code revision: `05231b4`, branch `claude/quantum-playground`; only the verification
records changed after it. The branch adds a browser simulator to the website, with
tests against the CPU backend. Files under `src/`, `benchmarks/`, `validation/`, and
`web/public/data/` are identical to `main`.

| Evidence level | Observed result |
| --- | --- |
| Full Python suite | 856 passed, 1005 skipped, zero failures |
| Same suite from the extracted source archive | 856 passed, 1005 skipped, zero failures |
| Browser simulator against the CPU backend | Passed at `atol=1e-12, rtol=0`; largest amplitude deviation 9.99e-16 |
| Triton interpreter | Not executed; 147 cases skipped |
| Qiskit comparison | Not executed; 185 cases skipped, Qiskit not installed |
| Real NVIDIA device validation | Not executed; 673 cases skipped |
| GPU timing | Not executed |

Environment: Ubuntu 24.04.5 x86-64, Python 3.13.18, NumPy 2.3.5, Ruff 0.15.7.
Ruff lint/format passed with 45 files formatted. The source archive and wheel
built with `python -m build --no-isolation`.

The source archive previously omitted the JSON files that two test modules read.
Before `2dec7cb` changed `MANIFEST.in`, its suite gave 846 passed, 1005 skipped,
3 failed, and 4 errors. The archive now includes those files; the wheel does not. No
test was changed for this, and a missing fixture in a checkout still fails.

The hosted web check failed on several earlier commits of this branch, mainly because
Playwright's tracing added to a count that one browser test makes. It passes on
`05231b4`; the web verification record explains the failures.

The browser result covers whole gates only, and is evidence about the TypeScript
simulator, not the GPU backend. The [web verification record](../web/VERIFICATION.md)
has the browser counts, seeds, versions, and limits. The site was tested in Chromium
only and has not been deployed from this branch. No benchmark ran; the saved CPU
baseline `benchmarks/results/cpu-m4-pro-2026-09-14.json` is unchanged, SHA-256
`a0fa85352314d91e9b5f7647ca9798ecaf3b30854050be7e1b7ac13f851d07a5`.

## Public compile-only probe, 2026-10-18

Dispatched the existing `triton-validation.yml` workflow on `main` at
`3814b0f8de85ce52b15210a5f220e121b9cf859f`, with `compile_only=true`.
[Run 39154822044](https://github.com/rzcheng/QuantumVis/actions/runs/39154822044)
finished with a failed compile-only job and two passing interpreter jobs.
The workflow, production kernel, tests, tolerances, and compiler options were
unchanged; no alternate compiler path or driver patch was used.

| Evidence level | Observed result |
| --- | --- |
| Public CLI compile-only probe | FAIL, exit 1; `compilation_succeeded: null`; no compiled output saved |
| Triton 3.6.0 interpreter | 147 passed, zero failures/errors/skips |
| Triton 3.8.0 interpreter | 147 passed, zero failures/errors/skips |
| Real NVIDIA device validation | Not executed; [issue #1](https://github.com/rzcheng/QuantumVis/issues/1) remains open |
| GPU timing | Not executed |

Compile job environment: Ubuntu 24.04.5 x64, runner image
`ubuntu-24.04` version `20261012.334.1`, Python 3.12.15, Triton 3.8.0,
PyTorch 2.10.0+cpu, NumPy 2.3.5. The public CLI received target `cuda:87:32`,
`TARGET=0`, `BLOCK=256`, grid `1,1,1`, and four warps. Its defaults do not
expose production's `enable_fp_fusion=False`; even a successful probe would
cover only this specialization and these options.

The actual traceback stops in `kernel.create_binder()`, whose
`driver.active.get_current_target()` call raises
`RuntimeError: 0 active drivers ([]). There should only be one.` This is earlier
than the output-generation limitation anticipated in the original guide.
The retained summary remains FAIL with unknown compilation success. The compile
artifact contains only `summary.json`, an empty `stdout.txt`, and `stderr.txt`;
no C stub, PTX, or cubin is present. This is a toolchain limitation in the
existing CPU runner environment, not evidence of numerical kernel failure.

Downloaded artifact hashes and JUnit counters were inspected independently.
The saved kernel and workflow bytes match the dispatched commit; the compile
summary and both interpreter reports contain the same kernel SHA-256:

```text
d2f67c409f05b4881ac2280098e6f284f0d751f184736936ea01a0a83d44599e
```

Both interpreter reports record seed `20260914`, split float32, Python 3.12.15,
PyTorch 2.10.0+cpu, NumPy 2.3.5, and their respective Triton version. Their
passing counts do not establish compilation or device execution.

Local follow-up checks: 981 Python tests passed, 820 skipped (673 NVIDIA and
147 interpreter), zero failures. Ruff lint/format and `git diff --check` passed.

Unmodified artifacts, full job logs, run/artifact metadata, source copies, and
a checksum inventory are retained locally under ignored
`validation/results/compile-only-20261018-run39154822044/`. The original
2026-10-18 documentation commit `00dbefd` was kept local on
`codex/compile-only-probe`; that session did not push code or deploy the site.
A [durable raw evidence copy](../validation/records/compile-only-2026-10-18/README.md)
and derived provenance manifest are published with [issue #8](https://github.com/rzcheng/QuantumVis/issues/8).
They preserve the original FAIL result and source identity; no new probe was run.
No repository harness defect was found. The next required input is
access to the intended Jetson and its installed JetPack/L4T, Python, CUDA-enabled
PyTorch, Triton, and NumPy versions, followed by the existing first-device runbook.

## Acceptance evidence guards, 2026-10-09

Starting revision: `3fc8db1`, branch `codex/nvidia-handoff`.
[Issue #2](https://github.com/rzcheng/QuantumVis/issues/2) fixes reproduced host
protocol gaps: the runner accepted partial passing suites, and the timing smoke
accepted evidence without matching runtime metadata or the actual JUnit report.

The runner now requires exactly 108 validator checks and 673 passing device
cases. The smoke reads `summary.json`, `validator.stdout`, and `gpu-tests.xml`,
requires consistent results and source hashes, and compares the recorded NumPy,
Python, PyTorch, Triton, CUDA build, visible-device selection, device name/index,
and capability to the current process before timing. Missing or inconsistent
evidence is rejected without producing a timing artifact. Matching these fields
does not establish physical-board UUID or installed-driver identity.

| Check | Result |
| --- | --- |
| macOS arm64, Python 3.12.11, NumPy 2.3.5, Qiskit 2.5.2 | 938 passed, 820 skipped, zero failures |
| Runner protocol suite | 87 passed, zero skips |
| Timing-smoke protocol suite | 122 passed, zero skips |
| Device suite collection only | 673 cases collected; no execution |
| Ruff 0.15.7 lint / format | Passed; 39 Python files formatted |
| Source archive / wheel build | Passed with `python -m build --no-isolation` |
| Diff whitespace and independent review | Passed; review's missing-JUnit finding fixed and rechecked |

Full verification used `PYTHONPATH=src` and the development checkout's Python
virtual environment in the isolated worktree. The final JUnit report is retained
under ignored `validation/results/session-20261009/final-guard-tests.xml`.
The 820 skips are 673 NVIDIA cases and 147 interpreter cases. Protocol fixtures
are explicitly synthetic and are not evidence of GPU numerical success.

Production CPU/GPU sources, numerical tolerances, device/interpreter suites,
the original smoke workload and timing boundary, and historical artifacts are
unchanged. No GPU benchmark ran. The intended Jetson is unavailable this session;
[issue #1](https://github.com/rzcheng/QuantumVis/issues/1) remains open for the
actual device preflight, acceptance, and original post-acceptance timing smoke.

## Project rename, 2026-09-16

The project was renamed to QuantumVis on 2026-09-16. Earlier records refer to the
package and source paths at their recorded revisions; their commands and hashes
are historical evidence. Current commands use `quantumvis`. The saved CPU baseline
and raw validation artifacts remain unchanged.

Starting revision: `a303d8d`. Local Python 3.12 verification: **797 passed, 0 failed,
820 skipped** (673 device and 147 interpreter cases). Ruff lint/format, package
build, dependency check, and Bell/GHZ examples passed. The renamed preflight exits
2 with BLOCKED on this Mac. All 39 Python files differ only by project naming;
no numerical operations or tolerances changed. The built wheel/source archive
contain the renamed package. No NVIDIA execution or new GPU timing is claimed.

## First-device preparation, 2026-09-16

Starting revision: `aeaedce`. Added preflight, a three-stage device runbook, a
restricted post-acceptance H timing smoke, and a platform/package audit. Production
kernel arithmetic, CPU reference, device tests, and numerical tolerances are
unchanged. No NVIDIA computation or GPU benchmark ran during this preparation.

| Check | Result |
| --- | --- |
| macOS Python 3.12.11, with Qiskit | **797 passed, 0 failed, 820 skipped** |
| Clean temporary Python 3.11.9 CPU environment | **612 passed, 0 failed, 1005 skipped** |
| New host-only preflight / benchmark protocol tests | 32 passed; no simulated GPU numerical success |
| Mac preflight with `--smoke --json` | BLOCKED, exit 2; kernel import not attempted, smoke NOT_RUN |
| Ruff lint / format | Passed; 39 Python files formatted |
| Build / pip check / examples | Wheel and source archive built; both environments passed pip check; Bell/GHZ assertions passed |
| Hosted interpreter, starting revision `aeaedce` | **147 passed, 0 failed, 0 skipped**, Triton 3.8.0, Torch 2.10.0+cpu, Python 3.12.14 |
| Hosted CPU matrix, implementation revision `1a9a20a` | Python 3.11/3.12/3.13/3.14: **612 passed, 0 failed, 1005 skipped each**; lint, format, examples, CPU smoke and builds passed |
| Hosted Qiskit job, `1a9a20a` | **185 passed, 0 failed, 0 skipped** |
| Hosted interpreter matrix, `1a9a20a` | Triton 3.6.0 and 3.8.0: **147 passed, 0 failed, 0 skipped each** |

The [CPU matrix](https://github.com/rzcheng/QuantumVis/actions/runs/35063367767)
and [interpreter matrix](https://github.com/rzcheng/QuantumVis/actions/runs/35063367779)
both completed successfully. Logs and both interpreter JUnit artifacts were
downloaded and inspected. The later documentation commit only records these
results; production/test code is the tested implementation revision. Compile-only
was skipped by its manual-job condition, and remains unexecuted.

The [hosted interpreter run](https://github.com/rzcheng/QuantumVis/actions/runs/35062312183)
executed actual production source with `TRITON_INTERPRET=1`; its JUnit artifact
was downloaded and inspected. The manual compile-only job was skipped, so no
compilation result is claimed. An additional interpreter job now targets Triton
3.6.0, matching the desktop Torch 2.10 dependency. The unchanged kernel hash in the
artifact is `244a64f123384262a8bddb3e3ae0b070252415baddcbab3c49a2743846bcc3bc`.

Python support is widened to 3.11+ after local suite verification; 3.11–3.14 are
configured in CPU CI. Python 3.10 is not accepted: `datetime.UTC` and the pinned
NumPy version require 3.11. The clean Python 3.11 environment lacks Qiskit, so its
1005 skips are 185 external comparisons, 147 interpreter, and 673 device cases.
The main Mac environment skips only the latter two groups. Skips are not validation.

Preflight's default READY is an eligibility/import result; `--smoke` additionally
requires the production X result. Metadata-only tests do not establish a working
Jetson stack. Published Triton aarch64 wheels were confirmed through PyPI metadata,
but Ryan's model/JetPack/Python ABI and compatible NVIDIA Torch stack remain unknown.
The preflight reports CUDA build and queried runtime versions separately; a
missing optional CUDA Python runtime-query binding is explicitly recorded.

The timing smoke is prepared but unexecuted. It requires a passing, zero-skip
acceptance report for unchanged source, records complete synchronized `run()`
latency, and preserves raw trials and provenance. It adds no performance claim.
Local logs/JUnit/CI downloads are under ignored
`validation/results/device-prep-2026-09-16/`. The next device acceptance still
requires all 108 standalone checks and 673 real-device pytest cases.

## Hardware-free preparation and Jetson metadata, 2026-09-16

Starting revision: `eaefc21`, branch `feat/triton-backend`. Production kernel,
CPU/GPU simulator code, numerical budgets, real-device suites, and benchmark
methodology are unchanged. No GPU dependencies were installed on this Mac.

| Evidence level | Result this session |
| --- | --- |
| CPU reference correctness / host tooling | **765 passed, 0 failed, 820 skipped** in 2.37 s; includes 185 Qiskit comparisons |
| Triton interpreter validation | **0 executed**; 147 cases collected and skipped; Linux CI prepared |
| Triton compile-only validation | **0 executed**; manual explicit-SM-8.7 Linux CLI probe prepared; upstream limitation documented |
| Real NVIDIA device validation | **0 executed**; 673 cases skipped; actual acceptance runner exited 2, UNAVAILABLE, without GPU pytest |
| Performance benchmarking | Not run; existing saved CPU baseline is unchanged; no GPU timing or speedup claim |

Environment: macOS 15.7 arm64, Apple M4 Pro, Python 3.12.11, NumPy 2.3.5,
pytest 9.0.3, Ruff 0.15.7, build 1.4.0, CPU-only PyTorch 2.10.0, Qiskit 2.5.2.
Triton and NVIDIA hardware are unavailable. Passing host tests do not count as
interpreter or device validation. The 26 new passing cases test metadata policy
and report aggregation only, bringing the acceptance-runner file to 59 tests.

The original runner's missing-`nvidia-smi` rejection was reproduced against its
previous source using synthetic passing child reports; no GPU computation was
simulated. Its cause was unconditional acceptance of metadata only through
`nvidia-smi` exit code zero. The new path records recognizable Orin/L4T files and
complete real-validator CUDA metadata when that executable is absent. Host tests
reject unknown models, unsupported capability, unavailable CUDA, incomplete
metadata, driver errors/timeouts, failed validation, and skipped GPU cases.
Actual Jetson execution remains unverified.

Diff review caught an overly broad Orin label match: a synthetic unknown Orin
board initially passed metadata identification. The strengthened regression
failed, the matcher was restricted to AGX Orin / Orin NX / Orin Nano, and the
full local suite was rerun. No hardware was involved in this policy check.

Ruff lint passed; all **35 Python files** passed formatting. Source distribution
and wheel builds succeeded. Workflow YAML and the embedded compile-probe Python
syntax were checked locally; neither Linux job was executed in this session.
The existing CPU workflow and optional dependency boundaries are unchanged.

Local JUnit/build logs and the actual Mac UNAVAILABLE run are retained under
ignored `validation/results/hardware-free-2026-09-16/`. No skipped check is
recorded as a numerical success. See [the GPU guide](gpu-validation.md) for the
separate commands and limits of each evidence level.

The compile-only subtask stops at Triton 3.8.0's public CLI: its output path still
accesses an active driver and does not expose the production fusion option.
The opt-in CI probe records its actual outcome, including failure; no undocumented
compiler API or driver patch is added. On CLI failure, compilation success is
unknown rather than inferred from partial output. Do not build additional
hardware-free infrastructure before the first NVIDIA run.

Next acceptance milestone: run the unchanged 108-check validator and all 673
device cases on compatible NVIDIA hardware, preserve their environment/logs, and
resolve real failures without weakening tests. Milestone 2 is not complete.

## Independent reference and robustness review, 2026-09-15

Starting revision: `3cc8293`, branch `feat/triton-backend`. CPU simulator source,
the original 376 CPU tests, Triton source, numerical tolerances, and timing
boundaries are unchanged. This review adds optional Qiskit verification, expands
real-device test coverage, and fixes an observed benchmark provenance defect.

| Check | Result |
| --- | --- |
| Full local suite with Qiskit 2.5.2 | **739 passed, 0 failed, 673 GPU cases skipped**, 2.14 s |
| Qiskit comparison file | 185 passed, 0 failed/skipped, 1.04 s; Python/NumPy/Qiskit/seed/tolerances recorded in JUnit |
| Benchmark tests | 51 passed, including two real subprocess installed-source cases |
| Fresh CPU-only wheel environment | **554 passed, 0 failed, 858 skipped**, 1.83 s; 673 GPU + 185 optional Qiskit skips |
| Fresh environment dependency boundary | PyTorch, Triton, and Qiskit absent; import resolves to the installed wheel |
| CPU-only wheel GPU validator | UNAVAILABLE, exit 2, 0 checks; missing packages recorded |
| Ruff lint / format | All checks passed; 34 Python files formatted |
| Packaging / dependencies | Wheel and source archive built; optional metadata and archive contents inspected; `pip check` passed |
| Bell / GHZ examples | Analytical assertions and deterministic samples passed |
| CPU benchmark smoke | 8 H/RX cases at 8/10 qubits; 24 raw timings; correctness prechecks and all 8 imported-module hashes verified |
| CI configuration | YAML parses; separate Qiskit job added with JUnit retention; hosted jobs not run |

The 187 new passing cases are 185 external comparisons and 2 provenance
regressions. The 39 new GPU cases cover all nine gates at three targets in
18-qubit states, two 64-gate circuits, and ten offset-view/guard-region cases.
They **only collected and skipped** here. Their device allocations, execution,
and assertions remain unverified until the full NVIDIA suite actually passes.
The existing one-command acceptance runner includes them automatically.

Qiskit comparisons use named gates and its own state evolution, never production
matrices. A supplementary sensitivity experiment changed three temporary copies
of the CPU source: reversed Y phase caused 10 failures, reversed CX direction
caused 28, and replacing RZ with a globally shifted phase gate caused 1. All three
incorrect implementations were rejected while preserving unitary norm; no such
mutation touched the repository. These are manual checks of test sensitivity,
not additional passing pytest cases. See [external verification](external-verification.md).

The provenance defect was reproduced by importing a different temporary copy of
the CPU implementation: the old harness recorded checkout hashes that did not
match the imported code. The fix checks imported-module hashes before timing and
records their paths. A mismatch now exits 2 without an artifact; a byte-identical
copy runs successfully. The numerical implementation, timed region, raw-trial
retention, statistics, and existing saved benchmark artifact are unchanged.

Local smoke/JUnit output is retained under ignored `validation/results/`; it is
not a performance comparison or GPU acceptance result. No new speedup claim is
made. NVIDIA compilation/correctness, GPU performance, and hosted CI remain open.

## NVIDIA acceptance handoff, 2026-09-15

Added `scripts/validate_nvidia.py` to collect complete remote acceptance evidence
with one command, while retaining the existing quick validator. Simulator code,
CPU/GPU numerical tests, tolerances, and benchmark methodology are unchanged.

Reproduced the acceptance hazard on this Mac: the real GPU pytest file returned
exit code 0 with all 634 tests skipped. The new runner checks the JUnit case
outcomes, rejects zero-test/inconsistent reports, and requires both validation
stages and driver/package capture to pass before reporting PASS. Source hashes
must also be unchanged across execution. Existing output directories are refused.

Local checks: 33 host-side evidence/command tests passed. A real invocation
created `validation/results/mac-handoff-2026-09-15`, retained failure diagnostics
and environment/source details, reported UNAVAILABLE, and exited 2 without
launching GPU pytest. These records are locally ignored artifacts, not a GPU
acceptance result. Actual NVIDIA execution is still required for Milestone 2.

Final local checks: **552 passed, 0 failed, 634 explicitly skipped** in 1.20 s.
Ruff lint passed and all 33 Python files satisfied formatting. Source distribution
and wheel builds passed; the extracted source archive includes the new script,
helper, and tests, and its script's `--help` command passed. The 33 additional
passing tests exercise evidence collection, not device execution. CPU benchmarks
were not rerun because neither the simulator nor timing methodology changed.

## Triton source and CPU benchmark follow-up

Session: 2026-09-14 local time (artifact timestamps use UTC). Branch:
`feat/triton-backend`, starting from `fe09a9c`. Local acceptance is complete;
**Milestone 2 remote acceptance remains incomplete**.

| Check | Result |
| --- | --- |
| `.venv/bin/python -m pytest -q` | 519 passed, 0 failed, 634 explicitly skipped, in 1.07 s |
| Existing CPU cases | All original 376 pass; CPU source and existing CPU tests unchanged |
| Added passing host cases | 29 capability decisions, 38 GPU interface boundaries, 27 CLI/error-budget checks, 49 benchmark checks |
| Real GPU cases | 634 skipped: Darwin, CPU-only PyTorch, CUDA unavailable, Triton missing |
| `.venv/bin/python -m quantaforge.validate_gpu --json` | UNAVAILABLE, exit 2, 0 device checks; environment metadata emitted |
| Ruff lint / format | All checks passed; 30 files already formatted |
| Package build | Source distribution and wheel built successfully without installing GPU dependencies |
| Extracted source archive | 519 passed, 0 failed, 634 skipped in 1.31 s; benchmark/test helpers included |
| Isolated wheel target | GPU source/validator present; dependencies marked optional; Mac validator exits 2 with metadata |
| Bell / GHZ examples | Analytical assertions and seeded sampling passed |
| CPU CLI smoke | 8 H/RX cases at 8/10 qubits, 24 raw timings, valid JSON and successful prechecks |
| Recorded CPU sweep | 16 H/RX cases at 8/12/16/18 qubits, 496 timings; all 9 source hashes verified |

The increased test count comes from host-side failure/precision/benchmark checks
and a parameterized real-device matrix across gates, qubit counts, targets, seeds,
analytical states, inverse rotations, circuits, raw storage contracts and streams.
Host tests do not mock numerical GPU success. Skipped cases are not GPU validation.

The saved [CPU artifact](../benchmarks/results/cpu-m4-pro-2026-09-14.json) records
Apple M4 Pro, Python 3.12.11, NumPy 2.3.5, complex128, raw trials, NumPy/BLAS/thread
configuration and source hashes. Example complete H-call timings: 8 qubits/target
0 median 20,958 ns, p95 22,187.5 ns; 18 qubits/target 0 median 1,931,458 ns, p95
2,529,562.5 ns. These are a single warmed sweep, not a speedup or kernel-only
measurement. The methodology and metadata correction are recorded in
[benchmarking.md](benchmarking.md).

Review reproduced five capability-test failures caused by accepting only the
string `1` for interpreter mode. Triton also recognizes other truthy spellings.
Detection now matches those spellings and checks in-process overrides; all 29
runtime tests pass. The raw wrapper also rejects a cached interpreted function.
The validator now emits FAIL with metadata before re-raising compilation/launch
exceptions, preserving debugging information rather than treating them as skips.

Unverified: kernel compilation, numerical GPU agreement, CUDA stream behavior,
GPU timings, hosted CI, and external-simulator comparisons. Error thresholds are
prespecified engineering budgets, not hardware-calibrated tolerances. Follow
[gpu-validation.md](gpu-validation.md) and capture all five remote acceptance
conditions before marking Milestone 2 complete.

## Initial CPU validation record (before this follow-up)

Date: 2026-09-14. Milestones 0 and 1 accepted locally. Milestone 2 is not complete.

## Environment

- macOS arm64, Apple M4 Pro; Python 3.12.11.
- NumPy 2.3.5, pytest 9.0.3, Ruff 0.15.7, build 1.4.0.
- setuptools 80.9.0 and wheel 0.45.1 for packaging.
- Local `.venv` reused installed NumPy/pytest through `--system-site-packages`;
  only the small missing lint/build tools were downloaded. Standard clean setup
  commands and pinned direct development dependencies are provided in the README.
- No NVIDIA driver, CUDA device, or Triton installation. The default Python 3.14.2
  has PyTorch 2.10.0 without CUDA; MPS also reports unavailable in this session.

## Checks

| Check | Result |
| --- | --- |
| `.venv/bin/python -m pytest` | 376 passed, 0 failed, 0 skipped; 0.27 s in the recorded run |
| `.venv/bin/ruff check .` | All checks passed |
| `.venv/bin/ruff format --check .` | 17 files already formatted |
| Bell example | Analytical amplitude assertion passes; probabilities 0.5 at 00 and 11 |
| Four-qubit GHZ example | Analytical amplitude assertion passes; probabilities 0.5 at 0000 and 1111 |
| `.venv/bin/python -m build --no-isolation` | Source distribution and wheel built successfully |
| Extracted source archive, with plugin autoload disabled | 376 passed in 0.30 s; test helper and reproduction files present |
| Wheel installed to an isolated temporary target | Import resolved to installed wheel; both analytical examples passed |
| Fresh dependency resolution (`pip install --dry-run --ignore-installed -r requirements-dev.txt`) | All pinned dependencies resolved successfully |

Test runtime is a test-runner report, **not a simulator benchmark**. No runtime
comparison or performance improvement is claimed.

The suite includes independent dense single-qubit/controlled operators, all target
positions over multiple sizes, seeded random normalized states, 60-gate random
circuits, analytical phase checks, inverse rotations, Bell/GHZ, input preservation,
strict validation, probabilities, deterministic sampling, and sampling statistics.
Gate tests use absolute tolerance `1e-12` with zero relative tolerance.

An additional read-only review independently checked 660 CX/CZ cases over every
distinct control/target pair for 2–10 qubits using full-index permutation/phase
arithmetic. Maximum amplitude error was exactly zero. This manual check is
supplementary; the committed pytest suite is the reproducible acceptance check.

## Issues found and resolved

- The first source archive omitted the independent oracle helper and other
  reproduction files because setuptools' default selection only included test
  filenames. Archive inspection established the cause; `MANIFEST.in` now includes
  all Python tests, examples, technical docs, and development requirements.
- Review exposed a future GPU precision mismatch: ordinary float32-rounded states
  can fail strict complex128 input validation. The GPU decision note now separates
  public-backend comparison from raw-kernel comparison on rounded inputs. No CPU
  tolerance was changed.

## Unverified boundaries

No GPU kernel execution, CPU/GPU differential testing, trusted external simulator
comparison, profiler run, benchmark, or hosted CI run has occurred. Python 3.13/3.14
are configured in CI but have not run the complete suite locally. GPU dtype/layout
and tolerances remain proposed until measured on a supported device. Very deep
circuits may exceed the strict CPU norm tolerance; no arbitrary-depth guarantee is
made. The backend deliberately incurs working copies and exponential memory use.
