// Navigation events and non-sensitive settings only. Native file access and
// CoreBluetooth stay inside the installed app, even while the view is suspended.
export const ios = !!window.webkit?.messageHandlers?.gband
let worker,
  seq = 0
const pending = new Map()
export const events = new EventTarget()
function receive({ id, result, event }) {
  if (event) {
    events.dispatchEvent(new CustomEvent(event.type, { detail: event }))
    return
  }
  const p = pending.get(id)
  if (!p) return
  pending.delete(id)
  clearTimeout(p.timer)
  if (result?.error) p.reject(new Error(result.error))
  else p.resolve(result)
}
if (ios) window.__bandnav = receive
export function call(op, data = {}) {
  const request = { op, now: Date.now(), ...data }
  return new Promise((resolve, reject) => {
    const id = ++seq
    if (!ios && !worker) {
      const embedded = document.getElementById("embedded-worker")
      if (embedded) {
        const url = URL.createObjectURL(new Blob([embedded.textContent], { type: "text/javascript" }))
        try {
          worker = new Worker(url)
        } finally {
          URL.revokeObjectURL(url)
        }
      } else worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" })
      worker.onmessage = (e) => receive(e.data)
      worker.onerror = () => {
        for (const id of pending.keys())
          receive({ id, result: { error: "Không tải được lõi chỉ đường" } })
        worker.terminate()
        worker = null
      }
    }
    const timer = setTimeout(
      () => receive({ id, result: { error: "Quá thời gian chờ phản hồi" } }),
      30000,
    )
    pending.set(id, { resolve, reject, timer })
    if (ios) window.webkit.messageHandlers.gband.postMessage({ id, request })
    else worker.postMessage({ id, request }, data.bytes ? [data.bytes] : [])
  })
}
export function listen(type, fn) {
  events.addEventListener(type, (e) => fn(e.detail))
}
