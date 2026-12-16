import { $, item, toast, preferences } from "./ui.js"
import { ios, call, listen } from "./bridge.js"
import { createTransport, hasWebBluetooth } from "./transports.js"
import { XiaomiBandSession } from "./band-session.js"
import { parseAuthKey, fromHex, pbDecode, pbFirst, hex } from "./band-protocol.js"

let home,
  selected,
  band,
  transport,
  candidates = [],
  generation = 0,
  pumping = false,
  again = false
let status = "idle",
  active = false,
  timer,
  relay = false,
  direct = true
const timings = []
const available = ios || hasWebBluetooth()
const platform = available
  ? "Chỉ chọn bản xuất của chính bạn. Thông tin ghép đôi được xử lý cục bộ."
  : "Safari trên iPhone chưa hỗ trợ kết nối Band trực tiếp. Hãy dùng bản cài iOS để kết nối hoặc tiếp tục với bản đồ."
// Clean up settings created by the previous prototype.
preferences.removeItem("authKey")
preferences.removeItem("cert")
preferences.removeItem("pkg")
export const arrowOnly = () => preferences.getItem("arrowOnly") === "1"
export const bandLabel = () =>
  relay
    ? "Thông báo Mi Fitness"
    : {
        ready: "Band đã phản hồi",
        linked: "Đã nối Bluetooth",
        legacy: "Chờ app trên Band",
        busy: "Đang nối Band",
        lost: "Mất kết nối Band",
        error: "Lỗi kết nối Band",
      }[status] || ""
export function riding(on) {
  active = on
  controls()
}
function controls() {
  const linked = ["ready", "legacy", "linked"].includes(status)
  $("connectBtn").hidden = !direct || !available
  $("arrowOnly").parentElement.hidden = !direct || !available
  $("testBtn").hidden = !available
  $("connectBtn").disabled = relay || status === "busy" || status === "installing"
  $("connectBtn").lastChild.nodeValue = linked
    ? "Kiểm tra kết nối"
    : selected
      ? "Kết nối lại"
      : "Thiết lập vòng tay"
  $("testBtn").disabled = active || (!linked && !relay)
  $("installBtn").hidden = !ios || !linked || relay || active
  $("relayControls").hidden = !ios
  $("relay").checked = relay
  $("relay").disabled = active || status === "installing"
  $("progress").hidden = status !== "installing"
  $("changeBand").disabled = active || status === "installing"
  $("forget").hidden = !selected && !relay
  $("forget").disabled = active || status === "installing"
  $("arrowOnly").disabled = relay || !available
}
function update(kind, text) {
  status = kind
  $("bandStatus").textContent = text
  $("dot").style.background =
    kind === "ready"
      ? "#09a970"
      : kind === "error" || kind === "lost"
        ? "#ed5454"
        : kind === "idle"
          ? ""
          : "#ecaa25"
  if (!$("welcome").hidden && selected) $("setupNote").textContent = text
  controls()
  window.dispatchEvent(new Event("band-change"))
}
function resetPair() {
  $("setupTitle").innerHTML = "Chỉ đường<br>ngay trên cổ tay"
  $("setupDescription").textContent = direct
    ? "Chọn thư mục Mi Fitness để kết nối vòng tay và nhận chỉ dẫn cho từng ngã rẽ."
    : "Chọn thư mục Mi Fitness để nhận diện vòng tay, hoặc bỏ qua rồi bật báo rẽ trong mục Vòng tay."
  $("setupControls").hidden = false
  $("pairContent").hidden = true
  $("pairContent").replaceChildren()
  $("setupNote").textContent = ""
  candidates = []
  generation++
  $("relayHelp").hidden = !ios
}
function leave() {
  if (ios) call("preferences", { onboarded: true }).catch(() => {})
  preferences.setItem("onboarded", "1")
  resetPair()
  $("welcome").hidden = true
  $("home").hidden = false
  home()
}
function pickAgain() {
  $("bandDialog").close()
  resetPair()
  $("welcome").hidden = false
  $("skip").firstChild.nodeValue = "Trở về"
}
function action(title, fn, primary = false) {
  const b = document.createElement("button")
  b.textContent = title
  b.className = primary ? "primary wide" : "link"
  b.onclick = fn
  $("pairContent").append(b)
  return b
}
function pairView(title, body) {
  $("setupTitle").textContent = title
  $("setupDescription").textContent = body
  $("setupControls").hidden = true
  $("pairContent").hidden = false
  $("pairContent").replaceChildren()
  $("setupNote").textContent = ""
}
function detectedModel() {
  const explain = !direct
    ? "Bản này dùng thông báo Mi Fitness để báo rẽ bằng chữ."
    : ios
      ? "Bạn có thể nhận báo rẽ bằng chữ qua Mi Fitness hoặc dùng bản xuất khác để kết nối trực tiếp."
      : available
        ? "Thử chọn tệp ZIP hoặc log có thông tin ghép đôi để kết nối Bluetooth."
        : "Để nhận báo rẽ qua Mi Fitness, hãy mở BandNav bản cài iOS."
  pairView(
    "Xiaomi Smart Band 10",
    "Đã nhận diện bản Global trong nhật ký Mi Fitness. BandNav chưa tìm thấy khóa ghép đôi. " + explain,
  )
  if (ios)
    action(
      "Thiết lập báo rẽ qua Mi Fitness",
      () => {
        leave()
        openBand()
        $("relay").focus()
      },
      true,
    )
  else action("Tiếp tục với bản đồ", leave, true)
  action("Chọn tệp ZIP hoặc log khác", () => {
    resetPair()
    $("pickFiles").click()
  })
  if (available && direct) action("Nhập khóa của tôi", manual)
  action("Chọn lại thư mục", resetPair)
}
function choose(devices, error, modelHint) {
  candidates = devices
  if (ios && !direct && devices.length) {
    pairView(
      "Đã tìm thấy vòng tay",
      "Bản cài này dùng thông báo Mi Fitness. Hãy bật báo rẽ để xem hướng dẫn bằng chữ trên Band.",
    )
    action(
      "Thiết lập báo rẽ qua Mi Fitness",
      () => {
        leave()
        openBand()
        $("relay").focus()
      },
      true,
    )
    action("Chọn lại thư mục", resetPair)
    return
  }
  if (!devices.length) {
    if (modelHint === "miwear.watch.o66gl") return detectedModel()
    $("setupNote").textContent =
      error || "Chưa tìm được dữ liệu ghép đôi. Hãy đồng bộ trong Mi Fitness và chọn lại bản xuất."
    return
  }
  pairView("Chọn vòng tay", available ? "Xác nhận thiết bị bạn muốn dùng để nhận chỉ dẫn." : platform)
  for (const [idx, d] of devices.entries()) {
    $("pairContent").append(
      item(d.name || d.model || "Mi Band", "•• " + d.suffix, "watch", () => confirm(idx)),
    )
  }
  action("Chọn lại thư mục", resetPair)
}
function confirm(index) {
  const d = candidates[index]
  pairView(
    d.name || d.model || "Mi Band",
    available
      ? "Đặt vòng tay gần điện thoại. Nếu Mi Fitness đang giữ kết nối, hãy đóng ứng dụng đó trước khi tiếp tục."
      : platform,
  )
  action(
    available ? "Kết nối Bluetooth" : "Dùng bản đồ",
    async () => {
      if (!available) {
        leave()
        return
      }
      try {
        if (ios) await call("select", { index })
        else closeWeb()
        selected = d
        $("deviceName").textContent = d.name || d.model || "Mi Band"
        resetTimings()
        update("idle", "Chưa kết nối")
        relay = false
        leave()
        openBand()
        await connect()
      } catch (e) {
        $("setupNote").textContent = e.message
        update("error", e.message)
      }
    },
    true,
  )
  action("Chọn lại", () => choose(candidates))
}
async function files(input) {
  const ticket = ++generation
  const list = [...input.files]
    .filter((f) => /\.(txt|log|json|zip)$/i.test(f.name) || f.name.toLowerCase() === "databaserecord.db")
    .sort((a, b) => a.lastModified - b.lastModified)
  input.value = ""
  if (!list.length) return choose([])
  if (list.length > 512 || list.reduce((s, f) => s + f.size, 0) > 64 * 1024 * 1024)
    return choose([], "Chọn thư mục nhỏ hơn 64 MB, tối đa 512 tệp.")
  let error, modelHint
  const found = new Map()
  for (let i = 0; i < list.length && ticket === generation; i++) {
    $("setupNote").textContent = "Đang đọc " + (i + 1) + "/" + list.length + " tệp…"
    try {
      if (list[i].size > 32 * 1024 * 1024) throw new Error("Tệp lớn hơn 32 MB")
      const { devices, modelHint: hint } = await call("import", { bytes: await list[i].arrayBuffer() })
      if (hint) modelHint = hint
      for (const d of devices) found.set(d.identifier, d)
    } catch (e) {
      error = e.message
    }
  }
  if (ticket === generation) choose([...found.values()], error, modelHint)
}
function dialogNote(text) {
  $("bandStatus").textContent = text
}
function openBand() {
  if (!available) dialogNote(platform)
  if (!direct && !relay) dialogNote("Bật báo rẽ qua Mi Fitness để nhận chỉ dẫn bằng chữ.")
  if (relay) dialogNote("Đang dùng báo rẽ. Hãy bật chuyển tiếp thông báo BandNav trong Mi Fitness.")
  controls()
  $("bandDialog").showModal()
}
function resetTimings() {
  timings.length = 0
  $("latency").hidden = true
}
function receipt(v) {
  if (!active) dialogNote(v.vibrated ? "Band đã vẽ và yêu cầu rung." : "Band đã xác nhận hiển thị.")
  if (!Number.isFinite(v.elapsedMs)) return
  timings.push(v.elapsedMs)
  if (timings.length > 100) timings.shift()
  const p95 = [...timings].sort((a, b) => a - b)[Math.ceil(timings.length * 0.95) - 1]
  $("latency").hidden = false
  $("latency").textContent =
    "Gửi đến khi Band xác nhận vẽ · " +
    v.elapsedMs +
    " ms · p95 " +
    p95 +
    " ms (" +
    timings.length +
    " lần)"
}
function closeWeb() {
  clearTimeout(timer)
  if (transport) {
    transport.onDisconnect = null
    transport.disconnect()
    transport = null
  }
  band?.close()
  band = null
}
async function connect() {
  if (!selected) {
    pickAgain()
    return
  }
  if (ios) {
    if (["linked", "legacy", "ready"].includes(status)) return call("hello")
    update("busy", "Đang tìm vòng tay…")
    return call("connect")
  }
  if (!available) return dialogNote(platform)
  closeWeb()
  const key = parseAuthKey(selected.key)
  const fingerprint = $("webCert").value.trim()
  if (!/^[a-f0-9]{40}$/i.test(fingerprint))
    return dialogNote("Nhập mã chứng chỉ của bản BandNav đã cài trên Band.")
  const cert = fromHex(fingerprint)
  update("busy", "Đang kết nối Bluetooth…")
  const t = createTransport()
  transport = t
  try {
    await t.connect()
    if (t !== transport) return t.disconnect()
    t.onDisconnect = () => {
      if (t !== transport) return
      closeWeb()
      update("lost", "Mất kết nối vòng tay. Chạm Kết nối lại.")
    }
    const session = new XiaomiBandSession(t, { authKey: key, model: "Browser" })
    await session.connect()
    if (t !== transport) return session.close()
    session.onCommand = (cmd) => {
      if (cmd.type !== 20 || cmd.subtype !== 9 || transport !== t) return
      try {
        const envelope = pbDecode(pbFirst(pbDecode(pbFirst(cmd.fields, 22)), 9))
        const identity = pbDecode(pbFirst(envelope, 1)),
          decode = (b) => new TextDecoder().decode(b)
        if (
          decode(pbFirst(identity, 1)) !== "vn.bandnav.phone" ||
          hex(pbFirst(identity, 2)) !== hex(cert)
        )
          return
        const reply = JSON.parse(decode(pbFirst(envelope, 2)))
        if (reply.messageType === "HELLO_ACK") {
          clearTimeout(timer)
          update("ready", "BandNav trên Band đã phản hồi")
          call("sync", { legacy: !(reply.payload?.protocolMax >= 2) }).then(pumpBand)
        } else if (reply.messageType === "DISPLAY_ACK") dialogNote("Band đã xác nhận hiển thị")
      } catch {}
    }
    band = { session, cert, close: () => session.close() }
    update("linked", "Đã xác thực. Đang chờ app trên Band…")
    timer = setTimeout(() => {
      if (t === transport) {
        update("legacy", "Chưa nhận phản hồi. Hãy mở BandNav trên Band.")
        call("sync", { legacy: true }).then(pumpBand)
      }
    }, 4500)
    await session.sendToWatchApp("vn.bandnav.phone", cert, {
      v: 2,
      messageType: "HELLO",
      payload: { protocolMin: 1, protocolMax: 2 },
    })
  } catch (e) {
    if (t === transport) {
      closeWeb()
      update("error", e.message)
    }
  }
}
export async function pumpBand() {
  if (ios || !band || status === "linked") return
  if (pumping) {
    again = true
    return
  }
  const link = band
  pumping = true
  try {
    while (band === link) {
      const msg = await call("next")
      if (!msg || band !== link) break
      await link.session.sendToWatchApp("vn.bandnav.phone", link.cert, msg)
      if (msg.messageType === "ARRIVED" || msg.messageType === "SESSION_ENDED") break
    }
  } catch (e) {
    if (band === link) {
      closeWeb()
      update("lost", e.message)
    }
  } finally {
    pumping = false
    if (again) {
      again = false
      pumpBand()
    }
  }
}
function manual() {
  $("guide").close()
  pairView("Nhập khóa ghép đôi", "Nhập khóa 32 ký tự của vòng tay bạn đang sử dụng.")
  const el = document.createElement("input")
  el.type = "password"
  el.autocomplete = "off"
  el.maxLength = 32
  el.placeholder = "Khóa ghép đôi"
  el.setAttribute("aria-label", el.placeholder)
  $("pairContent").append(el)
  action(
    "Tiếp tục",
    async () => {
      try {
        parseAuthKey(el.value)
        const key = el.value
        el.value = ""
        if (ios) choose((await call("manual", { key })).devices)
        else choose([{ key, name: "Xiaomi Smart Band 10", suffix: "••" }])
      } catch {
        $("setupNote").textContent = "Khóa cần đúng 32 ký tự hệ 16."
      }
    },
    true,
  )
  action("Quay lại", resetPair)
  el.focus()
}
export async function initBand(onHome) {
  home = onHome
  $("skip").onclick = leave
  $("bandBtn").onclick = openBand
  $("platformHelp").textContent = platform
  $("manualBtn").hidden = !available
  $("manualBtn").onclick = manual
  $("help").onclick = () => $("guide").showModal()
  $("closeGuide").onclick = () => $("guide").close()
  $("closeBand").onclick = () => $("bandDialog").close()
  $("changeBand").onclick = pickAgain
  $("folder").onchange = () => files($("folder"))
  $("files").onchange = () => files($("files"))
  $("pickFolder").onclick = () => {
    if (ios) return call("pick", { folder: true }).catch((e) => ($("setupNote").textContent = e.message))
    if ("webkitdirectory" in $("folder")) return $("folder").click()
    $("setupNote").textContent =
      "Trình duyệt này chỉ chọn được tệp. Hãy mở bản xuất ZIP hoặc log của bạn."
    $("files").click()
  }
  $("pickFiles").onclick = () =>
    ios
      ? call("pick", { folder: false }).catch((e) => ($("setupNote").textContent = e.message))
      : $("files").click()
  $("connectBtn").onclick = () => connect().catch((e) => update("error", e.message))
  $("forget").onclick = async () => {
    if (!window.confirm("Xóa thông tin ghép đôi của BandNav trên máy này?")) return
    if (ios) {
      try {
        await call("forget")
      } catch (e) {
        return dialogNote(e.message)
      }
    } else closeWeb()
    resetTimings()
    selected = null
    relay = false
    update("idle", "Chưa kết nối")
    $("deviceName").textContent = "Xiaomi Smart Band 10"
  }
  $("installBtn").onclick = async () => {
    if (!confirmInstall()) return
    try {
      await call("install")
    } catch (e) {
      dialogNote(e.message)
    }
  }
  $("testBtn").onclick = async () => {
    try {
      await call("test")
      dialogNote("Đã yêu cầu gửi thử. Kiểm tra trên vòng tay.")
      pumpBand()
    } catch (e) {
      dialogNote(e.message)
    }
  }
  $("arrowOnly").checked = arrowOnly()
  $("arrowOnly").onchange = async () => {
    const value = $("arrowOnly").checked ? "1" : "0"
    preferences.setItem("arrowOnly", value)
    try {
      if (ios) await call("preferences", { key: "arrowOnly", value })
      await call("display", { arrowOnly: arrowOnly() })
      pumpBand()
    } catch (e) {
      dialogNote(e.message)
    }
  }
  $("relayHelp").hidden = !ios
  $("relayHelp").onclick = () => {
    $("guide").close()
    leave()
    openBand()
    $("relay").focus()
  }
  $("relay").onchange = async () => {
    try {
      relay = (await call("relay", { enabled: $("relay").checked })).enabled
      update(
        "idle",
        relay ? "Hãy mở Mi Fitness và bật chuyển tiếp thông báo BandNav." : "Đã tắt chuyển tiếp.",
      )
    } catch (e) {
      $("relay").checked = relay
      dialogNote(e.message)
    }
  }
  if (!ios && available) {
    const el = document.createElement("input")
    el.id = "webCert"
    el.placeholder = "Chứng chỉ BandNav · 40 ký tự hex"
    el.className = "manual"
    el.maxLength = 40
    el.setAttribute("aria-label", "Chứng chỉ BandNav")
    $("connectBtn").before(el)
  }
  listen("devices", (v) => {
    if (!$("welcome").hidden) choose(v.devices, v.error, v.modelHint)
  })
  listen("status", (v) => {
    update(v.state, v.text)
    if ($("bandDialog").open === false && ["error", "lost"].includes(v.state)) toast(v.text)
  })
  listen("progress", (v) => {
    $("progress").value = v.percent
    update("installing", "Đang cài lên Band · " + v.percent + "%")
  })
  listen("display", receipt)
  if (ios) {
    try {
      const info = await call("bootstrap")
      direct = info.direct !== false
      if (!direct) {
        $("manualBtn").hidden = true
        $("platformHelp").textContent =
          "Bản cài này dùng thông báo Mi Fitness và không cần khóa ghép đôi."
        $("setupDescription").textContent =
          "Chọn thư mục Mi Fitness để nhận diện vòng tay, hoặc bỏ qua rồi bật báo rẽ trong mục Vòng tay."
      }
      if (info.device) {
        selected = info.device
        $("deviceName").textContent = selected.name
      }
      relay = info.relay
      if (info.prefs)
        for (const [key, value] of Object.entries(info.prefs)) preferences.setItem(key, value)
      if (direct && arrowOnly()) await call("display", { arrowOnly: true })
      $("arrowOnly").checked = arrowOnly()
      if (info.onboarded || relay || selected) {
        leave()
        if (info.link) update(info.link.state, info.link.text)
        else if (selected && !relay && direct) await connect()
      }
    } catch (e) {
      $("setupNote").textContent = e.message
    }
  } else if (preferences.getItem("onboarded")) leave()
  controls()
}
function confirmInstall() {
  return window.confirm(
    "Cài gói BandNav đi kèm lên vòng tay đã xác nhận? Giữ vòng tay gần iPhone đến khi hoàn tất.",
  )
}
