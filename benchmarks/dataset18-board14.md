# KRT recovery on dataset 18 board 14

The benchmark recovery emits candidate copper for the OV9281 camera board. Relaxed benchmark DRC reports zero errors after local repair, but the original SRJ still requires a connection between `pcb_port_145` and `pcb_port_344`. It appears under both `source_trace_73` and `source_net_73`. This board remains incomplete.

The runner now rejects wholly unrepresented input nets as well as relaxed DRC errors. The coverage guard treats source aliases as one net. It is an additional check for missing copper. Full, independent physical connectivity validation remains part of the benchmark audit.

## Reproduce the candidate evaluation

Use dataset-srj18 commit `b38e23cb1941084d1f77c935699eff425a902db5` and the tscircuit-autorouter evaluator from [#4300](https://github.com/tscircuit/tscircuit-autorouter/pull/4300). Install dependencies in both checkouts. Build the benchmark WASM into a separate folder.

```sh
wasm-pack build rust_router --target nodejs --out-dir ../benchmark-wasm \
  --no-default-features --features benchmark-checkpoints
bun benchmarks/recover-branches.ts ./benchmark-wasm/grid_router.js \
  /path/to/tscircuit-autorouter /path/to/dataset-srj18/samples/sample014.json \
  /path/to/board14-result.json
```

The camera replay reports the unresolved input net and exits with status 1. The runner saves route geometry only when the DRC and coverage checks both succeed.
