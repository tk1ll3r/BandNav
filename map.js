import { practiceStreets } from "./practice.js"
import { $, icon } from "./ui.js"
import { Streets, viewExtents } from "./vector.js"
const dark = matchMedia("(prefers-color-scheme: dark)")
const reduced = matchMedia("(prefers-reduced-motion: reduce)")
const wide = () => innerWidth > 760
const lat0 = 21.0285,
  lon0 = 105.8542
const center = { lat: lat0, lon: lon0 }
const colors = () =>
  dark.matches
    ? {
        bg: "#1d2a38",
        park: "#193f36",
        water: "#0c4260",
        road: "#465365",
        main: "#58647a",
        text: "#dce6f2",
        outline: "#283649",
        route: "#56a4ff",
      }
    : {
        bg: "#f1f3f5",
        park: "#c7ebd0",
        water: "#a9d8fd",
        road: "#ffffff",
        main: "#fffef8",
        text: "#47586e",
        outline: "#dde3e9",
        route: "#1b79ff",
      }
export const sample = {
  name: "Nhà hát Lớn Hà Nội",
  label: "Tràng Tiền, Hoàn Kiếm, Hà Nội",
  lat: 21.02436,
  lon: 105.85737,
  sample: true,
}
export const sampleRaw = {
  trip: {
    summary: { time: 265 },
    legs: [
      {
        points: [
          [21.03272, 105.84962],
          [21.03177, 105.84939],
          [21.03028, 105.84911],
          [21.02947, 105.84908],
          [21.02869, 105.84937],
          [21.0274, 105.84982],
          [21.0268, 105.85021],
          [21.02608, 105.85088],
          [21.02596, 105.85142],
          [21.02554, 105.85315],
          [21.02502, 105.85533],
          [21.02436, 105.85737],
        ],
        maneuvers: [
          { type: 1, begin_shape_index: 0, street_names: ["Lê Thái Tổ"], time: 135 },
          { type: 16, begin_shape_index: 5, street_names: ["Hàng Khay"], time: 48 },
          { type: 8, begin_shape_index: 8, street_names: ["Tràng Tiền"], time: 82 },
          { type: 5, begin_shape_index: 11, time: 0 },
        ],
      },
    ],
  },
}
export const settings = {
  route: "https://valhalla1.openstreetmap.de/route",
  search: "https://photon.komoot.io/api/",
  tiles: "https://tiles.openfreemap.org/planet",
}
export const longPress = (fn) => {
  setDestination = fn
}
let setDestination,
  map,
  route,
  position,
  destination,
  follow = true,
  active = false,
  preview = false,
  me,
  pin,
  lastStep,
  manual = false,
  loaded = false
let fallback = true,
  cam = { ...center, zoom: 15, bearing: 0 },
  animation,
  failed = false
let following = false,
  markerFrame,
  vector,
  vendorPending = false,
  vendorTimeout,
  projected = [],
  pinVisible = false
const canvas = $("streets"),
  ctx = canvas.getContext("2d"),
  layer = $("offline")
const hint = (text) => {
  const el = $("mapHint")
  if (el.hidden !== (active || !text)) el.hidden = active || !text
  if (el.textContent !== text) el.textContent = text
}
function pad() {
  const bottom = $("sheet").getBoundingClientRect().height
  return wide()
    ? {
        left: Math.min(420, innerWidth * 0.43) + 65,
        top: 60,
        right: innerWidth > 1040 && !$("watchPreview").hidden ? 295 : 50,
        bottom: 60,
      }
    : { top: active ? 170 : 125, left: 32, right: 32, bottom: Math.min(innerHeight - 200, bottom + 36) }
}
function offset() {
  const p = pad()
  return [
    (p.left - p.right) / 2,
    (p.top - p.bottom) / 2 +
      (active ? Math.min(88, Math.max(0, innerHeight - p.top - p.bottom) * 0.17) : 0),
  ]
}
function style() {
  const c = colors(),
    road = "transportation",
    layers = [{ id: "background", type: "background", paint: { "background-color": c.bg } }]
  const add = (id, type, source, paint, extra = {}) =>
    layers.push({ id, type, source: "openmaptiles", "source-layer": source, paint, ...extra })
  add("parks", "fill", "park", { "fill-color": c.park })
  add(
    "land",
    "fill",
    "landcover",
    { "fill-color": c.park, "fill-opacity": 0.65 },
    { filter: ["in", "class", "grass", "wood", "wetland"] },
  )
  add("water", "fill", "water", { "fill-color": c.water })
  add(
    "buildings",
    "fill",
    "building",
    { "fill-color": c.outline, "fill-opacity": 0.45 },
    { minzoom: 15 },
  )
  const widths = (k, d) => [
    "interpolate",
    ["linear"],
    ["zoom"],
    9,
    0.7 * k + d,
    13,
    3 * k + d,
    16,
    10 * k + d,
    19,
    29 * k + d,
  ]
  for (const [id, k, classes] of [
    ["streets", 0.68, ["minor", "service", "path", "track", "residential", "unclassified"]],
    ["main", 1.15, ["primary", "secondary", "tertiary", "trunk", "motorway"]],
  ]) {
    for (const [suffix, color, d] of [
      ["-outline", c.outline, 2],
      ["", id === "main" ? c.main : c.road, 0],
    ]) {
      add(
        id + suffix,
        "line",
        road,
        { "line-color": color, "line-width": widths(k, d) },
        {
          filter: ["in", "class", ...classes],
          layout: { "line-join": "round", "line-cap": "round" },
          minzoom: id === "main" ? 5 : 12,
        },
      )
    }
  }
  const label = {
    "text-field": ["coalesce", ["get", "name:vi"], ["get", "name"], ["get", "name:latin"]],
    "text-font": ["Noto Sans Regular"],
    "text-size": ["interpolate", ["linear"], ["zoom"], 12, 11, 17, 14],
  }
  const paint = { "text-color": c.text, "text-halo-color": c.road, "text-halo-width": 1.8 }
  add("roads", "symbol", "transportation_name", paint, {
    minzoom: 12,
    layout: { ...label, "symbol-placement": "line", "symbol-spacing": 310 },
  })
  add("places", "symbol", "place", paint, { maxzoom: 16, layout: { ...label, "text-size": 14 } })
  add("landmarks", "symbol", "poi", paint, {
    filter: ["in", "class", "hospital", "park", "museum", "railway", "attraction", "university"],
    minzoom: 15,
    layout: { ...label, "text-size": 12, "text-padding": 16 },
  })
  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: { openmaptiles: { type: "vector", url: settings.tiles } },
    layers,
  }
}
function glReady() {
  if (failed) return
  clearTimeout(vendorTimeout)
  vendorPending = false
  loaded = true
  if (!map.getSource("route"))
    map.addSource("route", {
      type: "geojson",
      lineMetrics: true,
      data: { type: "FeatureCollection", features: [] },
    })
  const line = (id, color, width) =>
    map.addLayer({
      id,
      type: "line",
      source: "route",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": color, "line-width": width },
    })
  if (!map.getLayer("border")) line("border", "#1459cb", 10)
  if (!map.getLayer("line")) line("line", colors().route, 7)
  if (!destination?.sample && !failed) show(false)
}
function show(b) {
  fallback = b
  layer.hidden = !b
  $("map").hidden = b
  if (b) {
    hint(
      destination?.sample
        ? "Tuyến mẫu · Hồ Gươm"
        : navigator.onLine
          ? "Đang tải bản đồ…"
          : "Ngoại tuyến · Có thể thử tuyến Hồ Gươm",
    )
  } else {
    map.resize()
    hint("")
    drawRoute()
    updateMarkers()
  }
  if (route && preview) fit()
  else if (follow && position) focus(position, 0)
  else if (destination) focus(destination, 0)
  else if (b) draw()
}
function useCanvas() {
  clearTimeout(vendorTimeout)
  vendorPending = false
  failed = true
  if (!destination?.sample) show(true)
}
function loadMap() {
  if (failed || !window.maplibregl) return useCanvas()
  try {
    $("map").hidden = false
    map = new maplibregl.Map({
      container: "map",
      style: style(),
      center: [lon0, lat0],
      zoom: 15,
      attributionControl: { compact: true },
    })
    map.on("load", glReady)
    map.on("error", (e) => {
      if (!failed && e.sourceId === "openmaptiles" && !e.tile) useCanvas()
    })
    map.on("movestart", (e) => {
      if (e.originalEvent) {
        follow = false
        manual = true
      }
    })
    map.on("contextmenu", (e) => choose(e.lngLat.lat, e.lngLat.lng))
    map.getCanvas().addEventListener("webglcontextlost", useCanvas)
    dark.addEventListener("change", () => {
      if (!failed) {
        loaded = false
        map.once("style.load", glReady)
        map.setStyle(style(), { diff: false })
      }
    })
  } catch {
    useCanvas()
  }
}
function loadVendor() {
  vendorPending = true
  vendorTimeout = setTimeout(useCanvas, 8000)
  const link = document.createElement("link")
  link.rel = "stylesheet"
  link.href = "vendor/maplibre-gl.css"
  const script = document.createElement("script")
  script.src = "vendor/maplibre-gl.js"
  script.onload = loadMap
  script.onerror = useCanvas
  document.head.append(link, script)
}
export function initMap() {
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--sheet-height", $("sheet").offsetHeight + "px")
    if (fallback) draw()
  }).observe($("sheet"))
  if (document.documentElement.dataset.maplibre === "local") loadVendor()
  if (!document.documentElement.dataset.portable) show(true)
  addEventListener("resize", () => {
    if (fallback) draw()
    else map.resize()
  })
  addEventListener("online", () => {
    tiles.clear()
    vector?.stop()
    vector = null
    if (fallback) draw()
  })
  addEventListener("offline", () => {
    if (!destination?.sample) hint("Ngoại tuyến · Có thể thử tuyến Hồ Gươm")
  })
  dark.addEventListener("change", draw)
}
function choose(lat, lon) {
  if (Math.abs(lat) <= 85 && Math.abs(lon) <= 180 && !active && !destination?.sample)
    setDestination?.({ name: "Điểm đã chọn", lat, lon, label: lat.toFixed(5) + ", " + lon.toFixed(5) })
}
function drawRoute() {
  const src = map?.getSource("route")
  if (!src) return
  src.setData(
    route
      ? {
          type: "Feature",
          geometry: { type: "LineString", coordinates: route.points.map(([a, b]) => [b, a]) },
          properties: {},
        }
      : { type: "FeatureCollection", features: [] },
  )
  if (map.getLayer("line"))
    map.setPaintProperty("line", "line-gradient", lastStep ? gradient(lastStep) : null)
}
function gradient(step) {
  return [
    "step",
    ["line-progress"],
    "#939ca9",
    Math.min(0.999, step.s / route.totalMeters),
    colors().route,
  ]
}
const ease = (t) => t * (2 - t)
function updateMarkers(duration = 0) {
  cancelAnimationFrame(markerFrame)
  if (!loaded || fallback) return
  if (position) {
    if (!me) {
      const el = document.createElement("div")
      icon(el, "arrow")
      el.className = "puck"
      me = new maplibregl.Marker({ element: el, rotationAlignment: "map" })
        .setLngLat([position.lon, position.lat])
        .addTo(map)
    }
    const from = me.getLngLat(),
      heading = me.getRotation(),
      to = position,
      now = performance.now()
    const diff = (((((to.heading ?? 0) - heading) % 360) + 540) % 360) - 180
    const move = (t) => {
      const k = ease(duration ? Math.max(0, Math.min(1, (t - now) / duration)) : 1)
      me.setLngLat([from.lng + (to.lon - from.lng) * k, from.lat + (to.lat - from.lat) * k]).setRotation(
        heading + diff * k,
      )
      if (k < 1) markerFrame = requestAnimationFrame(move)
    }
    move(now)
  } else if (me) {
    me.remove()
    me = null
  }
  if (destination) {
    pin ??= new maplibregl.Marker({ color: "#ed4b53" })
    pin.setLngLat([destination.lon, destination.lat])
    if (!pinVisible) {
      pin.addTo(map)
      pinVisible = true
    }
  } else if (pinVisible) {
    pin.remove()
    pinVisible = false
  }
}
export function showRoute(r, d, realPosition = position) {
  cancelAnimationFrame(animation)
  cancelAnimationFrame(markerFrame)
  following = false
  destination = d
  route = r
  preview = !!d
  active = false
  lastStep = null
  follow = true
  manual = false
  position = d?.sample ? null : realPosition
  projected = []
  if (!d && !position) {
    cam = { ...center, zoom: 15, bearing: 0 }
    if (loaded && !failed) map.jumpTo({ center: [lon0, lat0], zoom: 15, bearing: 0, pitch: 0 })
  }
  show(!!d?.sample || failed || !loaded)
}
function fit() {
  if (!route) return
  const p = pad()
  if (!fallback) {
    const b = new maplibregl.LngLatBounds()
    route.points.forEach(([lat, lon]) => b.extend([lon, lat]))
    map.fitBounds(b, { padding: p, maxZoom: 17, duration: reduced.matches ? 0 : 450 })
  } else {
    let a = 90,
      b = 180,
      c = -90,
      d = -180
    for (const [x, y] of route.points) {
      a = Math.min(a, x)
      b = Math.min(b, y)
      c = Math.max(c, x)
      d = Math.max(d, y)
    }
    const z = Math.log2(
      Math.min(
        (Math.max(innerWidth - p.left - p.right, 100) * 360) / (d - b || 0.00001),
        (Math.max(innerHeight - p.top - p.bottom, 100) * 330) / (c - a || 0.00001),
      ) / 256,
    )
    cam = { lat: (a + c) / 2, lon: (b + d) / 2, zoom: Math.max(1, Math.min(17, z)), bearing: 0 }
    draw()
  }
}
export function fix(p, step, begin = false) {
  const first = !position
  position = p
  if (begin) {
    active = true
    preview = false
    follow = true
    hint("")
  }
  if (step?.state === "on") {
    lastStep = step
    position = { ...p, lat: step.lat, lon: step.lon, heading: step.heading }
    if (!fallback && map.getLayer("line")) map.setPaintProperty("line", "line-gradient", gradient(step))
  }
  const duration = first || reduced.matches || !active ? 0 : destination?.sample ? 460 : 650
  updateMarkers(duration)
  if ((first && !manual && !preview) || (active && follow)) focus(position, duration)
  else if (fallback) draw()
}
export function recenter(p) {
  follow = true
  manual = false
  if (preview && route) return fit()
  if (p) focus(active && lastStep ? position : p, 350)
}
function focus(p, ms) {
  if (reduced.matches) ms = 0
  const z = active ? (lastStep?.distToNext < 110 ? 17.8 : p.speed > 17 ? 16.1 : 17) : 15.7
  const bearing = active ? (p.heading ?? cam.bearing) : 0
  if (!fallback) {
    map.easeTo({
      center: [p.lon, p.lat],
      bearing,
      pitch: active ? 40 : 0,
      zoom: z,
      duration: ms,
      easing: ease,
      offset: offset(),
      essential: false,
    })
    return
  }
  cancelAnimationFrame(animation)
  following = active && follow && p === position
  const from = { ...cam },
    diff = ((((bearing - cam.bearing) % 360) + 540) % 360) - 180,
    now = performance.now()
  const step = (t) => {
    const f = ms ? Math.max(0, Math.min(1, (t - now) / ms)) : 1,
      k = f * (2 - f)
    cam = {
      lat: from.lat + (p.lat - from.lat) * k,
      lon: from.lon + (p.lon - from.lon) * k,
      zoom: from.zoom + (z - from.zoom) * k,
      bearing: from.bearing + diff * k,
    }
    draw()
    if (f < 1) animation = requestAnimationFrame(step)
  }
  step(now)
}
// A small 2D renderer keeps the selected route usable without WebGL.
// The illustrated streets are strictly confined to the bundled practice ride.
const tiles = new Map()
const world = (lat, lon, z) => {
  const size = 256 * 2 ** z
  return [
    ((lon + 180) / 360) * size,
    ((1 - Math.asinh(Math.tan((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180)) / Math.PI) / 2) *
      size,
  ]
}
const unproject = ([x, y], z) => {
  const size = 256 * 2 ** z
  return [(Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI, (x / size) * 360 - 180]
}
let frame = 0
function refresh() {
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0
      draw()
    })
}
function basemap(w, h, ox, oy, c) {
  if (vendorPending) return
  if (!vector && navigator.onLine) vector = new Streets(settings.tiles, refresh, refresh)
  if (!vector) return
  $("vectorCredit").hidden = vector.failed
  if (!vector.failed) {
    ctx.save()
    const ready = vector.draw(ctx, cam, w, h, world, c, ox, oy)
    ctx.restore()
    if (ready) hint("")
    return
  }
  let rendered = false
  const z = Math.max(1, Math.min(19, Math.floor(cam.zoom))),
    k = 2 ** (cam.zoom - z)
  const [x, y] = world(cam.lat, cam.lon, z)
  const [ex, ey] = viewExtents(cam.bearing, w, h, ox, oy).map((n) => n / k)
  ctx.save()
  if (dark.matches) ctx.filter = "invert(90%) hue-rotate(180deg) saturate(60%)"
  for (let j = Math.floor((y - ey) / 256); j <= (y + ey) / 256; j++)
    for (let i = Math.floor((x - ex) / 256); i <= (x + ex) / 256; i++) {
      if (i < 0 || j < 0 || i >= 2 ** z || j >= 2 ** z) continue
      const key = [z, i, j].join("/")
      let img = tiles.get(key)
      if (!img && navigator.onLine) {
        img = new Image()
        tiles.set(key, img)
        img.onload = () => refresh()
        img.onerror = () => {
          if (fallback && !destination?.sample) hint("Chưa tải được nền bản đồ")
        }
        img.src = "https://tile.openstreetmap.org/" + key + ".png"
        if (tiles.size > 100) tiles.delete(tiles.keys().next().value)
      }
      if (img?.naturalWidth) {
        ctx.drawImage(img, (i * 256 - x) * k, (j * 256 - y) * k, 256 * k + 1, 256 * k + 1)
        rendered = true
      }
    }
  ctx.restore()
  if (rendered) hint("")
}
// Group route vertices into small bounds so panning a long route only visits
// the visible sections. Mercator coordinates at zoom zero are computed once.
function drawLine(x, y, w, h, c) {
  const scale = 2 ** cam.zoom
  if (!projected.length) {
    for (let i = 0; i < route.points.length - 1; i += 96) {
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity
      const points = route.points.slice(i, i + 97).map(([a, b]) => {
        const [u, v] = world(a, b, 0)
        minX = Math.min(minX, u)
        maxX = Math.max(maxX, u)
        minY = Math.min(minY, v)
        maxY = Math.max(maxY, v)
        return [u, v]
      })
      projected.push({ i, minX, minY, maxX, maxY, points })
    }
  }
  const radius = Math.hypot(w, h) + 15
  const visible = projected.filter(
    (b) =>
      b.minX * scale <= x + radius &&
      b.maxX * scale >= x - radius &&
      b.minY * scale <= y + radius &&
      b.maxY * scale >= y - radius,
  )
  const trace = (until = Infinity) => {
    ctx.beginPath()
    for (const b of visible) {
      if (b.i > until) break
      const count = Math.min(b.points.length, until - b.i + 1)
      for (let i = 0; i < count; i++) {
        const [u, v] = b.points[i]
        if (i === 0) ctx.moveTo(u * scale - x, v * scale - y)
        else ctx.lineTo(u * scale - x, v * scale - y)
      }
      if (until >= b.i && until < b.i + b.points.length - 1) {
        const [u, v] = world(lastStep.lat, lastStep.lon, cam.zoom)
        ctx.lineTo(u - x, v - y)
      }
    }
  }
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  trace()
  ctx.strokeStyle = "#1357c3"
  ctx.lineWidth = 11
  ctx.stroke()
  ctx.strokeStyle = c.route
  ctx.lineWidth = 7
  ctx.stroke()
  if (lastStep) {
    trace(lastStep.idx)
    ctx.strokeStyle = "#969eac"
    ctx.lineWidth = 9
    ctx.stroke()
  }
}
function draw() {
  if (!fallback || $("home").hidden) return
  const w = innerWidth,
    h = innerHeight,
    ratio = Math.min(2, devicePixelRatio || 1)
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  const c = colors()
  ctx.fillStyle = c.bg
  ctx.fillRect(0, 0, w, h)
  const [ox, oy] = offset(),
    [x, y] = world(cam.lat, cam.lon, cam.zoom)
  const project = ([a, b]) => {
    const [i, j] = world(a, b, cam.zoom)
    return [i - x, j - y]
  }
  ctx.save()
  ctx.translate(w / 2 + ox, h / 2 + oy)
  ctx.rotate((-cam.bearing * Math.PI) / 180)
  const practice = destination?.sample
  $("credit").hidden = !!practice || vendorPending
  if (practice) {
    ctx.save()
    ctx.translate(...project([21.029, 105.852]))
    practiceStreets(ctx, c, 2 ** (cam.zoom - 16), cam.bearing)
    ctx.restore()
  } else basemap(w, h, ox, oy, c)
  if (route) drawLine(x, y, w, h, c)
  const circle = (x, y, r, color) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, r, 0, 2 * Math.PI)
    ctx.fill()
  }
  if (destination) {
    const [u, v] = project([destination.lat, destination.lon])
    ctx.fillStyle = "#ed4b53"
    ctx.beginPath()
    ctx.moveTo(u, v)
    ctx.lineTo(u - 11, v - 15)
    ctx.lineTo(u + 11, v - 15)
    ctx.fill()
    circle(u, v - 20, 14, "#ed4b53")
    circle(u, v - 20, 5, "white")
  }
  if ((position && !preview) || (route && preview)) {
    const point = preview ? route.points[0] : [position.lat, position.lon]
    const centered = active && following && follow
    if (!centered) ctx.translate(...project(point))
    ctx.rotate(((centered ? cam.bearing : position?.heading || 0) * Math.PI) / 180)
    circle(0, 0, 23, "#1a6cff38")
    circle(0, 0, 14, "#fff")
    if (!active) circle(0, 0, 10, "#176aff")
    else {
      ctx.fillStyle = "#126aff"
      ctx.beginPath()
      ctx.moveTo(0, -19)
      ctx.lineTo(-14, 14)
      ctx.lineTo(0, 8)
      ctx.lineTo(14, 14)
      ctx.closePath()
      ctx.strokeStyle = "#fff"
      ctx.lineWidth = 3
      ctx.stroke()
      ctx.fill()
    }
  }
  ctx.restore()
}

const pointers = new Map()
let down, timer
function gesture() {
  const [a, b] = pointers.values()
  if (!b) return { ...a, distance: 0 }
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
  }
}
function pointAt({ x, y }, view) {
  const [ox, oy] = offset(),
    a = (view.bearing * Math.PI) / 180
  const dx = x - innerWidth / 2 - ox,
    dy = y - innerHeight / 2 - oy
  return [dx * Math.cos(a) - dy * Math.sin(a), dy * Math.cos(a) + dx * Math.sin(a)]
}
function changeView(view, start, end, zoom) {
  clearTimeout(timer)
  cancelAnimationFrame(animation)
  follow = false
  manual = true
  const z = Math.min(19, Math.max(destination?.sample ? 14.5 : 1, zoom)),
    k = 2 ** (z - view.zoom)
  const [dx, dy] = pointAt(start, view),
    [u, v] = pointAt(end, view),
    [x, y] = world(view.lat, view.lon, view.zoom)
  const [lat, lon] = unproject([(x + dx) * k - u, (y + dy) * k - v], z)
  cam = {
    lat: Math.max(-85, Math.min(85, lat)),
    lon: Math.max(-180, Math.min(180, lon)),
    zoom: z,
    bearing: view.bearing,
  }
  refresh()
}
function resetGesture() {
  clearTimeout(timer)
  down = pointers.size ? { ...gesture(), cam: { ...cam } } : null
}
canvas.addEventListener("pointerdown", (e) => {
  cancelAnimationFrame(animation)
  canvas.setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  resetGesture()
  if (pointers.size === 1)
    timer = setTimeout(() => {
      const [u, v] = pointAt(down, cam),
        [x, y] = world(cam.lat, cam.lon, cam.zoom)
      choose(...unproject([x + u, y + v], cam.zoom))
    }, 650)
})
canvas.addEventListener("pointermove", (e) => {
  if (!down || !pointers.has(e.pointerId)) return
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  const g = gesture()
  if (!g.distance && Math.hypot(down.x - g.x, down.y - g.y) < 5) return
  changeView(down.cam, down, g, down.cam.zoom + (g.distance ? Math.log2(g.distance / down.distance) : 0))
})
for (const evt of ["pointercancel", "pointerup", "lostpointercapture"])
  canvas.addEventListener(evt, (e) => {
    if (pointers.delete(e.pointerId)) resetGesture()
  })
for (const evt of ["dblclick", "wheel"])
  canvas.addEventListener(
    evt,
    (e) => {
      e.preventDefault()
      const point = { x: e.clientX, y: e.clientY }
      changeView(cam, point, point, cam.zoom + (evt === "wheel" ? -e.deltaY * 0.003 : 1))
    },
    { passive: false },
  )
