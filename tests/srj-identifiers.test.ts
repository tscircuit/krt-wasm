import {expect, test} from "bun:test"
import {KiCadRoutingToolsAutorouter} from "../src/index"
const board = {layerCount: 2, minTraceWidth: 0.1,
  bounds: {minX: -4, maxX: 4, minY: -3, maxY: 3}}

test("snake-case port ids preserve the terminal's actual pad layer", () => {
  const traces = new KiCadRoutingToolsAutorouter({...board,
    obstacles: [{type: "rect", center: {x: 0,y: 0}, width: 1, height: 1,
      layers: ["top"], connectedTo: ["P"]}],
    connections: [{name: "signal", source_trace_id: "source_parent", pointsToConnect: [
      {x: 0, y: 0, pcb_port_id: "P"}, {x: 3, y: 0, layer: "bottom"},
    ]}],
  }).solveSync()
  expect(traces[0].source_trace_id).toBe("source_parent")
  expect(traces[0].route[0]).toMatchObject({layer: "top"})
  expect(traces[0].route.some(p => p.route_type === "via")).toBe(true)
})

test("branches sharing a source id still have distinct PCB trace identifiers", () => {
  const traces = new KiCadRoutingToolsAutorouter({...board, obstacles: [], connections: [
    {name: "left", sourceTraceId: "source_parent", pointsToConnect: [
      {x: -3,y: 0,layer: "top"}, {x: -2,y: 0,layer: "top"}]},
    {name: "right", sourceTraceId: "source_parent", pointsToConnect: [
      {x: 2,y: 0,layer: "top"}, {x: 3,y: 0,layer: "top"}]},
  ]} as any).solveSync()
  expect(traces).toHaveLength(2)
  expect(traces[0].pcb_trace_id).not.toBe(traces[1].pcb_trace_id)
  expect(traces.every(t => t.source_trace_id === "source_parent")).toBe(true)
})
