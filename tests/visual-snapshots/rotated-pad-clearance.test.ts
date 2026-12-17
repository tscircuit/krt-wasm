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
  bounds: { minX: -2.5, maxX: 2.5, minY: -2, maxY: 2 },
  obstacles: [{ ...pad({ x: 0, y: 0, width: 6, height: 0.4 }), ccwRotationDegrees: 90 }],
  connections: [{ name: "left", pointsToConnect: [topPoint(-2, -1), topPoint(-2, 1)] }],
}

test("routes beside a rotated obstacle", async () => {
  await expect(renderRoutingRepro({ inputSrj })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
