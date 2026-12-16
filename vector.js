// Small Canvas fallback for browsers without WebGL. Decode only the OpenMapTiles
// layers used by BandNav. Tile coordinates remain unprojected until draw time.
const text = new TextDecoder()
class Reader {
  constructor(buf) {
    this.b = buf
    this.i = 0
  }
  uint() {
    let value = 0
    for (let n = 0; n < 10; n++) {
      const b = this.b[this.i++]
      if (b === undefined) throw Error("Truncated vector tile")
      value += (b & 127) * 2 ** (7 * n)
      if (b < 128) return value
    }
    throw Error("Invalid vector tile")
  }
  *fields() {
    while (this.i < this.b.length) {
      const tag = this.uint(),
        field = tag >> 3,
        wire = tag & 7
      if (wire === 0) {
        yield [field, this.uint()]
        continue
      }
      const size = wire === 2 ? this.uint() : wire === 1 ? 8 : wire === 5 ? 4 : -1
      if (size < 0 || this.i + size > this.b.length) throw Error("Invalid tile length")
      const from = this.i
      this.i += size
      if (wire === 2) yield [field, this.b.subarray(from, this.i)]
    }
  }
}
const groups = new Set(["landcover", "park", "water", "transportation", "transportation_name", "place"])
function geometry(bytes, extent) {
  const src = new Reader(bytes),
    paths = []
  let x = 0,
    y = 0,
    points
  while (src.i < bytes.length) {
    const tag = src.uint(),
      cmd = tag & 7,
      n = tag >>> 3
    if (cmd === 7) continue
    if (![1, 2].includes(cmd) || !n || n > 100000) throw Error("Invalid path")
    for (let i = 0; i < n; i++) {
      const a = src.uint(),
        b = src.uint()
      x += (a >>> 1) ^ -(a & 1)
      y += (b >>> 1) ^ -(b & 1)
      if (cmd === 1) {
        points = []
        paths.push(points)
      }
      if (!points) throw Error("Missing move command")
      points.push([x / extent, y / extent])
    }
  }
  return paths
}
export function decodeTile(buf) {
  if (!buf || buf.byteLength > 8000000) throw Error("Tile size")
  const out = { land: [], water: [], minor: [], major: [], labels: [] }
  for (const [field, layer] of new Reader(buf).fields()) {
    if (field !== 3) continue
    if (!(layer instanceof Uint8Array)) throw Error("Invalid layer")
    let name,
      extent = 4096
    const keys = [],
      values = [],
      features = []
    for (const [f, v] of new Reader(layer).fields()) {
      if (f === 1) name = text.decode(v)
      if (f === 2) features.push(v)
      if (f === 3) keys.push(text.decode(v))
      if (f === 4) {
        const value = new Reader(v).fields().next().value
        values.push(value?.[0] === 1 ? text.decode(value[1]) : "")
      }
      if (f === 5) extent = v
    }
    if (!groups.has(name) || !(extent > 0)) continue
    for (const feature of features) {
      let type, path
      const attrs = Object.create(null)
      for (const [f, v] of new Reader(feature).fields()) {
        if (f === 2) {
          const tags = new Reader(v)
          while (tags.i < v.length) attrs[keys[tags.uint()]] = values[tags.uint()]
        } else if (f === 3) type = v
        else if (f === 4) path = v
      }
      if (!path) continue
      if (name === "transportation" && type === 2) {
        const major = ["motorway", "trunk", "primary", "secondary", "tertiary"].includes(attrs.class)
        if (
          !major &&
          !["minor", "residential", "service", "unclassified", "track", "path"].includes(attrs.class)
        )
          continue
        for (const line of geometry(path, extent)) out[major ? "major" : "minor"].push(line)
      } else if (type === 3 && ["park", "water", "landcover"].includes(name)) {
        if (name === "landcover" && !["grass", "wood", "wetland"].includes(attrs.class)) continue
        out[name === "water" ? "water" : "land"].push(geometry(path, extent))
      } else if (name === "transportation_name" || name === "place") {
        const title = attrs["name:vi"] || attrs.name || attrs["name:latin"]
        if (!title || title.length > 40) continue
        const lines = geometry(path, extent)
        let best = 0,
          point = null
        for (const line of lines) {
          if (name === "place") point = { x: line[0][0], y: line[0][1], angle: 0, title, place: true }
          for (let j = 1; j < line.length; j++) {
            const [x, y] = line[j - 1],
              dx = line[j][0] - x,
              dy = line[j][1] - y
            const length = Math.hypot(dx, dy)
            if (length > best) {
              point = { x: x + dx / 2, y: y + dy / 2, angle: Math.atan2(dy, dx), title, length }
              best = length
            }
          }
        }
        if (point && point.x >= 0 && point.y >= 0 && point.x <= 1 && point.y <= 1) out.labels.push(point)
      }
    }
  }
  return out
}

export function viewExtents(bearing, w, h, ox = 0, oy = 0) {
  const a = (bearing * Math.PI) / 180,
    s = Math.abs(Math.sin(a)),
    c = Math.abs(Math.cos(a))
  const width = w / 2 + Math.abs(ox),
    height = h / 2 + Math.abs(oy)
  return [width * c + height * s, height * c + width * s]
}

function cachedPaths(data) {
  if (typeof Path2D === "undefined") return data
  for (const group of ["land", "water", "minor", "major"]) {
    const polygons = group === "land" || group === "water"
    const items = polygons ? data[group] : [data[group]]
    data[group] = items.map((lines) => {
      const path = new Path2D()
      for (const pts of lines) {
        path.moveTo(...pts[0])
        for (let i = 1; i < pts.length; i++) path.lineTo(...pts[i])
      }
      return path
    })
  }
  data.compiled = true
  return data
}

export class Streets {
  constructor(url, refresh, onError) {
    this.cache = new Map()
    this.refresh = refresh
    this.error = onError
    this.failed = false
    this.controller = new AbortController()
    this.url = url
  }
  start() {
    if (this.started) return
    this.started = true
    this.timer = setTimeout(() => this.fail(), 9000)
    this.fetchTileJSON().catch(() => this.fail())
  }
  async fetchTileJSON() {
    const res = await fetch(this.url, { signal: this.controller.signal })
    const desc = await res.json()
    const source = desc.tiles?.[0]
    if (!res.ok || typeof source !== "string") throw Error("Invalid TileJSON")
    const url = new URL(source, this.url)
    if (url.origin !== "https://tiles.openfreemap.org" || url.username || url.password)
      throw Error("Invalid tile host")
    this.template = url.href.replace(/%7B([xyz])%7D/gi, "{$1}")
    if (!["{x}", "{y}", "{z}"].every((p) => this.template.includes(p))) throw Error("Invalid tile URL")
    this.zMax = Math.max(1, Math.min(18, Math.floor(Number(desc.maxzoom) || 14)))
    this.refresh()
  }
  fail() {
    if (this.controller.signal.aborted) return
    this.failed = true
    this.stop()
    this.error()
  }
  stop() {
    clearTimeout(this.timer)
    this.controller.abort()
    this.cache.clear()
  }
  get(z, x, y) {
    const id = [z, x, y].join("/")
    if (this.cache.has(id)) {
      const tile = this.cache.get(id)
      this.cache.delete(id)
      this.cache.set(id, tile)
      return tile
    }
    if (this.pending >= 8) return null
    this.pending = (this.pending || 0) + 1
    this.cache.set(id, null)
    if (this.cache.size > 64) this.cache.delete(this.cache.keys().next().value)
    const url = this.template.replace("{z}", z).replace("{x}", x).replace("{y}", y)
    fetch(url, { signal: this.controller.signal })
      .then(async (response) => {
        if (!response.ok) throw Error("Missing tile")
        const data = cachedPaths(decodeTile(new Uint8Array(await response.arrayBuffer())))
        clearTimeout(this.timer)
        if (this.cache.has(id)) this.cache.set(id, data)
      })
      .catch(() => this.fail())
      .finally(() => {
        this.pending--
        if (!this.failed) this.refresh()
      })
    return null
  }
  draw(ctx, cam, w, h, world, c, ox = 0, oy = 0) {
    this.start()
    if (!this.template) return
    const z = Math.max(1, Math.min(this.zMax, Math.floor(cam.zoom) - 1))
    const [x, y] = world(cam.lat, cam.lon, cam.zoom),
      size = 256 * 2 ** (cam.zoom - z)
    const [ex, ey] = viewExtents(cam.bearing, w, h, ox, oy)
    let rendered = false
    const labels = [],
      weight = Math.min(26, Math.max(1, 3.5 * 2 ** ((cam.zoom - 14) / 2)))
    for (let i = Math.floor((x - ex) / size); i <= (x + ex) / size; i++) {
      for (let j = Math.floor((y - ey) / size); j <= (y + ey) / size; j++) {
        if (i < 0 || j < 0 || i >= 2 ** z || j >= 2 ** z) continue
        const data = this.get(z, i, j)
        if (!data) continue
        rendered = true
        const u = i * size - x,
          v = j * size - y
        ctx.save()
        ctx.translate(u, v)
        ctx.beginPath()
        ctx.rect(0, 0, size + 0.5, size + 0.5)
        ctx.clip()
        if (data.compiled) ctx.scale(size, size)
        const path = (pts) => {
          ctx.moveTo(pts[0][0] * size, pts[0][1] * size)
          for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0] * size, pts[k][1] * size)
        }
        for (const group of ["land", "water"]) {
          ctx.fillStyle = group === "land" ? c.park : c.water
          for (const rings of data[group]) {
            if (data.compiled) ctx.fill(rings, "evenodd")
            else {
              ctx.beginPath()
              rings.forEach(path)
              ctx.fill("evenodd")
            }
          }
        }
        ctx.lineJoin = "round"
        ctx.lineCap = "round"
        for (const group of ["minor", "major"]) {
          const width = group === "minor" ? weight : weight * 1.72
          if (!data.compiled) {
            ctx.beginPath()
            data[group].forEach(path)
          }
          const stroke = (color, px) => {
            ctx.strokeStyle = color
            ctx.lineWidth = data.compiled ? px / size : px
            if (data.compiled) ctx.stroke(data[group][0])
            else ctx.stroke()
          }
          stroke(c.outline, width + 2)
          stroke(group === "minor" ? c.road : c.main, width)
        }
        ctx.restore()
        for (const label of data.labels) {
          if (label.place ? cam.zoom > 15 : label.length * size < label.title.length * 5) continue
          if (Math.abs(u + label.x * size) > ex + 55 || Math.abs(v + label.y * size) > ey + 15) continue
          labels.push({ ...label, x: u + label.x * size, y: v + label.y * size })
        }
      }
    }
    const used = new Set(),
      seen = new Set()
    ctx.font = "500 12px -apple-system, Arial, sans-serif"
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.strokeStyle = c.road
    ctx.lineWidth = 3
    ctx.fillStyle = c.text
    for (const label of labels) {
      const id = Math.round(label.x / 115) + "-" + Math.round(label.y / 45)
      if (used.has(id) || seen.has(label.title)) continue
      used.add(id)
      seen.add(label.title)
      const angle = label.place ? (cam.bearing * Math.PI) / 180 : label.angle
      ctx.save()
      ctx.translate(label.x, label.y)
      ctx.rotate(angle + (Math.cos(angle - (cam.bearing * Math.PI) / 180) < 0 ? Math.PI : 0))
      ctx.strokeText(label.title, 0, 0)
      ctx.fillText(label.title, 0, 0)
      ctx.restore()
    }
    return rendered
  }
}
