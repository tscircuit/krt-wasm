import { expect, test } from "bun:test"
import { KiCadRoutingToolsAutorouter } from "../src/index"

test("same-net copper can join without placing a new via too close to a retained via", () => {
  const traces = new KiCadRoutingToolsAutorouter({
    layerCount: 2, minTraceWidth: 0.1,
    bounds: {minX: -3, maxX: 3, minY: -2, maxY: 2}, obstacles: [],
    connections: [{name: "net", pointsToConnect: [
      {x: -1, y: 0, layer: "top"}, {x: 1, y: 0, layer: "bottom"},
    ]}],
    traces: [{type: "pcb_trace", pcb_trace_id: "fixed", connection_name: "net", viaDiameter: 0.3,
      route: [{route_type: "via", x: -0.8, y: 0, from_layer: "top", to_layer: "bottom"}]}],
  }, {gridStep: 0.05, clearance: 0.1}).solveSync()
  const vias = traces.flatMap(t => t.route).filter(p => p.route_type === "via")
  expect(vias.length).toBeGreaterThan(0)
  expect(vias.every(p => Math.hypot(p.x + 0.8, p.y) >= 0.4 - 1e-9)).toBe(true)
})
