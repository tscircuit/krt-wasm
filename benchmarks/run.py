"""Run KRT variants on identical SRJ inputs using the existing router evaluator."""
import argparse
import json
from pathlib import Path
import subprocess
import time

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--source-router", type=Path, required=True)
parser.add_argument("--default-runtime", type=Path, required=True)
parser.add_argument("--dataset", type=Path, required=True)
parser.add_argument("--router", action="append", required=True, help="NAME=/absolute/path/to/dist/index.js, or NAME=default")
parser.add_argument("--grid-step", type=float, default=0.1)
parser.add_argument("--clearance", type=float)
parser.add_argument("--max-iterations", type=int, default=300000)
parser.add_argument("--max-route-attempts", type=int, default=12)
parser.add_argument("--krt-mode", choices=["native", "adapter"], default="native")
parser.add_argument("--timeout", type=float, default=30)
parser.add_argument("--output", type=Path, required=True)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
for entry in args.router:
    name, module = entry.split("=", 1)
    for sample in sorted(args.dataset.glob("sample*.json")):
        output = (args.output / f"{name}-{sample.stem}.json").resolve()
        output.unlink(missing_ok=True)
        start = time.monotonic()
        with output.with_suffix(".log").open("w") as log:
            try:
                status = subprocess.run(["bun", str(Path(__file__).with_name("worker.ts")), name, module,
                    str(sample.resolve()), str(output), str(args.grid_step), str(args.source_router.resolve()),
                    str(args.default_runtime.resolve()), json.dumps({"maxIterations": args.max_iterations, "maxRouteAttempts": args.max_route_attempts,
                        "krtMode": args.krt_mode,
                        **({"clearance": args.clearance} if args.clearance is not None else {})})], stdout=log, stderr=log, timeout=args.timeout)
            except subprocess.TimeoutExpired:
                status = None
        if not output.exists():
            output.write_text(json.dumps({"sample": sample.name, "variant": name, "solved": False,
                "error": "timeout" if status is None else "worker failed"}))
        result = json.loads(output.read_text())
        print(name, sample.name, result["solved"], round(time.monotonic()-start, 3), flush=True)
