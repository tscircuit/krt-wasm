import { expect, test } from "bun:test"
import "./fixtures/svg-snapshot-matcher"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"

const topPoint = (x: number, y: number) => ({ x, y, layer: "top" as const })

const pad = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => ({
  type: "rect" as const, center: { x, y }, width, height, layers: ["top"], connectedTo: [],
})

const coordinates = [-0.72, -0.36, 0, 0.36, 0.72]
const inputSrj: RoutingReproInput = {
  layerCount: 2,
  minTraceWidth: 0.1,
  bounds: { minX: -1.5, maxX: 2.5, minY: -1.5, maxY: 1.5 },
  obstacles: coordinates.flatMap((x) => coordinates.map((y) => ({
    ...pad({ x, y, width: 0.2, height: 0.2 }),
    connectedTo: x === 0 && y === 0 ? ["signal_pad"] : [],
  }))),
  connections: [{
    name: "signal",
    pointsToConnect: [{ ...topPoint(0, 0), pointId: "signal_pad" }, { x: 2, y: 0.65, layer: "bottom" }],
  }],
}
const routingOptions = { gridStep: 0.025, clearance: 0.1 }

test("escapes an interior BGA pad with a legal layer change", async () => {
  await expect(renderRoutingRepro({ inputSrj, routingOptions })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
