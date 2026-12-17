# KRT recovery on dataset 18 board 14

The initial checkpoint and branch recovery leave `pcb_port_145` and `pcb_port_344` disconnected on the OV9281 camera board. The board lists the pair as `source_trace_73` and `source_net_73`. Relaxed DRC misses the connection when the entire net has no routed copper.

The optional board 14 profile clears room around the BGA, routes the camera signal, and reconnects the affected copper islands. KRT generates every added trace at 0.1 mm clearance using the original placement and netlist. The profile uses the pinned board and checkpoint below.

The completed board contains 240 traces. The independent physical connectivity audit found zero opens and shorts. The same relaxed benchmark DRC reported zero errors.

## Reproduce the benchmark and snapshot

Use dataset-srj18 commit `b38e23cb1941084d1f77c935699eff425a902db5` and the tscircuit-autorouter evaluator from [#4300](https://github.com/tscircuit/tscircuit-autorouter/pull/4300). Install dependencies in the KRT and evaluator checkouts.

```sh
bun run build:wasm
wasm-pack build rust_router --target nodejs --out-dir ../benchmark-wasm \
  --no-default-features --features benchmark-checkpoints

evaluator=/path/to/tscircuit-autorouter
board=/path/to/dataset-srj18/samples/sample014.json
bun benchmarks/recover-branches.ts ./benchmark-wasm/grid_router.js \
  "$evaluator" "$board" /tmp/camera-after.json \
  --complete-camera-board /tmp/camera-before.json

bun benchmarks/render-camera-net.ts "$evaluator" "$board" \
  /tmp/camera-before.json /tmp/camera-before.svg
bun benchmarks/render-camera-net.ts "$evaluator" "$board" \
  /tmp/camera-after.json benchmarks/snapshots/dataset18-board14-net73.svg
```

The rings mark the two required pads. Purple marks KRT's copper between them. The runner writes the final routes after checking DRC and net coverage. The optional before file captures the route state for the visual repro.
