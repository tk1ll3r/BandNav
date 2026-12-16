export const $ = (id) => document.getElementById(id)
// file:// previews and private browsing may deny persistent storage.
const memory = new Map()
export const preferences = {
  getItem(key) {
    if (memory.has(key)) return memory.get(key)
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem(key, value) {
    memory.set(key, value)
    try {
      localStorage.setItem(key, value)
    } catch {}
  },
  removeItem(key) {
    memory.delete(key)
    try {
      localStorage.removeItem(key)
    } catch {}
  },
}
const paths = {
  search: "M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0",
  close: "M6 6l12 12M18 6 6 18",
  back: "M20 12H4m7-7-7 7 7 7",
  arrow: "M12 2l9 19-9-4-9 4z",
  forward: "M9 6l6 6-6 6",
  watch: "M6.5 10a5.5 5.5 0 1 1 11 0v4a5.5 5.5 0 1 1-11 0z M9 5V2h6v3M9 19v3h6v-3M12 9v3l1.5 1",
  folder: "M2 8V5a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM2 9h20",
  file: "M6 2h8l5 5v15H5V2h1m7 0v6h6m-10 5h6m-6 4h4",
  shield: "M12 2 4 5v6q0 7 8 11 8-4 8-11V5z M8 12l3 3 5-6",
  bluetooth: "M5 6l13 12-6 4V2l6 4L5 18",
  locate:
    "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M12 1v4m0 14v4M1 12h4m14 0h4m-5 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  bookmark: "M6 3h12v18l-6-4-6 4z",
  play: "M6 4v16l14-8z",
  bike: "M20 16a3 3 0 1 0-6 0 3 3 0 1 0 6 0M8 16a3 3 0 1 0-6 0 3 3 0 1 0 6 0M5 16l3-6h6l-4 6H5M4 10h4m9 6L14 5h-3m4 3h4",
  car: "M3 11l3-7h12l3 7v8H3zm0 0h18M6 19v2m12-2v2M6 15h2m8 0h2",
  route:
    "M7 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M22 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M7 18h9a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h9",
  pin: "M20 10q0 5-8 12-8-7-8-12a8 8 0 1 1 16 0m-5 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  history: "M3 11a9 9 0 1 1 1 6M3 5v6h6m3-4v5l3 2",
  mute: "M3 9v6h4l5 4V5L7 9zm13 0 6 6m0-6-6 6",
  volume: "M3 9v6h4l5 4V5L7 9zm13 0q3 3 0 6m3-9q6 6 0 12",
}
export function icon(el, key) {
  el.querySelector("svg")?.remove()
  el.insertAdjacentHTML(
    "afterbegin",
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.9"><path d="' +
      paths[key] +
      '"/></svg>',
  )
}
for (const el of document.querySelectorAll("[data-icon]")) icon(el, el.dataset.icon)
export function item(name, detail, key, click) {
  const el = document.createElement("button")
  el.className = "item"
  el.innerHTML =
    '<span class="round" data-icon></span><span><b></b><small></small></span><span data-icon></span>'
  icon(el.firstChild, key)
  icon(el.lastChild, "forward")
  el.querySelector("b").textContent = name
  el.querySelector("small").textContent = detail
  el.onclick = click
  return el
}
let timer
export function toast(text) {
  $("toast").textContent = text
  $("toast").hidden = false
  window.clearTimeout(timer)
  timer = window.setTimeout(() => ($("toast").hidden = true), 3700)
}
export const distance = (m) =>
  m >= 1000 ? (Math.round(m / 100) / 10).toLocaleString("vi-VN") + " km" : Math.round(m) + " m"
export const time = (ms) =>
  new Date(ms).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
export const duration = (s) => {
  const m = Math.max(1, Math.round(s / 60))
  return (m >= 60 ? Math.floor(m / 60) + " giờ " : "") + (m % 60 ? (m % 60) + " phút" : "")
}
