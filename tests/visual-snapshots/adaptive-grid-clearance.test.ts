import { expect, test } from "bun:test"
import { adaptiveGridChannel } from "./fixtures/adaptive-grid-channel"
import { renderRoutingRepro } from "./fixtures/render-routing-repro"
import "./fixtures/svg-snapshot-matcher"

test("the default route can use a legal channel between coarse grid rows", async () => {
  await expect(renderRoutingRepro({ inputSrj: adaptiveGridChannel }))
    .toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
