// transports.js — đường truyền byte tới band. Hai cài đặt cùng một giao diện:
//   { protocol: 'V1'|'V2', write(bytes): Promise, onData: (bytes)=>void, onDisconnect: ()=>void, disconnect() }
//
//  1) WebBluetoothTransport : Chrome Android / Chrome desktop (Web Bluetooth). iPhone Safari KHÔNG có Web Bluetooth.
//  2) NativeBridgeTransport : chạy trong vỏ iOS (app/ios), Swift + CoreBluetooth làm ống dẫn byte.
//
// Chọn V1/V2 giống hj9.c: có 0x51+0x52 -> V1; ngược lại có 0x5E+0x5F -> V2 (ghi 0x5F, notify 0x5E).

export const FE95 = 0xfe95;
const uuid16 = (n) => `0000${n.toString(16).padStart(4, "0")}-0000-1000-8000-00805f9b34fb`;
export const CH = { c51: uuid16(0x51), c52: uuid16(0x52), c5e: uuid16(0x5e), c5f: uuid16(0x5f) };

export const hasWebBluetooth = () => typeof navigator !== "undefined" && !!navigator.bluetooth;
export const hasNativeBridge = () => typeof window !== "undefined" && !!window.webkit?.messageHandlers?.gband;

const b64 = {
  enc: (u8) => btoa(String.fromCharCode(...u8)),
  dec: (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
};

// ---------------------------------------------------------------------------
export class WebBluetoothTransport {
  constructor(log = () => {}) { this.log = log; this.onData = null; this.onDisconnect = null; this.chunk = 244; }

  async connect() {
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [FE95] }, { namePrefix: "Xiaomi" }, { namePrefix: "Redmi" }],
      optionalServices: [FE95],
    });
    this.device.addEventListener("gattserverdisconnected", () => this.onDisconnect?.());
    this.log("Đang kết nối " + (this.device.name || "band"));
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(FE95);
    const get = async (u) => { try { return await svc.getCharacteristic(u); } catch { return null; } };
    const [c51, c52] = [await get(CH.c51), await get(CH.c52)];
    if (c51 && c52) {
      this.protocol = "V1";
      this.log("FE95: tìm thấy V1 read/write");
      return; // V1 chưa hỗ trợ (session sẽ báo lỗi rõ)
    }
    const [c5e, c5f] = [await get(CH.c5e), await get(CH.c5f)];
    if (!c5e || !c5f) throw new Error("XIAOMI_GATT_CHARACTERISTIC_MISSING: không thấy 0x5E/0x5F");
    this.protocol = "V2";
    this.log("FE95: tìm thấy V2 read/write");
    this.tx = c5f;
    await c5e.startNotifications();
    c5e.addEventListener("characteristicvaluechanged", (e) => {
      const v = e.target.value;
      this.onData?.(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice());
    });
  }

  // hj9.h: có thuộc tính WRITE -> ghi có phản hồi, không thì ghi không phản hồi. Chia theo MTU (tj9.n).
  async write(bytes) {
    const withResp = this.tx.properties.write;
    for (let i = 0; i < bytes.length; ) {
      const part = bytes.slice(i, i + this.chunk);
      try {
        if (withResp) await this.tx.writeValueWithResponse(part);
        else await this.tx.writeValueWithoutResponse(part);
        i += part.length;
      } catch (e) {
        if (this.chunk > 20) { this.chunk = 20; this.log("Giảm cỡ gói BLE xuống 20 byte"); continue; } // MTU nhỏ
        throw e;
      }
    }
  }

  disconnect() { try { this.device?.gatt?.disconnect(); } catch {} }
}

// ---------------------------------------------------------------------------
// Vỏ iOS gọi vào: window.__gbandNative.onEvent({type, ...})
//   type 'connected'   {protocol:'V1'|'V2', mtu, name}
//   type 'data'        {data: base64}      (notify từ 0x5E)
//   type 'disconnected'{reason}
//   type 'error'       {message}
//   type 'written'     {id} / 'writeError' {id, message}
// JS gửi xuống: webkit.messageHandlers.gband.postMessage({op:'connect'} | {op:'write', id, data} | {op:'disconnect'})
export class NativeBridgeTransport {
  constructor(log = () => {}) {
    this.log = log; this.onData = null; this.onDisconnect = null;
    this._pending = new Map(); this._id = 0; this._connectWaiter = null;
    window.__gbandNative = { onEvent: (ev) => this._onEvent(ev) };
  }
  _post(msg) { window.webkit.messageHandlers.gband.postMessage(msg); }

  connect() {
    return new Promise((resolve, reject) => {
      this._connectWaiter = { resolve, reject };
      this._post({ op: "connect" });
    });
  }

  write(bytes) {
    const id = ++this._id;
    return new Promise((resolve, reject) => {
      this._pending.set(id, { resolve, reject });
      this._post({ op: "write", id, data: b64.enc(bytes) }); // native tự chia theo MTU
    });
  }

  disconnect() { this._post({ op: "disconnect" }); }

  _onEvent(ev) {
    switch (ev.type) {
      case "connected":
        this.protocol = ev.protocol;
        this.log(`iOS: đã nối ${ev.name || "band"} (${ev.protocol}, MTU ${ev.mtu})`);
        this._connectWaiter?.resolve(); this._connectWaiter = null; break;
      case "data": this.onData?.(b64.dec(ev.data)); break;
      case "written": this._pending.get(ev.id)?.resolve(); this._pending.delete(ev.id); break;
      case "writeError": this._pending.get(ev.id)?.reject(new Error(ev.message)); this._pending.delete(ev.id); break;
      case "error":
        this.log("iOS: " + ev.message);
        this._connectWaiter?.reject(new Error(ev.message)); this._connectWaiter = null; break;
      case "disconnected":
        for (const p of this._pending.values()) p.reject(new Error("XIAOMI_GATT_DISCONNECTED"));
        this._pending.clear();
        this.onDisconnect?.(); break;
      case "log": this.log("iOS: " + ev.message); break;
    }
  }
}

export function createTransport(log) {
  if (hasNativeBridge()) return new NativeBridgeTransport(log);
  if (hasWebBluetooth()) return new WebBluetoothTransport(log);
  return null;
}
