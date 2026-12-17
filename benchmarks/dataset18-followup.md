# Native KRT benchmark on dataset 18

The same replay pipeline connected all 16 boards from the pinned SRJ inputs. Fifteen boards passed one of three shared KRT profiles. The remaining board passed the general checkpoint recovery. The replay uses the original placement and netlist with 0.1 mm routing clearance.

| Check | Result |
| --- | ---: |
| All required terminals physically connected | 16/16 |
| Zero relaxed benchmark DRC errors | 16/16 |
| Zero shorts introduced by routing | 16/16 |
| Zero physical shorts, including fixed copper | 15/16 |

Two pad pairs already overlap on sample001’s original copper. The physical audit counts those separately from routing-induced shorts.

## Reproduce

Use dataset-srj18 commit `b38e23cb1941084d1f77c935699eff425a902db5` and the tscircuit-autorouter evaluator from [#4300](https://github.com/tscircuit/tscircuit-autorouter/pull/4300). Install the KRT and evaluator dependencies.

```sh
bun run build:wasm
wasm-pack build rust_router --target nodejs --out-dir ../benchmark-wasm \
  --no-default-features --features benchmark-checkpoints

evaluator=/path/to/tscircuit-autorouter
samples=/path/to/dataset-srj18/samples
mkdir -p /tmp/krt-routes
for board in "$samples"/sample*.json; do
  bun benchmarks/replay-krt-portfolio.ts ./benchmark-wasm/grid_router.js \
    "$evaluator" "$board" "/tmp/krt-routes/$(basename "$board")" || exit 1
done
```

The replay tries the three profiles in order for each input. The second profile alternates layer directions according to the input layer count. The third enables congestion-aware rip-up. If these profiles do not pass the benchmark checks, the runner opens a checkpoint and tries bounded recovery. It ranks nearby generated branches by their distance to a blocked terminal and tries both endpoint directions. The solver routes moved branches and reconnects copper islands before the runner checks the full board.

The benchmark runner gates completion on relaxed DRC and net coverage. The results above also passed a separate physical connectivity audit against the original terminals.

[Fixed-grid comparison](dataset18-results.json) · [Camera-board reproduction](dataset18-board14.md)
