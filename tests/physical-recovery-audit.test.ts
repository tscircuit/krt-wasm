import { expect, test } from "bun:test"
import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit"
import { createCopperAudit } from "../src/recovery/copper-audit"

const point = (x: number, pointId: string) => ({ x, y: 0, layer: "top", pointId })
const points = [point(-2, "a"), point(0, "b"), point(2, "c")]
const input: SimpleRouteJson = {
  layerCount: 1,
  bounds: { minX: -3, maxX: 3, minY: -1, maxY: 1 },
  minTraceWidth: 0.1,
  connections: [{ name: "signal", pointsToConnect: points }],
  obstacles: points.map(({ x, y, pointId }) => ({
    type: "rect", center: { x, y }, width: 0.2, height: 0.2, layers: ["top"], connectedTo: [pointId],
  })),
}
const wire = (pcbTraceId: string, from: number, to: number, y = 0): SimplifiedPcbTrace => ({
  type: "pcb_trace",
  pcb_trace_id: pcbTraceId,
  connection_name: "signal",
  route: [from, to].map(x => ({ route_type: "wire", x, y, layer: "top", width: 0.1 })),
})

test("recovery verifies physical continuity across separate traces of a net", () => {
  const routed = [wire("left", -2, 0.5), wire("right", 0.8, 2)]
  const audit = createCopperAudit(input, 0.1)
  expect(audit(routed).errors).toEqual([
    expect.objectContaining({ source_trace_id: "signal", pcb_port_ids: ["c"] }),
  ])
  expect(audit([...routed, wire("join", 0.5, 0.8)]).errors).toEqual([])
})

test("recovery includes retained copper when checking new traces", () => {
  const retained = { ...wire("retained", -2, 2, 0.17), connection_name: "foreign" }
  const audit = createCopperAudit({ ...input, traces: [retained] }, 0.1)
  expect(audit([wire("new", -2, 2)]).errors.some(error =>
    error.pcb_trace_error_id.startsWith("copper_clearance_"))).toBe(true)
})
