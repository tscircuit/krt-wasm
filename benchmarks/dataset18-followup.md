# KRT benchmark on dataset 18

KRT routed 15 of 16 pinned dataset-srj18 inputs with verified connectivity at 0.1 mm clearance. Sample014 remains open. The benchmark rejects an omitted net even when relaxed DRC reports zero errors. Two pairs of fixed pads already overlap on sample001.

| Run | Zero benchmark DRC errors | Verified terminal connectivity |
| --- | ---: | ---: |
| Published KRT 0.1.10, kernel 0.24.1 | 0/16 | — |
| Updated KRT, shared 0.05 mm grid | 9/16 | — |
| Updated KRT, tuned per board | 15/16 with verified connectivity | 15/16 |
| Capacity autorouter 0.0.1182, effort 1 | 16/16 | — |

The [fixed-grid results](dataset18-results.json) record the earlier comparison and its build provenance. The board 14 replay uses the same checkpoint runner as any other input. The tuned result measures connectivity and benchmark DRC under these settings. [Board 14 reproduction](dataset18-board14.md)

## Inputs and evaluator

- Dataset-srj18 commit `b38e23cb1941084d1f77c935699eff425a902db5`.
- KRT kernel 0.24.18, using native SRJ inputs. The worker records the KRT module path, version and SHA-256.
- Common tscircuit-autorouter evaluator from [#4300](https://github.com/tscircuit/tscircuit-autorouter/pull/4300), which preserves circular pad copper. The same evaluator and original board geometry were used for both routers.
- Sample001 has two pad pairs that overlap by 0.102 mm in the original KiCad placement. This is visible in copper before either router runs.

## Recorded KRT settings

The tuned run used clearance 0.1 mm, grid 0.05 mm, 2,000,000 search iterations per segment, and 12 route attempts unless specified below.

| Sample | Overrides |
| --- | --- |
| 001 | Grid 0.1 mm |
| 002 | Grid 0.075 mm, 900,000 iterations, layer directions `[0, 1, 0, 1, 0, 1]`, direction preference cost 1,300, via cost 15,000 |
| 006 | Grid 0.075 mm |
| 008 | Grid 0.075 mm, 1,300,000 iterations, one route attempt, 100 rip-up retries, congestion cost 7,000, via cost 18,000 |
| 013 | Grid 0.025 mm |
| 014 | [Checkpoint reproduction and missing net](dataset18-board14.md) |
| 015 | Grid 0.075 mm, 700,000 iterations, one route attempt, 80 rip-up retries |

## Reproduce the shared-grid comparison

Build the KRT packages and install the evaluator’s dependencies. Pass the evaluator checkout containing the circular-pad correction.

```sh
python3 benchmarks/run.py \
  --source-router /path/to/tscircuit-autorouter \
  --default-runtime /path/to/capacity-autorouter/dist/index.js \
  --dataset /path/to/dataset-srj18/samples \
  --router candidate=/path/to/krt-wasm/dist/index.js \
  --router published=/path/to/published-krt/dist/index.js \
  --router default=default \
  --grid-step 0.05 --clearance 0.1 --max-iterations 2000000 \
  --max-route-attempts 12 --timeout 180 --output /path/to/results
```
