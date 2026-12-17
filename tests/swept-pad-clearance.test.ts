import { expect, test } from "bun:test"
import { KiCadRoutingToolsAutorouter } from "../src/index"

test("a diagonal cannot shave a pad corner even when both grid nodes are clear", () => {
  const input = {
    layerCount: 1,
    minTraceWidth: 0.1,
    bounds: { minX: 0, maxX: 0.2, minY: -0.2, maxY: 0 },
    connections: [{ name: "signal", pointsToConnect: [
      { x: 0, y: -0.2, layer: "top" },
      { x: 0.2, y: 0, layer: "top" },
    ] }],
    obstacles: [{ type: "rect", center: { x: -1, y: 1 }, width: 2,
      height: 2, layers: ["top"], connectedTo: [] }],
  }
  const [trace] = new KiCadRoutingToolsAutorouter(input, {
    gridStep: 0.2, clearance: 0.1,
  }).solveSync()
  expect(trace.route).toHaveLength(3)
  expect(trace.route[1]).toMatchObject({ x: 0.2, y: -0.2 })
})
