import {expect, test} from "bun:test"
import {KiCadRoutingToolsAutorouter} from "../src/index"
const board = {
  layerCount: 1, minTraceWidth: 0.1,
  bounds: {minX: -2.5, maxX: 2.5, minY: -2, maxY: 2},
  obstacles: [{type: "rect", center: {x: 0, y: 0}, width: 6, height: 0.4,
    ccwRotationDegrees: 90, layers: ["top"], connectedTo: []}],
}
test("a rotated obstacle leaves its actual free side available", () => {
  const traces = new KiCadRoutingToolsAutorouter({...board, connections: [{name: "left", pointsToConnect: [
    {x: -2, y: -1, layer: "top"}, {x: -2, y: 1, layer: "top"},
  ]}]}).solveSync()
  expect(traces).toHaveLength(1)
  expect(traces[0].route.every(p => p.x === -2)).toBe(true)
})
test("routing cannot cross a rotated wall through its unrotated footprint", () => {
  expect(() => new KiCadRoutingToolsAutorouter({...board, connections: [{name: "crossing", pointsToConnect: [
    {x: -2, y: -1, layer: "top"}, {x: 2, y: -1, layer: "top"},
  ]}]}).solveSync()).toThrow()
})
