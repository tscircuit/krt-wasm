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

test("recovery respects blind via layer spans instead of flagging unrelated layers", () => {
  const fourLayerInput: SimpleRouteJson = {
    layerCount: 4,
    bounds: { minX: -3, maxX: 3, minY: -2, maxY: 2 },
    minTraceWidth: 0.1,
    connections: [
      {
        name: "sig_a",
        pointsToConnect: [
          { x: -2, y: 0, layer: "top", pointId: "a1" },
          { x: 2, y: 0, layer: "inner1", pointId: "a2" },
        ],
      },
      {
        name: "sig_b",
        pointsToConnect: [
          { x: 0, y: -1, layer: "bottom", pointId: "b1" },
          { x: 0, y: 1, layer: "bottom", pointId: "b2" },
        ],
      },
    ],
    obstacles: [
      { type: "rect", center: { x: -2, y: 0 }, width: 0.2, height: 0.2, layers: ["top"], connectedTo: ["a1"] },
      { type: "rect", center: { x: 2, y: 0 }, width: 0.2, height: 0.2, layers: ["inner1"], connectedTo: ["a2"] },
      { type: "rect", center: { x: 0, y: -1 }, width: 0.2, height: 0.2, layers: ["bottom"], connectedTo: ["b1"] },
      { type: "rect", center: { x: 0, y: 1 }, width: 0.2, height: 0.2, layers: ["bottom"], connectedTo: ["b2"] },
    ],
  }
  const blindViaTrace: SimplifiedPcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "trace_a",
    connection_name: "sig_a",
    route: [
      { route_type: "wire", x: -2, y: 0, layer: "top", width: 0.1 },
      { route_type: "wire", x: 0, y: 0, layer: "top", width: 0.1 },
      { route_type: "via", x: 0, y: 0, from_layer: "top", to_layer: "inner1" },
      { route_type: "wire", x: 0, y: 0, layer: "inner1", width: 0.1 },
      { route_type: "wire", x: 2, y: 0, layer: "inner1", width: 0.1 },
    ],
  }
  const bottomTrace: SimplifiedPcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "trace_b",
    connection_name: "sig_b",
    route: [
      { route_type: "wire", x: 0, y: -1, layer: "bottom", width: 0.1 },
      { route_type: "wire", x: 0, y: 1, layer: "bottom", width: 0.1 },
    ],
  }
  const audit = createCopperAudit(fourLayerInput, 0.1)
  expect(audit([blindViaTrace, bottomTrace]).errors).toEqual([])
})

test("recovery audits compact wire-to-via-to-wire segments for continuity and clearance", () => {
  const twoLayerInput: SimpleRouteJson = {
    layerCount: 2,
    bounds: { minX: -3, maxX: 3, minY: -2, maxY: 2 },
    minTraceWidth: 0.1,
    connections: [
      {
        name: "sig_compact",
        pointsToConnect: [
          { x: -2, y: 0, layer: "top", pointId: "p1" },
          { x: 2, y: 0, layer: "bottom", pointId: "p2" },
        ],
      },
    ],
    obstacles: [
      { type: "rect", center: { x: -2, y: 0 }, width: 0.2, height: 0.2, layers: ["top"], connectedTo: ["p1"] },
      { type: "rect", center: { x: 2, y: 0 }, width: 0.2, height: 0.2, layers: ["bottom"], connectedTo: ["p2"] },
    ],
  }
  const compactTrace: SimplifiedPcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "trace_compact",
    connection_name: "sig_compact",
    route: [
      { route_type: "wire", x: -2, y: 0, layer: "top", width: 0.1 },
      { route_type: "via", x: 0, y: 0, from_layer: "top", to_layer: "bottom" },
      { route_type: "wire", x: 2, y: 0, layer: "bottom", width: 0.1 },
    ],
  }
  const audit = createCopperAudit(twoLayerInput, 0.1)
  expect(audit([compactTrace]).errors).toEqual([])

  const blockerObstacle: SimpleRouteJson = {
    ...twoLayerInput,
    obstacles: [
      ...twoLayerInput.obstacles,
      { type: "rect", center: { x: -1, y: 0 }, width: 0.2, height: 0.2, layers: ["top"], connectedTo: ["other"] },
    ],
  }
  const clearanceAudit = createCopperAudit(blockerObstacle, 0.1)
  expect(
    clearanceAudit([compactTrace]).errors.some((error) =>
      error.pcb_trace_error_id.startsWith("copper_clearance_"),
    ),
  ).toBe(true)
})
