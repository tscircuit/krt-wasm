import { expect, test } from "bun:test";
import { KiCadRoutingToolsAutorouter } from "../src/index";

const board = {
	layerCount: 1,
	minTraceWidth: 0.15,
	bounds: { minX: -5, maxX: 5, minY: -5, maxY: 5 },
	obstacles: [],
	connections: [
		{
			name: "new",
			pointsToConnect: [
				{ x: -4, y: 0, layer: "top" },
				{ x: 4, y: 0, layer: "top" },
			],
		},
	],
};

test("new routes avoid compacted preloaded copper", () => {
	const traces = new KiCadRoutingToolsAutorouter(
		{
			...board,
			traces: [
				{
					type: "pcb_trace",
					pcb_trace_id: "fixed",
					connection_name: "other",
					route: [
						{ route_type: "wire", x: 0, y: -4, layer: "top", width: 0.2 },
						{ route_type: "wire", x: 0, y: 4, layer: "top", width: 0.2 },
					],
				},
			],
		},
		{ clearance: 0.2 },
	).solveSync();
	expect(traces).toHaveLength(1);
	expect(traces[0].route.some((p) => Math.abs(p.y) >= 4.3)).toBe(true);
});

test("new routes respect preloaded via diameter", () => {
	const traces = new KiCadRoutingToolsAutorouter(
		{
			...board,
			traces: [
				{
					type: "pcb_trace",
					pcb_trace_id: "fixed",
					connection_name: "other",
					viaDiameter: 1,
					route: [
						{
							route_type: "via",
							x: 0,
							y: 0,
							from_layer: "top",
							to_layer: "bottom",
						},
					],
				},
			],
		},
		{ clearance: 0.2 },
	).solveSync();
	expect(traces).toHaveLength(1);
	expect(traces[0].route.some((p) => Math.abs(p.y) >= 0.8)).toBe(true);
});
