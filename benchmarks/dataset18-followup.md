# KRT dataset 18 follow-up

This report records the intermediate run. Its table counts the relaxed benchmark DRC result. An independent terminal-by-terminal audit of the later tuned build confirmed 15 of 16 boards. Board 14 had an open net that the relaxed evaluator did not report.

The updated KRT build passes **9 of 16 boards with zero benchmark DRC errors**. The published KRT build passes **0 of 16**, and the default capacity router passes **16 of 16**. Seven KRT boards remain unresolved. This is progress, not a full-dataset pass.

| Router | Completed | Zero-error DRC | Process timeouts |
| --- | ---: | ---: | ---: |
| Published KRT 0.1.10 / kernel 0.24.1 | 3/16 | 0/16 | 1 |
| Candidate through the routing-fix stack / kernel 0.24.18 | 9/16 | 9/16 | 0 |
| Default capacity router 0.0.1182, effort 1 | 16/16 | 16/16 | 0 |

KRT passes samples **003, 004, 005, 007, 009, 010, 011, 012, 016**. Samples **001, 002, 006, 008, 013, 014, 015** still fail to complete. Failed/partial routing is never counted as a pass.

## Conditions and corrections

All 16 inputs are pinned to dataset-srj18 commit `b38e23cb1941084d1f77c935699eff425a902db5`. The native KRT runs consume the original SRJ directly, preserving its terminals, pad types, rotation and retained traces. Both KRT builds use grid 0.05 mm, clearance 0.1 mm, 2,000,000 search iterations per segment, and a 180-second process limit. The candidate uses 12 bounded route attempts; the published implementation only has its original four fixed plans. The default router uses its normal effort-1 pipeline and the same 180-second process limit. No input geometry or declared rule was edited.

Candidate routing was run with three processes in parallel; published and default runs were sequential. These are local correctness measurements, **not a controlled speed comparison**. The input hashes, module/binary hashes, options, failures and results are in `KRT-dataset18-results.json`.

Two benchmark defects were corrected:

1. The original Bun import override did not select the candidate package. The old 80-run KRT comparison is invalid. Native/direct imports now record the loaded version and module hash. Regression coverage proves both native and legacy-adapter modes invoke the selected implementation.
2. The evaluator converted circular SRJ oval SMT pads into squares. This enlarged copper and falsely rejected routes near circle corners. The fix preserves circular copper; all clearance thresholds are unchanged. The corrected evaluator was applied to **all three routers**. Identical stored routes were reevaluated, preserving their existing connectivity metadata and changing only the circular pad representation. The default router remains 16/16. A fresh native run through the committed worker reproduces the corrected evaluation on sample003.

The evaluator is based on autorouter commit `2b586c2fdf589d4fd7efaf8bccb302ded055e8cb`, checks 0.0.286, with the circular-pad correction in [autorouter #4300](https://github.com/tscircuit/tscircuit-autorouter/pull/4300). Its relaxed trace/via checks are the common pass criterion. These results do not assess every possible PCB property.

## Separate fixes

The following draft KRT PRs are stacked in order above the upstream update (#28):

| PR | Issue |
| --- | --- |
| [#29](https://github.com/tscircuit/krt-wasm/pull/29) | Same-net aliases on routed copper |
| [#30](https://github.com/tscircuit/krt-wasm/pull/30) | Escape states on all four pad sides |
| [#31](https://github.com/tscircuit/krt-wasm/pull/31) | Search-limit diagnostics and adaptive search budgets |
| [#32](https://github.com/tscircuit/krt-wasm/pull/32) | Obstacle grid rounding |
| [#33](https://github.com/tscircuit/krt-wasm/pull/33) | Selected-build loading in the benchmark |
| [#34](https://github.com/tscircuit/krt-wasm/pull/34) | Rotated rectangle obstacles and pad escapes |
| [#35](https://github.com/tscircuit/krt-wasm/pull/35) | Individual traces for multi-pin branches |
| [#36](https://github.com/tscircuit/krt-wasm/pull/36) | Physical terminal trees and reuse of existing connectivity |
| [#37](https://github.com/tscircuit/krt-wasm/pull/37) | Same-net via spacing |
| [#38](https://github.com/tscircuit/krt-wasm/pull/38) | Bounded congestion-informed route retries |
| [#39](https://github.com/tscircuit/krt-wasm/pull/39) | Standard SRJ source/port IDs and distinct PCB IDs |
| [#40](https://github.com/tscircuit/krt-wasm/pull/40) | Pad-center states for legal layer escapes |
| [#41](https://github.com/tscircuit/krt-wasm/pull/41) | Circular/oval obstacle outlines |

The autorouter repository has its own two-PR stack: [#4299](https://github.com/tscircuit/tscircuit-autorouter/pull/4299) prevents unchecked copper jumps while restoring short KRT stitches, and [#4300](https://github.com/tscircuit/tscircuit-autorouter/pull/4300) preserves circular pads during DRC conversion.

## Validation and remaining work

The candidate passes **31 Bun tests**, **7 Rust kernel tests**, TypeScript checking and the WASM/TypeScript build. The existing BGA and RP2040 circuit fixtures have zero DRC errors; changed visual snapshots were inspected. Focused autorouter tests cover the short-stitch and circular-pad corrections. CI status is linked from each PR.

An earlier-stage run (through #38, before the pad-center and oval follow-ups) with 32 route attempts on the seven unresolved boards produced no new clean passes; sample002 hit its 180-second cap. Raising the retry budget alone does not solve the remaining problems. Failures include search-budget exhaustion, routes that trap later terminals, and dense escape cases. The isolated failing connection source_trace_35 on sample013 is now routable after the oval fix, but other connections on that board remain blocked. Do not describe that isolated fix as a full-board success.

KRT should remain an experimental option while those seven boards are resolved. This work does not establish parity with the default router.

## Reproduce

Build the candidate and install the pinned evaluator dependencies. Use the evaluator checkout containing #4300. The runner defaults to native KRT input; `--krt-mode adapter` explicitly selects the legacy benchmark adapter.

```sh
python3 benchmarks/run.py \
  --source-router /path/to/tscircuit-autorouter \
  --default-runtime /path/to/capacity-autorouter/dist/index.js \
  --dataset /path/to/dataset-srj18/samples \
  --router candidate=/path/to/krt-wasm/dist/index.js \
  --router published=/path/to/published-krt/dist/index.js \
  --router default=default \
  --krt-mode native --grid-step 0.05 --clearance 0.1 \
  --max-iterations 2000000 --max-route-attempts 12 \
  --timeout 180 --output /path/to/results
```

The attached npm tarball is a local candidate, with package version still 0.1.10; it has not been published. The evidence archive contains the corrected result rows, routed artifacts, frozen module and input hashes.
