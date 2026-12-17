import { expect, test } from "bun:test"
import { KiCadRoutingToolsAutorouter } from "../src/index"

test("multi-pin nets retain every terminal as a branch endpoint with a unique id", () => {
  const points = [-2, 0, 2].map(x => ({x, y: 0, layer: "top"}))
  const traces = new KiCadRoutingToolsAutorouter({
    layerCount: 1, minTraceWidth: 0.1,
    bounds: {minX: -5, maxX: 5, minY: -2, maxY: 2}, obstacles: [],
    connections: [{name: "net", pointsToConnect: points}],
  }).solveSync()
  expect(traces).toHaveLength(2)
  expect(new Set(traces.map(t => t.pcb_trace_id)).size).toBe(2)
  expect(traces.map(t => t.connection_name)).toEqual(["net", "net"])
  expect(traces[0].route[0]).toMatchObject(points[0])
  expect(traces[0].route.at(-1)).toMatchObject(points[1])
  expect(traces[1].route[0]).toMatchObject(points[1])
  expect(traces[1].route.at(-1)).toMatchObject(points[2])
})
