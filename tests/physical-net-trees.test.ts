import {expect, test} from "bun:test"
import {KiCadRoutingToolsAutorouter} from "../src/index"
const board = {layerCount: 2, minTraceWidth: 0.1,
  bounds: {minX: -4, maxX: 4, minY: -3, maxY: 3}, obstacles: []}

test("a new pin joins the nearest connected terminal rather than the previous pin", () => {
  const traces = new KiCadRoutingToolsAutorouter({...board, connections: [{name: "net", pointsToConnect: [
    {x: -2, y: 0, layer: "top"}, {x: 2, y: 0, layer: "top"}, {x: -1, y: 2, layer: "top"},
  ]}]}).solveSync()
  expect(traces).toHaveLength(2)
  const branch = traces.find(t => t.pcb_trace_id.endsWith("segment_1"))!
  expect(branch.route[0]).toMatchObject({x: -2, y: 0, layer: "top"})
  expect(branch.route.at(-1)).toMatchObject({x: -1, y: 2, layer: "top"})
})

test("a later same-net connection reuses an existing layer transition", () => {
  const start = {x: -1, y: 0, layer: "top", pointId: "A"}
  const traces = new KiCadRoutingToolsAutorouter({...board, connections: [
    {name: "first", rootConnectionName: "net", pointsToConnect: [start, {x: 1, y: 0, layer: "bottom"}]},
    {name: "second", rootConnectionName: "net", pointsToConnect: [start, {x: 2, y: 0, layer: "bottom"}]},
  ]}).solveSync()
  expect(traces.flatMap(t => t.route).filter(p => p.route_type === "via")).toHaveLength(1)
  expect(traces).toHaveLength(2)
})
