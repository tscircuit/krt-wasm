import { expect, test } from "bun:test"
import { KiCadRoutingToolsAutorouter } from "../src/index"

const board = {
  layerCount: 1, minTraceWidth: 0.1,
  bounds: { minX: -4, maxX: 4, minY: -0.1, maxY: 0.1 },
  obstacles: [-0.4, 0.4].map(y => ({
    type: "rect", center: { x: 0, y }, width: 10, height: 0.4,
    layers: ["top"], connectedTo: [],
  })),
  connections: [{ name: "signal", pointsToConnect: [
    { x: -3, y: 0, layer: "top" }, { x: 3, y: 0, layer: "top" },
  ] }],
}

test("rounding does not block grid nodes outside the required copper clearance", () => {
  const traces = new KiCadRoutingToolsAutorouter(board, {
    gridStep: 0.1, clearance: 0.1,
  }).solveSync()
  expect(traces).toHaveLength(1)
  expect(traces[0].route.every(p => p.y === 0)).toBe(true)
})

test("a channel narrower than the required clearance remains blocked", () => {
  expect(() => new KiCadRoutingToolsAutorouter(board, {
    gridStep: 0.1, clearance: 0.16,
  }).solveSync()).toThrow()
})
