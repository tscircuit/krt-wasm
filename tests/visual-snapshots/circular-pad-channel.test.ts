import { expect, test } from "bun:test"
import "./fixtures/svg-snapshot-matcher"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"

const topPoint = (x: number, y: number) => ({ x, y, layer: "top" as const })

const pad = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => ({
  type: "rect" as const, center: { x, y }, width, height, layers: ["top"], connectedTo: [],
})

const inputSrj: RoutingReproInput = {
  layerCount: 1,
  minTraceWidth: 0.1,
  bounds: { minX: 0, maxX: 0.5, minY: 0, maxY: 0.5 },
  obstacles: [
    { ...pad({ x: 0.5, y: 0, width: 0.25, height: 0.25 }), type: "oval" },
    { ...pad({ x: 0, y: 0.5, width: 0.25, height: 0.25 }), type: "oval" },
  ],
  connections: [{ name: "diagonal", pointsToConnect: [topPoint(0, 0), topPoint(0.5, 0.5)] }],
}
const routingOptions = { gridStep: 0.05, clearance: 0.1 }

test("keeps the diagonal channel between round pads open", async () => {
  await expect(renderRoutingRepro({ inputSrj, routingOptions })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
