import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit";

const [variantName, variant, file, out, gridArg, sourceRouter, defaultRuntime, optionsArg] =
	process.argv.slice(2);
const { evaluateRelaxedDrc } = await import(
	resolve(sourceRouter, "lib/testing/evaluate-relaxed-drc.ts")
);
const input = (await Bun.file(file).json()) as SimpleRouteJson;
const benchmarkOptions = JSON.parse(optionsArg ?? "{}");
const result: {
	sample: string | undefined;
	variant: string;
	loadedKrtVersion?: string;
	loadedKrtModule?: string;
	loadedKrtModuleSha256?: string;
	krtMode?: string;
	options: { gridStep: number; clearance: number; maxIterations: number; maxRouteAttempts: number };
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
		clearance: benchmarkOptions.clearance ?? input.defaultObstacleMargin ?? 0.2,
		maxIterations: benchmarkOptions.maxIterations ?? 300000,
		maxRouteAttempts: benchmarkOptions.maxRouteAttempts ?? 12,
	},
	connections: input.connections.length,
};
const start = performance.now();
let temporaryWrapperDirectory: string | undefined;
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
		const modulePath = resolve(variant);
		const krt = await import(modulePath);
		result.loadedKrtVersion = krt.getKiCadRoutingToolsVersion();
		result.loadedKrtModule = modulePath;
		result.loadedKrtModuleSha256 = createHash("sha256").update(await readFile(modulePath)).digest("hex");
		result.krtMode = benchmarkOptions.krtMode ?? "native";
		if (result.krtMode === "native") {
			// Consume native SRJ verbatim, as the production GenericLocalAutorouter does.
			const traces = new krt.KiCadRoutingToolsAutorouter(input, result.options).solveSync();
			solver = { solved: true, failed: false, solve() {},
				getOutputSimplifiedPcbTraces: () => traces };
		} else if (result.krtMode === "adapter") {
			// Use an explicit import in the legacy adapter; Bun runtime resolution
			// hooks do not replace ordinary file imports.
			const wrapperPath = resolve(sourceRouter, "lib/testing/KrtAutoroutingPipelineSolver.ts");
			const wrapper = await readFile(wrapperPath, "utf8");
			const importName = '"@tscircuit/krt-wasm"';
			if (wrapper.split(importName).length !== 2)
				throw Error("Expected exactly one KRT import in the source adapter");
			temporaryWrapperDirectory = await mkdtemp(join(resolve(sourceRouter, "lib/testing"), ".krt-benchmark-"));
			const selectedWrapperPath = join(temporaryWrapperDirectory, "solver.ts");
			await writeFile(selectedWrapperPath, wrapper.replace(importName, JSON.stringify(modulePath)));
			const { KrtAutoroutingPipelineSolver } = await import(selectedWrapperPath);
			solver = new KrtAutoroutingPipelineSolver(input, { krtOptions: result.options });
		} else {
			throw Error(`Unknown KRT mode ${result.krtMode}`);
		}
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
if (temporaryWrapperDirectory)
	await rm(temporaryWrapperDirectory, { recursive: true, force: true });
result.peakRssKiB = process.resourceUsage().maxRSS;
await Bun.write(out, JSON.stringify(result, null, 2));
