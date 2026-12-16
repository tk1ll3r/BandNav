// band-session.js
// Phiên nói chuyện với Mi Band qua BLE GATT, giao thức V2 (service FE95, ghi 0x5F, notify 0x5E).
// Không phụ thuộc nền tảng: nhận một "transport" có write(bytes) và gọi onData(bytes).
//
// Dựng lại từ G Navigation 2.7:
//   - L1 reliable flow   : defpackage/qk9.java (seq, cửa sổ 4 khung, ACK tích lũy, đồng bộ lại seq)
//   - ghép khung từ notify: defpackage/cu6.java
//   - GATT V2 send        : defpackage/tj9.java  b() = kênh 1/opcode 1 (rõ), f() = kênh 1/opcode 2 (AES-CTR)
//   - nhận                : defpackage/nf9.java case 9, defpackage/ri9.java
//   - bắt tay             : defpackage/yi9.java
//   - app-message 20/8    : defpackage/gj7.java

import * as P from "./band-protocol.js";

const CHANNEL_PROTO = 1;   // kênh protobuf
const OP_PLAIN = 1;        // tk9.NONE
const OP_CTR = 2;          // tk9.CTR_SESSION_KEY

const WINDOW = 4;          // qk9.f: tối đa 4 khung đang chờ ACK
const MAX_RETRY = 4;       // qk9.a: nk9.d < 4
const ACK_TIMEOUT_MS = 3000;
const SESSION_TIMEOUT_MS = 12000;
const STEP_TIMEOUT_MS = 15000; // yi9: 15000 ms cho mỗi bước xác thực

// ---------------------------------------------------------------------------
// Ghép khung L1 từ luồng byte notify (cu6)
// ---------------------------------------------------------------------------
export class L1Reassembler {
  constructor() { this.buf = new Uint8Array(0); }
  push(chunk) {
    this.buf = P.concat(this.buf, chunk);
    const frames = [];
    for (;;) {
      // bỏ rác cho tới magic A5 A5
      let s = 0;
      while (s + 1 < this.buf.length && !(this.buf[s] === 0xa5 && this.buf[s + 1] === 0xa5)) s++;
      if (s > 0) this.buf = this.buf.slice(s);
      if (this.buf.length < 8) break;
      const len = this.buf[4] | (this.buf[5] << 8);
      if (len > 64512) { this.buf = this.buf.slice(2); continue; } // header hỏng, dò tiếp
      if (this.buf.length < len + 8) break;
      const frame = this.buf.slice(0, len + 8);
      this.buf = this.buf.slice(len + 8);
      try { frames.push(P.l1Decode(frame)); } catch { /* CRC sai: bỏ khung */ }
    }
    return frames;
  }
}

// ---------------------------------------------------------------------------
// L1 V2 reliable session (qk9)
// ---------------------------------------------------------------------------
export class L1Session {
  /**
   * @param transport { write(bytes): Promise, onData: (bytes)=>void }
   * @param onPacket  (pkt:{channel, opcode, body, seq}) => void   — gói data (type 3) đã ACK
   * @param log       (msg) => void
   */
  constructor(transport, onPacket, log = () => {}) {
    this.t = transport;
    this.onPacket = onPacket;
    this.log = log;
    this.rx = new L1Reassembler();
    this.nextSeq = 0;          // qk9.l
    this.inflight = [];        // qk9.j : {build(seq), seq, retries, resolve, reject, timer}
    this.queue = [];           // qk9.k
    this.ready = false;
    this._readyWaiter = null;
    this.closed = false;
    this.t.onData = (bytes) => this._onBytes(bytes);
  }

  // Gửi cấu hình phiên (type 2, seq 0) rồi chờ đồng hồ trả type 2 với body[0] == 2
  start() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("XIAOMI_L1_SESSION_TIMEOUT")), SESSION_TIMEOUT_MS);
      this._readyWaiter = () => { clearTimeout(timer); resolve(); };
      this.log("L1: gửi cấu hình phiên");
      this.t.write(P.l1SessionConfig()).catch((e) => { clearTimeout(timer); reject(e); });
    });
  }

  // Gửi một gói data (type 3) trên kênh/opcode, chờ ACK
  send(channel, opcode, body) {
    if (this.closed) return Promise.reject(new Error("XIAOMI_GATT_CLOSED"));
    return new Promise((resolve, reject) => {
      this.queue.push({ build: (seq) => P.l1Data(seq, channel, opcode, body), seq: -1, retries: 0, resolve, reject, timer: null });
      this._pump();
    });
  }

  close(err = new Error("XIAOMI_GATT_CLOSED")) {
    if (this.closed) return;
    this.closed = true;
    for (const f of [...this.inflight, ...this.queue]) { clearTimeout(f.timer); f.reject(err); }
    this.inflight = []; this.queue = [];
  }

  // qk9.f : đẩy khung từ hàng đợi vào cửa sổ
  _pump() {
    while (!this.closed && this.inflight.length < WINDOW && this.queue.length) {
      const f = this.queue.shift();
      f.seq = this.nextSeq;
      this.nextSeq = (this.nextSeq + 1) & 255;
      this.inflight.push(f);
      this._transmit(f);
    }
  }

  _transmit(f) {
    clearTimeout(f.timer);
    f.timer = setTimeout(() => this._onAckTimeout(), ACK_TIMEOUT_MS);
    this.t.write(f.build(f.seq)).catch((e) => this.close(e));
  }

  // qk9.a : gửi lại toàn bộ cửa sổ, tối đa MAX_RETRY lần
  _onAckTimeout() {
    const head = this.inflight[0];
    if (!head) return;
    if (head.retries >= MAX_RETRY) { this.close(new Error("XIAOMI_L1_ACK_TIMEOUT")); return; }
    head.retries++;
    this.log(`L1: gửi lại seq=${head.seq}, ${this.inflight.length} khung`);
    for (const f of this.inflight) this._transmit(f);
  }

  // qk9.b : ACK tích lũy n khung đầu
  _ackCount(n) {
    for (let i = 0; i < n; i++) { const f = this.inflight.shift(); clearTimeout(f.timer); f.resolve(); }
    this._pump();
  }

  // qk9.e : đồng hồ báo nó đang ở seq s -> đánh số lại các khung đang bay
  _resync(s) {
    const cur = this.inflight.length ? this.inflight[0].seq : this.nextSeq;
    if (s === cur || ((s - cur) & 255) >= 128) return;
    this.log(`L1: đồng hồ đang ở seq=${s}`);
    this.inflight.forEach((f, i) => { f.seq = (s + i) & 255; });
    this.nextSeq = (this.inflight.length + s) & 255;
    for (const f of this.inflight) this._transmit(f);
  }

  _onBytes(bytes) {
    for (const fr of this.rx.push(bytes)) this._onFrame(fr);
  }

  _onFrame({ payload, type, seq }) {
    if (!this.ready && type !== 2) return; // qk9: chỉ xử lý data sau khi phiên sẵn sàng
    if (type === 0) {
      // qk9.d : NAK / đồng hồ yêu cầu từ seq
      const idx = this.inflight.findIndex((f) => f.seq === seq);
      if (idx < 0) {
        const last = this.inflight[this.inflight.length - 1];
        if (!last || seq !== ((last.seq + 1) & 255)) this._resync(seq);
        else this._ackCount(this.inflight.length);
      } else {
        this._ackCount(idx);
        if (this.inflight.length) this._onAckTimeout();
      }
    } else if (type === 1) {
      // ACK cho seq
      const idx = this.inflight.findIndex((f) => f.seq === seq);
      if (idx >= 0) this._ackCount(idx + 1);
      else if (!this.inflight.length) this.nextSeq = (seq + 1) & 255;
    } else if (type === 2) {
      if (payload.length && payload[0] === 2 && !this.ready) {
        this.ready = true;
        this.log("L1: phiên sẵn sàng");
        this._readyWaiter?.();
      }
    } else if (type === 3) {
      // gói data: ACK ngay rồi giao lên trên
      this.t.write(P.l1Ack(seq)).catch(() => {});
      if (payload.length >= 2) {
        this.onPacket({ channel: payload[0] & 0x0f, opcode: payload[1], body: payload.slice(2), seq });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Phiên Xiaomi: bắt tay + gửi lệnh mã hóa + app-message
// ---------------------------------------------------------------------------
export class XiaomiBandSession {
  /**
   * @param transport  { write, onData, protocol: 'V1'|'V2' }
   * @param opts { authKey: Uint8Array(16), model, sdk, capability, log }
   */
  constructor(transport, opts) {
    this.transport = transport;
    this.authKey = opts.authKey;
    this.model = opts.model ?? "iPhone";
    this.sdk = opts.sdk ?? 34;
    this.capability = opts.capability ?? 1767; // oh9 mặc định
    this.log = opts.log ?? (() => {});
    this.keys = null;
    this.authenticated = false;
    this._waiters = [];          // [{match(cmd), resolve, reject, timer}]
    this.onCommand = null;       // lệnh không ai chờ (ví dụ tin từ RPK)
    if (transport.protocol && transport.protocol !== "V2")
      throw new Error("Band dùng BLE " + transport.protocol + ". Bản này mới hỗ trợ V2 (0x5E/0x5F).");
    this.l1 = new L1Session(transport, (pkt) => this._onPacket(pkt), this.log);
  }

  async connect() {
    await this.l1.start();
    await this._authenticate();
    // yi9: sau xác thực trên GATT gửi Command{2,2} để lấy thông tin đồng hồ
    try {
      const info = await this.request(P.concat(P.pbVarint(1, 2), P.pbVarint(2, 2)),
        (c) => c.type === 2 && c.subtype === 2, 6000);
      this.deviceInfo = info;
      this.log("Đã nhận thông tin đồng hồ (type=2, subtype=2)");
    } catch (e) {
      this.log("Không nhận được thông tin đồng hồ: " + e.message + " (vẫn tiếp tục)");
    }
  }

  async _authenticate() {
    const phoneNonce = P.randomBytes(16);              // fc9: SecureRandom 16 byte
    this.log("Xác thực bước 1: gửi nonce điện thoại");
    const step2 = this._waitFor((c) => c.type === 1 && c.subtype === 26, STEP_TIMEOUT_MS, "nonce đồng hồ (type=1, subtype=26)");
    await this.l1.send(CHANNEL_PROTO, OP_PLAIN, P.authStep1(phoneNonce));
    const w = P.parseWatchNonce(await step2);
    if (!w) throw new Error("XIAOMI_WATCH_NONCE_MISSING");

    this.log("Xác thực bước 2: đã nhận nonce, kiểm tra auth key");
    const keys = await P.deriveSessionKeys(this.authKey, phoneNonce, w.watchNonce);
    if (!(await P.verifyWatchProof(keys, phoneNonce, w.watchNonce, w.watchHmac)))
      throw new Error("XIAOMI_AUTH_KEY_REJECTED: auth key sai hoặc thuộc thiết bị khác");
    this.keys = keys;

    this.log(`Xác thực bước 3: gửi bằng chứng + thông tin máy (vùng=CN, capability=${this.capability})`);
    const step4 = this._waitFor((c) => c.type === 1 && c.subtype === 27, STEP_TIMEOUT_MS, "xác nhận xác thực (type=1, subtype=27)");
    await this.l1.send(CHANNEL_PROTO, OP_PLAIN,
      await P.authStep3(keys, phoneNonce, w.watchNonce, this.model, this.sdk, this.capability));
    if (!P.isAuthAccepted(await step4)) throw new Error("XIAOMI_AUTH_FINAL_REJECTED");

    this.authenticated = true;
    this.log("Xác thực: thành công");
  }

  // Gửi một Command đã mã hóa (tj9.f: kênh 1, opcode 2, AES-CTR encKey)
  async sendEncrypted(commandBytes) {
    if (!this.authenticated) throw new Error("XIAOMI_SESSION_NOT_AUTHENTICATED");
    await this.l1.send(CHANNEL_PROTO, OP_CTR, await P.ctrSessionCrypt(this.keys.encKey, commandBytes));
  }

  // Gửi rồi chờ phản hồi khớp điều kiện
  async request(commandBytes, match, timeoutMs = 6000) {
    const wait = this._waitFor(match, timeoutMs, "phản hồi");
    await this.sendEncrypted(commandBytes);
    return wait;
  }

  // Gửi JSON tới RPK trên band (gj7.b + yi9.w). Giới hạn 16384 byte.
  async sendToWatchApp(phonePkg, certSha1, json) {
    const content = new TextEncoder().encode(typeof json === "string" ? json : JSON.stringify(json));
    await this.sendEncrypted(P.appMessage(phonePkg, certSha1, content));
  }

  close() { this.l1.close(); for (const w of this._waiters) { clearTimeout(w.timer); w.reject(new Error("XIAOMI_GATT_CLOSED")); } this._waiters = []; }

  _waitFor(match, timeoutMs, label) {
    return new Promise((resolve, reject) => {
      const w = { match, resolve, reject, timer: null };
      w.timer = setTimeout(() => { this._waiters = this._waiters.filter((x) => x !== w); reject(new Error("Hết thời gian chờ " + label)); }, timeoutMs);
      this._waiters.push(w);
    });
  }

  async _onPacket({ channel, opcode, body }) {
    if (channel !== CHANNEL_PROTO) return;
    let plain;
    try {
      if (opcode === OP_PLAIN) plain = body;
      else if (opcode === OP_CTR) {
        if (!this.keys) throw new Error("XIAOMI_AUTH_KEYS_UNAVAILABLE");
        plain = await P.ctrSessionCrypt(this.keys.decKey, body); // ri9: AES-CTR(decKey, IV=decKey)
      } else return;
    } catch (e) { this.log("Protocol RX: giải mã lỗi " + e.message); return; }
    let cmd;
    try { cmd = P.parseCommand(plain); } catch (e) { this.log("Protocol RX: protobuf lỗi " + e.message); return; }
    const i = this._waiters.findIndex((w) => w.match(cmd));
    if (i >= 0) { const w = this._waiters.splice(i, 1)[0]; clearTimeout(w.timer); w.resolve(cmd); return; }
    this.onCommand?.(cmd, plain);
  }
}
