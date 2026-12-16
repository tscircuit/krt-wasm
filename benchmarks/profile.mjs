import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const [pkg, inputPath, out] = process.argv.slice(2);
const { KiCadRoutingToolsAutorouter: KRT, getKiCadRoutingToolsVersion } =
	await import(pathToFileURL(pkg));
const { input, options } = JSON.parse(await readFile(inputPath, "utf8"));
const measurements = [];
for (let i = 0; i < 4; i++) {
	const cpu = process.cpuUsage(),
		start = performance.now();
	const traces = new KRT(input, options).solveSync();
	measurements.push({
		solveMs: performance.now() - start,
		cpuMicros: process.cpuUsage(cpu),
		traceCount: traces.length,
		viaCount: traces
			.flatMap((t) => t.route)
			.filter((p) => p.route_type === "via").length,
	});
}
await writeFile(
	out,
	JSON.stringify(
		{
			upstream: getKiCadRoutingToolsVersion(),
			measurements,
			peakRssKiB: process.resourceUsage().maxRSS,
		},
		null,
		2,
	),
);
