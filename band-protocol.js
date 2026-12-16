// band-protocol.js
// Port sang JavaScript (ES module, chạy trong trình duyệt) của giao thức Xiaomi Wear
// mà G Navigation 2.7 dùng để nói chuyện với Mi Band / Redmi Watch.
//
// Nguồn: reverse từ com.gnavigation.mobile 2.7, đối chiếu với scripts/xiaomi_proto.py.
//   - Khung L1            : defpackage/no8.java
//   - protobuf writer cf8 : defpackage/cf8 (varint + length-delimited)
//   - bắt tay + KDF       : defpackage/yi9.java, defpackage/wg9.java, defpackage/fc9.java
//   - AES-CCM (M=4)       : defpackage/nz0.java, defpackage/wg9.java
//   - app-message (20/8)  : defpackage/gj7.java  (b)
//
// Crypto dựng trên WebCrypto. WebCrypto không có AES-CCM và không có AES-ECB thô,
// nên ta lấy ECB một block bằng mẹo: E_k(X) = AES-CTR(key=k, counter=X).encrypt(16 byte 0).
// Từ đó dựng CBC-MAC và CTR đúng như nz0.java. Xem aesEcbBlock() bên dưới.

const subtle = globalThis.crypto.subtle;

// ----------------------------------------------------------------------------
// Tiện ích byte
// ----------------------------------------------------------------------------
export const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");
export const fromHex = (s) => new Uint8Array(s.match(/.{1,2}/g).map((h) => parseInt(h, 16)));
export const concat = (...arrs) => {
  const total = arrs.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
};
const u16le = (n) => new Uint8Array([n & 0xff, (n >>> 8) & 0xff]);
const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

// ----------------------------------------------------------------------------
// L1 frame  (no8.java)
//   A5 A5 | type(4 bit) | seq | len u16le | crc16 u16le | payload
//   type: 1=ACK, 2=session config, 3=data
// ----------------------------------------------------------------------------
export const L1_MAGIC = new Uint8Array([0xa5, 0xa5]);

export function crc16Arc(data) {
  // no8.j : CRC-16/ARC, poly 0xA001 (reflected), init 0.
  let crc = 0;
  for (const b of data) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc & 0xffff;
}

export function l1Encode(payload, type, seq) {
  // no8.m
  if (type < 0 || type >= 16 || seq < 0 || seq >= 256 || payload.length > 64512)
    throw new Error("XIAOMI_L1_HEADER_INVALID");
  const crc = crc16Arc(payload);
  return concat(L1_MAGIC, new Uint8Array([type, seq]), u16le(payload.length), u16le(crc), payload);
}

export function l1Decode(frame) {
  // no8.l -> {payload, type, seq}
  if (frame.length < 8 || frame[0] !== 0xa5 || frame[1] !== 0xa5) throw new Error("XIAOMI_L1_MAGIC_INVALID");
  const type = frame[2] & 0x0f;
  const seq = frame[3];
  const len = frame[4] | (frame[5] << 8);
  const crc = frame[6] | (frame[7] << 8);
  if (len > 64512 || frame.length !== len + 8) throw new Error("XIAOMI_L1_LENGTH_INVALID");
  const payload = frame.slice(8);
  if (crc16Arc(payload) !== crc) throw new Error("XIAOMI_L1_CRC_INVALID");
  return { payload, type, seq };
}

export const l1Data = (seq, channel, opcode, body) =>
  l1Encode(concat(new Uint8Array([channel, opcode]), body), 3, seq); // no8.k
export const l1Ack = (seq) => l1Encode(new Uint8Array(0), 1, seq);   // co1 / vn9
export const l1SessionConfig = () =>                                 // no8.C
  l1Encode(new Uint8Array([1,1,3,0,1,0,0,2,2,0,0,0xfc,3,2,0,32,0,4,2,0,16,39]), 2, 0);

// ----------------------------------------------------------------------------
// protobuf writer  (cf8)
// ----------------------------------------------------------------------------
function varint(n) {
  // chấp nhận number hoặc bigint; giá trị ở đây luôn nhỏ
  let v = BigInt(n) & ((1n << 64n) - 1n);
  const out = [];
  do { let b = Number(v & 0x7fn); v >>= 7n; out.push(b | (v ? 0x80 : 0)); } while (v);
  return new Uint8Array(out);
}
export const pbVarint = (field, value) => concat(varint(field << 3), varint(value));          // cf8.f
export const pbBytes = (field, value) => concat(varint((field << 3) | 2), varint(value.length), value); // cf8.a / cf8.d
export const pbString = (field, s) => pbBytes(field, new TextEncoder().encode(s));

// Command{1:type, 2:subtype, <field>:inner}
export const command = (type, subtype, field, inner) =>
  concat(pbVarint(1, type), pbVarint(2, subtype), pbBytes(field, inner));

// ----------------------------------------------------------------------------
// AES primitives trên WebCrypto
// ----------------------------------------------------------------------------
async function importAes(keyBytes) {
  return subtle.importKey("raw", keyBytes, "AES-CTR", false, ["encrypt"]);
}
async function aesEcbBlock(key, block16) {
  // E_k(block) = AES-CTR(counter=block).encrypt(0^16). counter 16 byte, length 128 bit.
  const ks = new Uint8Array(await subtle.encrypt(
    { name: "AES-CTR", counter: block16, length: 128 }, key, new Uint8Array(16)));
  return ks; // 16 byte = E_k(block)
}

// ----------------------------------------------------------------------------
// AES-CCM, M=4 (tag 4 byte), không AAD  (nz0.java / wg9.java)
//   B0 = [(L-1)|8] || nonce || len(pt) big-endian (L byte),  L = 15 - nonce.length
//   mac = CBC-MAC(B0, block_i)   (chuỗi ECB có XOR)
//   S_j = E_k(ctr_j),  ctr_j = [L-1] || nonce || j (L byte BE)
//   ct  = pt XOR S_1.. ; tag = (mac XOR S_0)[0:4]
// ----------------------------------------------------------------------------
function ccmB0(nonce, ptLen) {
  const L = 15 - nonce.length;
  const b0 = new Uint8Array(16);
  b0[0] = (L - 1) | 8;
  b0.set(nonce, 1);
  for (let i = 0; i < L; i++) b0[15 - i] = (ptLen >>> (8 * i)) & 0xff;
  return { b0, L };
}
function ccmCtr(nonce, L, j) {
  const c = new Uint8Array(16);
  c[0] = L - 1;
  c.set(nonce, 1);
  for (let i = 0; i < L; i++) c[15 - i] = (j >>> (8 * i)) & 0xff;
  return c;
}
const xor = (a, b, n = Math.min(a.length, b.length)) => {
  const o = new Uint8Array(n);
  for (let i = 0; i < n; i++) o[i] = a[i] ^ b[i];
  return o;
};

export async function ccmEncrypt(keyBytes, nonce, plaintext) {
  const key = await importAes(keyBytes);
  const { b0, L } = ccmB0(nonce, plaintext.length);
  // CBC-MAC
  let mac = await aesEcbBlock(key, b0);
  for (let i = 0; i < plaintext.length; i += 16) {
    const blk = new Uint8Array(16);
    blk.set(plaintext.slice(i, i + 16));
    mac = await aesEcbBlock(key, xor(blk, mac, 16));
  }
  // CTR
  const s0 = await aesEcbBlock(key, ccmCtr(nonce, L, 0));
  const ct = new Uint8Array(plaintext.length);
  for (let i = 0, j = 1; i < plaintext.length; i += 16, j++) {
    const ks = await aesEcbBlock(key, ccmCtr(nonce, L, j));
    const n = Math.min(16, plaintext.length - i);
    for (let k = 0; k < n; k++) ct[i + k] = plaintext[i + k] ^ ks[k];
  }
  return concat(ct, xor(mac, s0, 4));
}

export async function ccmDecrypt(keyBytes, nonce, data) {
  if (data.length < 4) throw new Error("XIAOMI_CCM_TRUNCATED");
  const key = await importAes(keyBytes);
  const ctLen = data.length - 4;
  const { b0, L } = ccmB0(nonce, ctLen);
  const ct = data.slice(0, ctLen);
  const tag = data.slice(ctLen);
  // giải CTR
  const pt = new Uint8Array(ctLen);
  for (let i = 0, j = 1; i < ctLen; i += 16, j++) {
    const ks = await aesEcbBlock(key, ccmCtr(nonce, L, j));
    const n = Math.min(16, ctLen - i);
    for (let k = 0; k < n; k++) pt[i + k] = ct[i + k] ^ ks[k];
  }
  // tính lại MAC
  let mac = await aesEcbBlock(key, b0);
  for (let i = 0; i < ctLen; i += 16) {
    const blk = new Uint8Array(16);
    blk.set(pt.slice(i, i + 16));
    mac = await aesEcbBlock(key, xor(blk, mac, 16));
  }
  const s0 = await aesEcbBlock(key, ccmCtr(nonce, L, 0));
  const expect = xor(mac, s0, 4);
  for (let k = 0; k < 4; k++) if (expect[k] !== tag[k]) throw new Error("XIAOMI_CCM_TAG_INVALID");
  return pt;
}

// ----------------------------------------------------------------------------
// HMAC-SHA256
// ----------------------------------------------------------------------------
async function hmacSha256(keyBytes, msg) {
  const k = await subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await subtle.sign("HMAC", k, msg));
}

// ----------------------------------------------------------------------------
// Dẫn xuất khóa phiên  (wg9.b)
//   PRK = HMAC(key = phoneNonce||watchNonce, msg = authKey)
//   OKM = HKDF-expand(PRK, info="miwear-auth", 64)
// ----------------------------------------------------------------------------
const MIWEAR = new TextEncoder().encode("miwear-auth");

export async function deriveSessionKeys(authKey, phoneNonce, watchNonce) {
  if (authKey.length !== 16 || phoneNonce.length !== 16 || watchNonce.length !== 16)
    throw new Error("XIAOMI_AUTH_INPUT_INVALID");
  const prk = await hmacSha256(concat(phoneNonce, watchNonce), authKey);
  let okm = new Uint8Array(0), t = new Uint8Array(0), i = 1;
  while (okm.length < 64) {
    t = await hmacSha256(prk, concat(t, MIWEAR, new Uint8Array([i])));
    okm = concat(okm, t); i++;
  }
  okm = okm.slice(0, 64);
  return { decKey: okm.slice(0,16), encKey: okm.slice(16,32), decNonce: okm.slice(32,36), encNonce: okm.slice(36,40) };
}

// wg9.e : nonce4 || 00000000 || counter u32le  -> 12 byte
export function packetNonce(counter, nonce4) {
  const n = new Uint8Array(12);
  n.set(nonce4, 0);
  n[8] = counter & 0xff; n[9] = (counter >>> 8) & 0xff; n[10] = (counter >>> 16) & 0xff; n[11] = (counter >>> 24) & 0xff;
  return n;
}

// parse hex authKey 32 ký tự (ec9.a)
export function parseAuthKey(s) {
  const t = s.trim().replace(/^0[xX]/, "").replace(/\s+/g, "");
  if (!/^[0-9a-fA-F]{32}$/.test(t)) throw new Error("XIAOMI_AUTH_KEY_INVALID");
  return fromHex(t);
}

// ----------------------------------------------------------------------------
// Khối bắt tay  (yi9.java)
// ----------------------------------------------------------------------------
export function authStep1(phoneNonce) {
  // Command{1,26}{3:{30:{1:phoneNonce}}}
  return command(1, 26, 3, pbBytes(30, pbBytes(1, phoneNonce)));
}

export async function authStep3(keys, phoneNonce, watchNonce, model, sdk, capability) {
  // deviceInfo = {1:0, 2:fixed32(float sdk), 3:model, 4:capability, 5:"CN"}
  const sdkBuf = new Uint8Array(4);
  new DataView(sdkBuf.buffer).setFloat32(0, sdk, true);
  let info = concat(pbVarint(1, 0), concat(varint((2 << 3) | 5), sdkBuf));
  if (model) info = concat(info, pbString(3, model));
  if (capability) info = concat(info, pbVarint(4, capability));
  info = concat(info, pbString(5, "CN"));
  const enc = await ccmEncrypt(keys.encKey, packetNonce(0, keys.encNonce), info);
  const proof = await hmacSha256(keys.encKey, concat(phoneNonce, watchNonce));
  return command(1, 27, 3, pbBytes(32, concat(pbBytes(1, proof), pbBytes(2, enc))));
}

export async function verifyWatchProof(keys, phoneNonce, watchNonce, watchHmac) {
  const expect = await hmacSha256(keys.decKey, concat(watchNonce, phoneNonce));
  if (expect.length !== watchHmac.length) return false;
  let ok = 0;
  for (let i = 0; i < expect.length; i++) ok |= expect[i] ^ watchHmac[i];
  return ok === 0;
}

// ----------------------------------------------------------------------------
// Gói dữ liệu đã xác thực  (fc9.a / fc9.b)
// ----------------------------------------------------------------------------
export const encryptOutgoing = async (keys, counter, plaintext) =>
  concat(u16le(counter), await ccmEncrypt(keys.encKey, packetNonce(counter, keys.encNonce), plaintext));

export async function decryptIncoming(keys, data) {
  if (data.length > 6) {
    const ctr = data[0] | (data[1] << 8);
    try { return await ccmDecrypt(keys.decKey, packetNonce(ctr, keys.decNonce), data.slice(2)); } catch {}
  }
  return ccmDecrypt(keys.decKey, packetNonce(0, keys.decNonce), data);
}

// ----------------------------------------------------------------------------
// Tin nhắn tới app (RPK) trên đồng hồ  (gj7.b)
//   Command{20,8}{22:{9:{1:{1:pkg, 2:certSha1}, 2:content}}}
//   content: JSON ProtocolMessage (UTF-8), <= 16384 byte
// ----------------------------------------------------------------------------
export function appMessage(phonePkg, certSha1, contentBytes) {
  if (contentBytes.length > 16384) throw new Error("XIAOMI_APP_MESSAGE_TOO_LARGE");
  const basic = concat(pbString(1, phonePkg), pbBytes(2, certSha1));
  const inner9 = concat(pbBytes(1, basic), pbBytes(2, contentBytes));
  return command(20, 8, 22, pbBytes(9, inner9));
}

// ProtocolMessage envelope (core/model/ProtocolMessage + NavigationPayload)
let _seq = 0;
export function buildNavigationMessage(payload, sessionId, connectionEpoch) {
  const msg = {
    v: 1,
    messageId: globalThis.crypto.randomUUID(),
    messageType: "NAVIGATION_UPDATE",
    sessionId,
    sequence: _seq++,
    sentAt: Date.now(),
    connectionEpoch,
    payload,
  };
  return new TextEncoder().encode(JSON.stringify(msg));
}

// ----------------------------------------------------------------------------
// Mã hóa phiên trên BLE V2 / SPP  (fc9.c gửi đi, ri9 nhận về)
//   gửi : AES-CTR(key = encKey, IV = encKey)
//   nhận: AES-CTR(key = decKey, IV = decKey)
// IV cố định = key, không có counter theo gói (đúng như code gốc).
// Java "AES/CTR/NoPadding" tăng cả block 128 bit như số big-endian -> length: 128.
// ----------------------------------------------------------------------------
export async function ctrSessionCrypt(keyBytes, data) {
  const key = await subtle.importKey("raw", keyBytes, "AES-CTR", false, ["encrypt"]);
  return new Uint8Array(await subtle.encrypt({ name: "AES-CTR", counter: keyBytes, length: 128 }, key, data));
}

// ----------------------------------------------------------------------------
// protobuf reader tối giản (đủ để đọc Command trả về từ band)
//   pbDecode(bytes) -> Map<field, Array<value>>, value: BigInt (varint) | Uint8Array (bytes) | Uint8Array(4/8) (fixed)
// ----------------------------------------------------------------------------
export function pbDecode(buf) {
  const out = new Map();
  let i = 0;
  const readVarint = () => {
    let shift = 0n, result = 0n;
    for (;;) {
      if (i >= buf.length) throw new Error("XIAOMI_PROTO_TRUNCATED");
      const b = buf[i++];
      result |= BigInt(b & 0x7f) << shift;
      if (!(b & 0x80)) return result;
      shift += 7n;
      if (shift > 63n) throw new Error("XIAOMI_PROTO_VARINT_INVALID");
    }
  };
  while (i < buf.length) {
    const tag = Number(readVarint());
    const field = tag >>> 3, wire = tag & 7;
    let val;
    if (wire === 0) val = readVarint();
    else if (wire === 2) {
      const len = Number(readVarint());
      if (i + len > buf.length) throw new Error("XIAOMI_PROTO_LENGTH_INVALID");
      val = buf.slice(i, i + len); i += len;
    } else if (wire === 5) { val = buf.slice(i, i + 4); i += 4; }
    else if (wire === 1) { val = buf.slice(i, i + 8); i += 8; }
    else throw new Error("XIAOMI_PROTO_WIRE_UNSUPPORTED_" + wire);
    if (!out.has(field)) out.set(field, []);
    out.get(field).push(val);
  }
  return out;
}
export const pbFirst = (m, f) => (m.has(f) ? m.get(f)[0] : undefined);

// Đọc Command{1:type, 2:subtype, 3:...} -> {type, subtype, fields}
export function parseCommand(bytes) {
  const m = pbDecode(bytes);
  const type = pbFirst(m, 1), subtype = pbFirst(m, 2);
  return { type: type === undefined ? -1 : Number(type), subtype: subtype === undefined ? -1 : Number(subtype), fields: m };
}

// Phản hồi bước 2 của bắt tay: Command{1,26}{3:{31:{1:watchNonce, 2:watchHmac}}}
export function parseWatchNonce(cmd) {
  if (cmd.type !== 1 || cmd.subtype !== 26) return null;
  const f3 = pbFirst(cmd.fields, 3); if (!f3) return null;
  const f31 = pbFirst(pbDecode(f3), 31); if (!f31) return null;
  const n = pbDecode(f31);
  const nonce = pbFirst(n, 1), hmac = pbFirst(n, 2);
  if (!(nonce instanceof Uint8Array) || nonce.length !== 16) throw new Error("XIAOMI_WATCH_NONCE_INVALID");
  if (!(hmac instanceof Uint8Array) || hmac.length !== 32) throw new Error("XIAOMI_WATCH_NONCE_INVALID");
  return { watchNonce: nonce, watchHmac: hmac };
}

// Phản hồi bước 4: Command{1,27}{3:{33:{1:1}}}
export function isAuthAccepted(cmd) {
  if (cmd.type !== 1 || cmd.subtype !== 27) return false;
  const f3 = pbFirst(cmd.fields, 3); if (!f3) return false;
  const f33 = pbFirst(pbDecode(f3), 33); if (!f33) return false;
  return pbFirst(pbDecode(f33), 1) === 1n;
}

export { randomBytes };
