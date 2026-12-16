// Coordinates are metres east / north and distance along the route.
// The watch only projects a small, cached part of the trip.
export function project(points, progress, distance) {
  if (!Array.isArray(points) || points.length < 2 || points.length > 36) return null
  let i = 0
  while (i + 2 < points.length && points[i + 1][2] <= progress) i++
  const a = points[i],
    b = points[i + 1]
  const t = Math.max(0, Math.min(1, (progress - a[2]) / (b[2] - a[2] || 1)))
  const dx = b[0] - a[0],
    dy = b[1] - a[1]
  const length = Math.sqrt(dx * dx + dy * dy)
  if (!length || progress > points[points.length - 1][2] + 5) return null
  const x = a[0] + t * dx,
    y = a[1] + t * dy
  const scale = Math.min(2.1, Math.max(0.46, 85 / Math.max(1, distance)))
  return points.map((p) => {
    const east = p[0] - x,
      north = p[1] - y
    return [
      94 + (scale * (east * dy - north * dx)) / length,
      119 - (scale * (east * dx + north * dy)) / length,
      p[2] < progress,
    ]
  })
}

export function drawRoute(ctx, points) {
  function stroke(points, color, width) {
    ctx.beginPath()
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.moveTo(points[0][0], points[0][1])
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1])
    ctx.stroke()
  }
  ctx.clearRect(0, 0, 188, 158)
  ctx.fillStyle = "#101d2d"
  ctx.fillRect(0, 0, 188, 158)
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  stroke(points, "#526379", 10)
  const ahead = [[94, 119]].concat(points.filter((p) => !p[2]))
  stroke(ahead, "#134ea7", 20)
  stroke(ahead, "#4195ff", 15)
  // Draw a direction marker at a fixed screen distance along the actual route.
  let left = 94
  for (let i = 1; i < ahead.length; i++) {
    const a = ahead[i - 1],
      b = ahead[i]
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      len = Math.sqrt(dx * dx + dy * dy)
    if (len < left) {
      left -= len
      continue
    }
    const u = dx / len,
      v = dy / len,
      x = a[0] + left * u,
      y = a[1] + left * v
    stroke(
      [
        [x - 6 * u - 5 * v, y - 6 * v + 5 * u],
        [x, y],
        [x - 6 * u + 5 * v, y - 6 * v - 5 * u],
      ],
      "#ffffff",
      3,
    )
    break
  }
  ctx.fillStyle = "#163D7A"
  ctx.beginPath()
  ctx.arc(94, 119, 23, 0, 2 * Math.PI)
  ctx.fill()
  ctx.fillStyle = "#FFFFFF"
  ctx.beginPath()
  ctx.moveTo(94, 99)
  ctx.lineTo(109, 134)
  ctx.lineTo(94, 128)
  ctx.lineTo(79, 134)
  ctx.closePath()
  ctx.fill()
}

export function validPath(p) {
  if (!p || !Array.isArray(p.points) || p.points.length < 2 || p.points.length > 36) return false
  for (let i = 0; i < p.points.length; i++) {
    const v = p.points[i]
    if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === "number" && isFinite(n)))
      return false
    if (Math.abs(v[0]) > 1000 || Math.abs(v[1]) > 1000 || (i && v[2] < p.points[i - 1][2])) return false
  }
  return true
}
