import init, { Engine, read_export } from "./engine/bandnav.js"
const bytes = globalThis.__embeddedWasm
const ready = init(
  bytes ? { module_or_path: Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)) } : undefined,
).then(() => new Engine())
self.onmessage = async ({ data: { id, request } }) => {
  try {
    const engine = await ready
    const out =
      request.op === "import"
        ? read_export(new Uint8Array(request.bytes))
        : engine.dispatch(JSON.stringify(request))
    self.postMessage({ id, result: JSON.parse(out) })
  } catch (e) {
    self.postMessage({ id, result: { error: e.message } })
  } finally {
    if (request.op === "import" && request.bytes) new Uint8Array(request.bytes).fill(0)
  }
}
