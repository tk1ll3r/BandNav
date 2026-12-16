import { $, distance, time } from "./ui.js"
import { call } from "./bridge.js"
import { project, drawRoute } from "./engine/watch-route.js"
import { drawManeuver } from "./engine/watch-arrow.js"

let visible = false,
  arrows = false,
  latest = null,
  path = null,
  requestId = 0,
  pending = false
const face = $("watchFace"),
  ctx = face.getContext("2d")
function draw() {
  if (!visible) return
  ctx.setTransform(2, 0, 0, 2, 0, 0)
  ctx.fillStyle = "#000"
  ctx.fillRect(0, 0, 212, 520)
  function label(s, x, y, size, color = "#fff", weight = 500, max = 192) {
    ctx.font = weight + " " + size + "px -apple-system,Arial,sans-serif"
    ctx.fillStyle = color
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(s, x, y, max)
  }
  if (latest?.state !== "on") {
    label("Đang định vị", 106, 260, 23)
    return
  }
  const { s, distToNext: d, next, remainingMeters, remainingSeconds } = latest
  const pts = !arrows && path && project(path.points, s, d)
  if (pts) {
    ctx.save()
    ctx.translate(76, 20)
    drawManeuver(ctx, next.key, 60)
    ctx.restore()
  }
  label(distance(d), 106, pts ? 110 : 92, 44, "#fff", 700)
  const text = next.roundaboutExitNumber
    ? "Ra lối " + next.roundaboutExitNumber
    : next.text.split(" vào ")[0]
  label(text, 106, pts ? 155 : 138, 24, "#55eab4", 600)
  ctx.save()
  if (pts) {
    ctx.translate(12, 183)
    ctx.beginPath()
    ctx.rect(0, 0, 188, 158)
    ctx.clip()
    drawRoute(ctx, pts)
  } else {
    ctx.translate(31, 164)
    drawManeuver(ctx, next.key, 150)
  }
  ctx.restore()
  const street = next.street
  label(street.length > 24 ? street.slice(0, 23) + "…" : street, 106, pts ? 376 : 358, 24)
  label(distance(remainingMeters), 59, 449, 20, "#cad2e5", 500, 78)
  label(time(Date.now() + remainingSeconds * 1000), 154, 449, 20, "#55eab4", 500, 74)
}
export function previewStep(step) {
  latest = step
  draw()
  if (!visible || arrows || step.state !== "on" || pending) return
  if (path && step.s - path.points[0][2] < 340 && step.s >= path.points[0][2]) return
  pending = true
  const id = ++requestId
  call("preview")
    .then((p) => {
      if (id === requestId) {
        path = p
        draw()
      }
    })
    .catch(() => {})
    .finally(() => {
      if (id === requestId) pending = false
    })
}
function toggle(value) {
  visible = value
  $("watchPreview").hidden = !visible
  $("previewWatch").setAttribute("aria-expanded", String(visible))
  if (visible && latest) previewStep(latest)
  else draw()
}
export function practiceMode(enabled, arrowOnly) {
  requestId++
  pending = false
  latest = null
  path = null
  arrows = arrowOnly
  $("demoTools").hidden = !enabled
  $("previewMode").lastChild.nodeValue = arrows ? "Hiện sơ đồ" : "Chỉ mũi tên"
  toggle(enabled && innerWidth > 1040 && innerHeight >= 590)
}
$("previewMode").onclick = () => {
  arrows = !arrows
  $("previewMode").lastChild.nodeValue = arrows ? "Hiện sơ đồ" : "Chỉ mũi tên"
  if (latest) previewStep(latest)
}
$("previewWatch").onclick = () => toggle(!visible)
$("closeWatch").onclick = () => toggle(false)
document.addEventListener("keydown", (e) => {
  if (visible && e.key === "Escape") toggle(false)
})
