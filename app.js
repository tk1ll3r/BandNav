import { $, item, icon, distance, duration, time, toast, preferences } from "./ui.js"
import { call, ios, listen } from "./bridge.js"
import { arrowOnly, bandLabel, initBand, pumpBand, riding } from "./band.js"
import { maneuverSvg } from "./maneuver-icons.js"
import * as map from "./map.js"
import { practiceMode, previewStep } from "./watch-preview.js"

let phase = "idle",
  route,
  dest,
  gps,
  lastFix,
  simulating = false,
  started = false,
  muted = false,
  saved = false
let timer,
  rideId = 0,
  watch = null,
  request,
  searchRequest,
  searchTimer,
  searchId = 0,
  routeId = 0,
  lastReroute = 0,
  lock,
  waitingGPS = false
let mode = "motorbike"
let rate = 1
$("speedBtn").onclick = () => {
  rate = rate === 4 ? 1 : rate * 2
  $("speedBtn").textContent = rate + "×"
}
const list = (k) => {
  try {
    return JSON.parse(preferences.getItem(k) || "[]")
  } catch {
    return []
  }
}
function persist(key, value) {
  preferences.setItem(key, value)
  if (ios) call("preferences", { key, value }).catch(() => {})
}
function same(a, b) {
  return a && b && Math.abs(a.lat - b.lat) < 0.00001 && Math.abs(a.lon - b.lon) < 0.00001
}
function onMap() {
  if (started) return
  started = true
  mode = preferences.getItem("mode") === "car" ? "car" : "motorbike"
  muted = preferences.getItem("muted") === "1"
  map.initMap()
  map.longPress((p) => choose(p))
  renderPlaces()
  if (document.documentElement.dataset.portable) {
    choose(map.sample)
    return
  }
  locate()
  if (ios)
    call("resume")
      .then((info) => {
        if (!info.active || phase !== "idle") return
        dest = info.dest
        route = info.route
        mode = info.mode
        show("nav")
        map.showRoute(route, dest)
        renderRide()
        if (info.fix) map.fix(info.fix, null, true)
        if (info.step && info.fix) renderStep(info.step, info.fix, true)
      })
      .catch((e) => toast(e.message))
}
function locate() {
  if (ios) {
    call("location").catch((e) => toast(e.message))
    return
  }
  if (!navigator.geolocation) return gpsError()
  if (watch !== null) navigator.geolocation.clearWatch(watch)
  watch = navigator.geolocation.watchPosition(
    ({ coords: c, timestamp }) => {
      position({
        lat: c.latitude,
        lon: c.longitude,
        speed: c.speed,
        heading: c.heading,
        acc: c.accuracy,
        timestamp: Math.round(timestamp),
      })
    },
    gpsError,
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 18000 },
  )
}
function gpsError() {
  gps = null
  $("idleHint").textContent = "Bật quyền vị trí để chỉ đường, hoặc chọn tuyến mẫu."
  if (phase === "nav" && !simulating) renderStep({ state: "weak" }, lastFix)
}
function fresh() {
  return gps && gps.acc <= 80 && Math.abs(Date.now() - gps.timestamp) < 10000
}
function position(fix) {
  gps = fix
  $("idleHint").textContent = fresh()
    ? "Nhấn giữ trên bản đồ để chọn điểm đến."
    : "GPS yếu. Hãy thử tại nơi thoáng."
  if (phase === "idle") map.fix(fix)
  if (phase === "preview" && waitingGPS && !request && fresh()) compute()
  if (phase === "nav" && !ios && !simulating) tick(fix)
}
listen("location", (ev) => position(ev.fix))
listen("gpsError", gpsError)
listen("step", (ev) => {
  if (phase === "nav" && !simulating) renderStep(ev.step, ev.fix)
})
listen("reroute", (ev) => {
  if (phase === "nav" && !simulating) {
    route = ev.route
    map.showRoute(route, dest)
    renderRide()
    map.fix(ev.fix, null, true)
  }
})
listen("notice", (ev) => toast(ev.text))
function show(p) {
  phase = p
  for (const id of ["idle", "preview", "nav"]) $(id).hidden = id !== p
  $("turnPanel").hidden = p !== "nav"
  $("topbar").hidden = p === "nav"
  $("sheet").classList.remove("expanded")
  riding(p === "nav")
  practiceMode(p === "nav" && simulating, arrowOnly())
}
function renderPlaces() {
  const rows = $("places")
  rows.replaceChildren()
  $("idleTitle").textContent = saved ? "Địa điểm đã lưu" : "Khám phá"
  $("savedBtn").lastChild.nodeValue = saved ? "Gần đây" : "Đã lưu"
  for (const p of list(saved ? "saved" : "history"))
    rows.append(item(p.name, p.label, saved ? "bookmark" : "history", () => choose(p)))
  if (saved && !rows.children.length) {
    const t = document.createElement("p")
    t.className = "footnote"
    t.textContent = "Chạm biểu tượng lưu khi xem một địa điểm."
    rows.append(t)
  }
}
$("savedBtn").onclick = () => {
  saved = !saved
  renderPlaces()
  $("sheet").classList.toggle("expanded", saved)
}
$("saveBtn").onclick = () => {
  if (!dest) return
  let entries = list("saved"),
    old = entries.some((p) => same(p, dest))
  entries = entries.filter((p) => !same(p, dest))
  if (!old) entries.unshift(dest)
  persist("saved", JSON.stringify(entries.slice(0, 50)))
  $("saveBtn").setAttribute("aria-pressed", String(!old))
  toast(old ? "Đã bỏ lưu" : "Đã lưu địa điểm")
}
function clearSearch() {
  searchId++
  clearTimeout(searchTimer)
  searchRequest?.abort()
  $("results").hidden = true
  $("q").blur()
  icon($("back"), "search")
}
async function jsonRequest(url, controller, opts = {}) {
  const t = setTimeout(() => controller.abort("timeout"), 12000)
  try {
    const response = await fetch(url, { ...opts, signal: controller.signal })
    if (!response.ok) throw new Error("Dịch vụ tạm thời không phản hồi (" + response.status + ")")
    return await response.json()
  } finally {
    clearTimeout(t)
  }
}
function message(text) {
  const p = document.createElement("p")
  p.textContent = text
  $("results").replaceChildren(p)
  $("results").hidden = false
}
function search() {
  const id = ++searchId,
    q = $("q").value.trim()
  clearTimeout(searchTimer)
  searchRequest?.abort()
  const el = $("results")
  el.replaceChildren()
  el.hidden = false
  icon($("back"), "back")
  if (q.length < 2) {
    for (const p of [...list("saved"), ...list("history")].slice(0, 4))
      el.append(item(p.name, p.label, "history", () => choose(p)))
    el.append(item("Hồ Gươm", "Chạy thử không cần GPS", "route", () => choose(map.sample)))
    return
  }
  message("Đang tìm địa điểm…")
  searchTimer = setTimeout(async () => {
    const controller = (searchRequest = new AbortController())
    const url = new URL(map.settings.search)
    url.search = new URLSearchParams({
      q,
      limit: 6,
      lat: gps?.lat ?? 21.0285,
      lon: gps?.lon ?? 105.8542,
    })
    try {
      const data = await jsonRequest(url, controller)
      if (id !== searchId) return
      el.replaceChildren()
      for (const f of data.features) {
        const p = f.properties,
          [lon, lat] = f.geometry.coordinates
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
        const name = p.name || p.street || "Điểm đã chọn"
        const label = [
          ...new Set(
            [
              [p.housenumber, p.street].filter(Boolean).join(" "),
              p.district,
              p.city || p.county,
              p.state,
              p.country,
            ].filter((s) => s && s !== name),
          ),
        ].join(", ")
        el.append(item(name, label, "pin", () => choose({ name, label, lon, lat })))
      }
      if (!el.children.length) message("Chưa tìm thấy. Hãy thêm quận hoặc thành phố.")
    } catch {
      if (id === searchId) message("Không thể tìm kiếm. Hãy kiểm tra kết nối mạng và thử lại.")
    }
  }, 300)
}
$("q").oninput = search
$("q").onfocus = search
$("q").onkeydown = (e) => {
  if (e.key === "Escape") clearSearch()
  if (e.key === "Enter") $("results").querySelector("button")?.click()
}
$("back").onclick = () => {
  if ($("results").hidden) $("q").focus()
  else clearSearch()
}
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest("#topbar") && !$("results").hidden) clearSearch()
})
$("sample").onclick = () => choose(map.sample)
function choose(d) {
  if (phase === "nav") return
  clearSearch()
  dest = d
  route = null
  show("preview")
  $("destName").textContent = d.name
  $("q").value = d.name
  $("saveBtn").hidden = !!d.sample
  $("saveBtn").setAttribute("aria-pressed", String(list("saved").some((p) => same(p, d))))
  $("startBtn").hidden = !!d.sample
  $("modes").hidden = !!d.sample
  if (!d.sample)
    persist("history", JSON.stringify([d, ...list("history").filter((p) => !same(p, d))].slice(0, 8)))
  if (!d.sample && gps && !fresh()) {
    waitingGPS = false
    locate()
  }
  compute()
}
function body(p) {
  return {
    locations: [
      { lat: p.lat, lon: p.lon },
      { lat: dest.lat, lon: dest.lon },
    ],
    costing: mode === "car" ? "auto" : "motor_scooter",
    directions_options: { units: "kilometers", language: "en-US" },
  }
}
async function compute(reroute = false) {
  const id = ++routeId
  request?.abort()
  const controller = (request = new AbortController())
  if (!reroute) {
    route = null
    map.showRoute(null, dest)
    $("routeInfo").textContent = "Đang tính đường…"
    $("startBtn").disabled = $("demoBtn").disabled = true
    $("retry").hidden = true
    document
      .querySelectorAll(".mode")
      .forEach((b) => b.setAttribute("aria-pressed", String(mode === b.dataset.mode)))
  }
  try {
    waitingGPS = !dest.sample && !fresh()
    if (waitingGPS)
      throw new Error("Cần vị trí GPS chính xác để tính tuyến. Hãy bật định vị và thử lại.")
    const raw = dest.sample
      ? map.sampleRaw
      : await jsonRequest(map.settings.route, controller, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body(gps)),
        })
    if (id !== routeId) return
    if (reroute) controller.committing = true
    const result = await call(reroute ? "reroute" : "route", { raw })
    if (id !== routeId) return
    route = result
    map.showRoute(route, dest, gps)
    if (reroute) {
      renderRide()
      if (gps) {
        map.fix(gps, null, true)
        tick(gps, true)
      }
      return
    }
    const t = document.createElement("strong")
    t.textContent = duration(route.totalSeconds)
    $("routeInfo").replaceChildren(
      t,
      " · " +
        distance(route.totalMeters) +
        " · " +
        (dest.sample ? "Tuyến mẫu" : "Đến " + time(Date.now() + route.totalSeconds * 1000)),
    )
    $("startBtn").disabled = $("demoBtn").disabled = false
  } catch (e) {
    if (id !== routeId) return
    const text = e.message?.match(/[À-ỹ]/) ? e.message : "Không thể tính đường. Kiểm tra kết nối mạng."
    if (reroute) {
      toast(text)
      return
    }
    $("routeInfo").textContent = text
    $("retry").hidden = false
  } finally {
    if (id === routeId) request = null
  }
}
for (const btn of document.querySelectorAll(".mode"))
  btn.onclick = () => {
    mode = btn.dataset.mode
    persist("mode", mode)
    compute()
  }
$("retry").onclick = () => {
  waitingGPS = false
  if (!fresh()) locate()
  compute()
}
$("centerBtn").onclick = () => {
  if (!gps && !simulating && !route) {
    locate()
    toast("Đang tìm vị trí của bạn…")
  } else map.recenter(lastFix || gps)
}
function reset() {
  ++routeId
  request?.abort()
  request = null
  clearSearch()
  route = null
  dest = null
  lastFix = null
  $("q").value = ""
  show("idle")
  renderPlaces()
  map.showRoute(null, null, gps ?? null)
  if (document.documentElement.dataset.portable && watch === null) locate()
  if (gps) map.fix(gps)
}
$("cancelBtn").onclick = reset
function speak(text) {
  if (ios || muted || !window.speechSynthesis || !text) return
  const speech = new SpeechSynthesisUtterance(text)
  speech.lang = "vi-VN"
  speech.rate = 1.03
  speechSynthesis.cancel()
  speechSynthesis.speak(speech)
}
function simulate(s) {
  if (!simulating || !route) return
  let i = 1,
    upper = route.cum.length - 1
  while (i < upper) {
    const mid = (i + upper) >>> 1
    if (route.cum[mid] <= s) i = mid + 1
    else upper = mid
  }
  const a = route.points[i - 1],
    b = route.points[i],
    f = Math.min(1, (s - route.cum[i - 1]) / (route.cum[i] - route.cum[i - 1] || 1))
  tick(
    {
      lat: a[0] + (b[0] - a[0]) * f,
      lon: a[1] + (b[1] - a[1]) * f,
      acc: 5,
      speed: 10,
      timestamp: Date.now(),
    },
    s === 0,
  )
}
function renderRide() {
  $("steps").replaceChildren()
  for (const turn of route.maneuvers.slice(1, 101)) {
    const row = document.createElement("p")
    row.textContent = distance(turn.at) + " · " + turn.text
    $("steps").append(row)
  }
  icon($("muteBtn"), muted ? "mute" : "volume")
  $("muteBtn").setAttribute("aria-label", muted ? "Bật tiếng" : "Tắt tiếng")
  $("muteBtn").setAttribute("aria-pressed", String(muted))
  rideState()
}
function rideState() {
  $("rideState").textContent = [
    simulating ? "Đang chạy thử" : mode === "motorbike" ? "Xe máy" : "Ô tô",
    bandLabel(),
  ]
    .filter(Boolean)
    .join(" · ")
}
addEventListener("band-change", rideState)
async function start(demo) {
  if (!route || phase !== "preview") return
  if (!demo && !fresh()) {
    locate()
    return toast("Đợi GPS ổn định trước khi bắt đầu.")
  }
  const id = ++rideId
  const session = Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("")
  $("startBtn").disabled = $("demoBtn").disabled = $("cancelBtn").disabled = true
  try {
    await call("start", {
      destination: dest.name,
      dest,
      mode,
      session,
      demo,
      muted,
      arrowOnly: arrowOnly(),
    })
    simulating = demo
    lastReroute = 0
    show("nav")
    renderRide()
    $("turnStreet").textContent = dest.name
    $("turnDist").textContent = "Đang định vị"
    $("turnThen").textContent = ""
    $("turnIcon").replaceChildren()
    $("navRemain").textContent = distance(route.totalMeters)
    $("navEta").textContent = duration(route.totalSeconds)
    $("navSpeed").textContent = ""
    if (demo) {
      rate = 1
      $("speedBtn").textContent = "1×"
      simulate(0)
      let s = 0,
        previous = performance.now()
      timer = setInterval(() => {
        const now = performance.now()
        s = Math.min(route.totalMeters, s + (Math.min(now - previous, 1000) * rate) / 100)
        previous = now
        simulate(s)
      }, 500)
    } else if (!ios) tick(gps, true)
    else map.fix(gps, null, true)
    if (!ios) {
      try {
        const next = await navigator.wakeLock?.request("screen")
        if (id === rideId) lock = next
        else next?.release()
      } catch {}
    }
  } catch (e) {
    toast(e.message)
  } finally {
    $("startBtn").disabled = $("demoBtn").disabled = $("cancelBtn").disabled = false
  }
}
let tickRunning = false
async function tick(fix, begin) {
  if (tickRunning || phase !== "nav") return
  tickRunning = true
  const id = rideId
  try {
    const step = await call("tick", { fix })
    if (id === rideId) renderStep(step, fix, begin)
  } catch (e) {
    toast(e.message)
  } finally {
    tickRunning = false
  }
}
function renderStep(st, fix, begin) {
  if (st.state === "arrived") {
    stop(true)
    return
  }
  if (fix) lastFix = fix
  if (st.voice) speak(st.voice)
  pumpBand()
  if (simulating) previewStep(st)
  if (st.state !== "on") {
    $("turnDist").textContent = st.state === "off" ? "Lệch tuyến" : "GPS yếu"
    $("turnStreet").textContent = st.state === "off" ? "Đang tìm lại đường…" : "Đang xác định vị trí…"
    $("turnIcon").replaceChildren()
    $("turnThen").textContent = ""
    $("navSpeed").textContent = "—"
    if (st.state === "off" && fix) map.fix(fix, null, begin)
    if (st.state === "off" && !ios && !simulating && !request && Date.now() - lastReroute > 10000) {
      lastReroute = Date.now()
      compute(true)
    }
    return
  }
  if (request && !request.committing) {
    routeId++
    request.abort()
    request = null
  }
  const key = st.next.key
  if ($("turnIcon").dataset.key !== key || !$("turnIcon").childElementCount) {
    $("turnIcon").innerHTML = maneuverSvg(key, "#fff")
    $("turnIcon").dataset.key = key
  }
  $("turnDist").textContent = distance(st.distToNext)
  $("turnStreet").textContent = st.next.text
  $("turnThen").textContent = st.afterNext ? "Sau đó · " + st.afterNext.text : ""
  $("navRemain").textContent = distance(st.remainingMeters)
  $("navEta").textContent = "Đến " + time(Date.now() + st.remainingSeconds * 1000)
  $("navSpeed").textContent =
    fix.speed >= 0 && fix.speed != null ? Math.round(fix.speed * 3.6) + " km/h" : "—"
  map.fix(fix, st, begin)
}
async function stop(arrived = false) {
  if (phase !== "nav") return
  ++rideId
  clearInterval(timer)
  simulating = false
  lock?.release()
  lock = null
  if (!ios) window.speechSynthesis?.cancel()
  $("stopBtn").disabled = true
  try {
    if (!arrived) await call("stop")
    pumpBand()
  } catch (e) {
    toast(e.message)
  }
  $("stopBtn").disabled = false
  if (arrived) {
    speak("Bạn đã đến nơi")
    toast("Đã đến nơi")
  }
  reset()
}
$("muteBtn").onclick = () => {
  muted = !muted
  persist("muted", muted ? "1" : "0")
  if (!ios && muted) window.speechSynthesis?.cancel()
  renderRide()
}
$("startBtn").onclick = () => start(false)
$("demoBtn").onclick = () => start(true)
$("stopBtn").onclick = () => stop()
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || ios || phase !== "nav" || !navigator.wakeLock || (lock && !lock.released))
    return
  const id = rideId
  try {
    const next = await navigator.wakeLock.request("screen")
    if (id === rideId) lock = next
    else next.release()
  } catch {}
})
let drag
$("grip").onpointerdown = (e) => {
  drag = e.clientY
  e.target.setPointerCapture(e.pointerId)
}
$("grip").onpointerup = (e) => {
  if (Math.abs(e.clientY - drag) > 12) {
    $("sheet").classList.toggle("expanded", e.clientY < drag)
    drag = null
  }
}
$("grip").onclick = (e) => {
  if (drag !== null || e.detail === 0) $("sheet").classList.toggle("expanded")
  drag = undefined
}
if (!ios && "serviceWorker" in navigator && document.documentElement.dataset.production)
  navigator.serviceWorker.register("sw.js").catch(() => {})
initBand(onMap)
