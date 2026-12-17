import { expect, test } from "bun:test"
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

test("benchmark invokes its selected KRT module and records its version", async () => {
  const dir = await mkdtemp(join(tmpdir(), "krt-loader-"))
  try {
    const testing = join(dir, "lib/testing")
    await mkdir(testing, { recursive: true })
    await writeFile(join(testing, "evaluate-relaxed-drc.ts"), "export const evaluateRelaxedDrc = () => ({errors: [], circuitJson: []})")
    await writeFile(join(testing, "KrtAutoroutingPipelineSolver.ts"), `
      import { KiCadRoutingToolsAutorouter } from "@tscircuit/krt-wasm"
      export class KrtAutoroutingPipelineSolver {
        solve() { new KiCadRoutingToolsAutorouter().solveSync() }
      }
    `)
    const selected = join(dir, "selected.ts")
    await writeFile(selected, `
      export const getKiCadRoutingToolsVersion = () => "selected-test-kernel"
      export class KiCadRoutingToolsAutorouter {
        solveSync() { throw Error("selected-module-invoked") }
      }
    `)
    const input = join(dir, "input.json")
    await writeFile(input, JSON.stringify({connections: []}))
    const output = join(dir, "result.json")
    for (const krtMode of ["native", "adapter"]) {
    const child = Bun.spawn([process.execPath, resolve(import.meta.dir, "../benchmarks/worker.ts"),
      "selected", selected, input, output, "0.1", dir, "unused", JSON.stringify({ krtMode })], {
      stdout: "pipe", stderr: "pipe",
    })
    expect(await child.exited).toBe(0)
    const result = JSON.parse(await readFile(output, "utf8"))
    expect(result.loadedKrtVersion).toBe("selected-test-kernel")
    expect(result.loadedKrtModule).toBe(selected)
    expect(result.solved).toBe(false)
    expect(result.error).toContain("selected-module-invoked")
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
