import { expect, test } from "bun:test"
import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit"
import { findUnrepresentedNets } from "../benchmarks/find-unrepresented-nets"

const ports = [
  { x: 0, y: 0, layer: "top", pcb_port_id: "port_a" },
  { x: 1, y: 0, layer: "top", pcb_port_id: "port_b" },
]

const board: SimpleRouteJson = {
  bounds: { minX: 0, minY: 0, maxX: 2, maxY: 2 },
  layerCount: 2,
  minTraceWidth: 0.1,
  obstacles: [],
  connections: [
    { name: "source_trace_1", pointsToConnect: ports },
    { name: "source_net_1", pointsToConnect: ports },
    { name: "single_pad", pointsToConnect: [ports[0]] },
  ],
}

const copper: SimplifiedPcbTrace = {
  type: "pcb_trace",
  pcb_trace_id: "pcb_trace_routed",
  connection_name: "source_net_1",
  route: ports.map(point => ({
    route_type: "wire",
    x: point.x, y: point.y, layer: point.layer, width: 0.1,
  })),
}

test("benchmark coverage flags absent nets and recognizes routed aliases", () => {
  expect(findUnrepresentedNets(board, [])).toEqual(["source_trace_1"])
  expect(findUnrepresentedNets(board, [copper])).toEqual([])
  expect(findUnrepresentedNets({ ...board, traces: [copper] }, [])).toEqual([])
})

test("benchmark coverage recognizes traces identified only by source_trace_id", () => {
  const boardWithSourceTraceId: SimpleRouteJson = {
    ...board,
    connections: [
      { name: "conn_1", source_trace_id: "src_trace_1", pointsToConnect: ports },
    ],
  }
  const traceBySourceId = {
    type: "pcb_trace" as const,
    pcb_trace_id: "pcb_trace_by_source_id",
    source_trace_id: "src_trace_1",
    route: copper.route,
  } as unknown as SimplifiedPcbTrace
  expect(findUnrepresentedNets(boardWithSourceTraceId, [traceBySourceId])).toEqual([])
})
