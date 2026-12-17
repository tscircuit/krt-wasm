import { expect, test } from "bun:test"
import { KiCadRoutingToolsAutorouter } from "../src/index"

test("separate routing phases have distinct trace identifiers", () => {
  const route = (name: string) => new KiCadRoutingToolsAutorouter({
    layerCount: 1, minTraceWidth: 0.15,
    bounds: { minX: -5, maxX: 5, minY: -5, maxY: 5 }, obstacles: [],
    connections: [{ name, pointsToConnect: [
      { x: -2, y: 0, layer: "top" }, { x: 2, y: 0, layer: "top" },
    ] }],
  }).solveSync()[0]
  const a = route("phase_a")
  const b = route("phase_b")
  expect(a.pcb_trace_id).not.toBe(b.pcb_trace_id)
  expect(a.connection_name).toBe("phase_a")
  expect(b.connection_name).toBe("phase_b")
})
