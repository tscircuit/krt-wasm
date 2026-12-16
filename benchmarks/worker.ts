import { resolve } from "node:path";
import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit";

const [variantName, variant, file, out, gridArg, sourceRouter, defaultRuntime] =
	process.argv.slice(2);
if (variant !== "default")
	Bun.plugin({
		name: "benchmark-krt",
		setup(build) {
			build.onResolve({ filter: /^@tscircuit\/krt-wasm$/ }, () => ({
				path: resolve(variant),
			}));
		},
	});
const { evaluateRelaxedDrc } = await import(
	resolve(sourceRouter, "lib/testing/evaluate-relaxed-drc.ts")
);
const input = (await Bun.file(file).json()) as SimpleRouteJson;
const result: {
	sample: string | undefined;
	variant: string;
	options: { gridStep: number; clearance: number; maxIterations: number };
	connections: number;
	solved?: boolean;
	solveMs?: number;
	traceCount?: number;
	traceLength?: number;
	viaCount?: number;
	drcErrors?: { type: string; error_type?: string; message?: string }[];
	error?: string;
	peakRssKiB?: number;
} = {
	sample: file.split("/").at(-1),
	variant: variantName,
	options: {
		gridStep: Number(gridArg),
		clearance: input.defaultObstacleMargin ?? 0.2,
		maxIterations: 300000,
	},
	connections: input.connections.length,
};
const start = performance.now();
let solver: {
	solve(): void;
	solved: boolean;
	failed: boolean;
	error?: unknown;
	srjWithPointPairs?: SimpleRouteJson;
	getOutputSimplifiedPcbTraces(): SimplifiedPcbTrace[];
};
try {
	if (variant === "default") {
		const { AutoroutingPipelineSolver } = await import(resolve(defaultRuntime));
		solver = new AutoroutingPipelineSolver(input, {
			effort: 1,
			cacheProvider: null,
		});
	} else {
		const { KrtAutoroutingPipelineSolver } = await import(
			resolve(sourceRouter, "lib/testing/KrtAutoroutingPipelineSolver.ts")
		);
		solver = new KrtAutoroutingPipelineSolver(input, {
			krtOptions: result.options,
		});
	}
	solver.solve();
	if (!solver.solved || solver.failed)
		throw Error(String(solver.error ?? "Solver did not complete"));
	result.solveMs = performance.now() - start;
	const traces = solver.getOutputSimplifiedPcbTraces();
	result.traceCount = traces.length;
	result.traceLength = traces.reduce(
		(sum: number, t: SimplifiedPcbTrace) =>
			sum +
			t.route.reduce(
				(s: number, p, i: number, a) =>
					i && p.route_type === "wire" && "x" in a[i - 1]
						? s + Math.hypot(p.x - (a[i - 1] as {x:number;y:number}).x, p.y - (a[i - 1] as {x:number;y:number}).y)
						: s,
				0,
			),
		0,
	);
	result.viaCount = traces
		.flatMap((t: SimplifiedPcbTrace) => t.route)
		.filter((p) => p.route_type === "via").length;
	const validation = evaluateRelaxedDrc({
		inputSrj: input,
		srjWithPointPairs: solver.srjWithPointPairs ?? input,
		routedTraces: traces,
	});
	result.drcErrors = validation.errors.map(
		(e: { type: string; error_type?: string; message?: string }) => ({
			type: e.type,
			error_type: e.error_type,
			message: e.message,
		}),
	);
	result.solved = true;
	await Bun.write(
		out.replace(".json", ".routes.json"),
		JSON.stringify({ input, traces, circuitJson: validation.circuitJson }),
	);
} catch (e) {
	result.solved = false;
	result.error = String(e);
	result.solveMs = performance.now() - start;
}
result.peakRssKiB = process.resourceUsage().maxRSS;
await Bun.write(out, JSON.stringify(result, null, 2));
