# Camera-board recovery repro

The OV9281 camera board has a missing connection between `pcb_port_145` and `pcb_port_344` after the initial checkpoint repairs. The benchmark’s relaxed DRC reports zero errors at that stage because the entire net is absent. The input lists the connection as `source_trace_73` and `source_net_73`.

The same checkpoint recovery used for any input moves nearby branches and reconnects the affected copper. Route eligibility comes from the open netlist terminals and the geometry in the checkpoint. KRT routes each replacement at 0.1 mm clearance.

The completed replay emits 239 unique KRT traces. The physical connectivity audit reports zero opens and shorts, and the relaxed DRC reports zero errors.

## Replay

Build both WASM targets and pin the dataset and evaluator as described in the [benchmark guide](dataset18-followup.md). Run the checkpoint path directly to reproduce the fallback stage.

```sh
bun benchmarks/recover-branches.ts ./benchmark-wasm/grid_router.js \
  /path/to/tscircuit-autorouter /path/to/dataset-srj18/samples/sample014.json \
  /tmp/camera-after.json
```

The [snapshot](snapshots/dataset18-board14-net73.svg) highlights the copper joining the two camera terminals.
