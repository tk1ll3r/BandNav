// Vẽ mũi tên chỉ hướng lên canvas từ khóa maneuver (cùng hình học với app/web/maneuver-icons.js, hệ 0..100)
const ANGLE = { straight: 0, slight_right: 45, normal_right: 90, sharp_right: 135, slight_left: -45, normal_left: -90, sharp_left: -135 }

function parse(key) {
  const k = (key || '').replace(/^maneuver_/, '')
  if (k === 'depart') return { kind: 'depart' }
  if (k.indexOf('destination') === 0) return { kind: 'destination' }
  if (k.indexOf('roundabout') === 0) {
    const m = k.match(/_(straight|slight_right|normal_right|sharp_right|slight_left|normal_left|sharp_left|u_turn)$/)
    return { kind: 'roundabout', exitAngle: m ? (m[1] === 'u_turn' ? 180 : ANGLE[m[1]]) : 0 }
  }
  if (k.indexOf('u_turn') >= 0) return { kind: 'uturn', side: /left$/.test(k) ? -1 : 1 }
  if (k.indexOf('keep') === 0 || k.indexOf('fork') === 0) return { kind: 'turn', angle: /left$/.test(k) ? -30 : 30 }
  if (k.indexOf('merge') === 0) return { kind: 'turn', angle: /left$/.test(k) ? -20 : /right$/.test(k) ? 20 : 0 }
  const m = k.match(/(slight|normal|sharp)_(left|right)$/)
  if (m) return { kind: 'turn', angle: ANGLE[m[1] + '_' + m[2]] }
  return { kind: 'turn', angle: 0 }
}

export function drawManeuver(ctx, key, size) {
  const s = size / 100
  const P = (x, y) => [x * s, y * s]
  ctx.clearRect(0, 0, size, size)
  ctx.strokeStyle = '#FFFFFF'
  ctx.fillStyle = '#FFFFFF'
  ctx.lineWidth = 9 * s
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const line = (pts) => { ctx.beginPath(); ctx.moveTo(...P(pts[0][0], pts[0][1])); for (let i = 1; i < pts.length; i++) ctx.lineTo(...P(pts[i][0], pts[i][1])); ctx.stroke() }
  const head = (x, y, a) => {
    const h = 13, w = 0.55
    line([[x - Math.sin(a - w) * h, y + Math.cos(a - w) * h], [x, y], [x - Math.sin(a + w) * h, y + Math.cos(a + w) * h]])
  }
  const p = parse(key)
  if (p.kind === 'turn') {
    const a = p.angle * Math.PI / 180, ex = 50 + Math.sin(a) * 30, ey = 52 - Math.cos(a) * 30
    line([[50, 82], [50, 52], [ex, ey]]); head(ex, ey, a)
  } else if (p.kind === 'uturn') {
    const sx = p.side > 0 ? 36 : 64, ex = p.side > 0 ? 64 : 36
    line([[sx, 86], [sx, 40], [sx, 30], [ex, 30], [ex, 40], [ex, 58]]); head(ex, 60, Math.PI)
  } else if (p.kind === 'roundabout') {
    ctx.beginPath(); ctx.arc(50 * s, 44 * s, 16 * s, 0, Math.PI * 2); ctx.stroke()
    line([[50, 90], [50, 60]])
    const a = p.exitAngle * Math.PI / 180
    const ex = 50 + Math.sin(a) * 38, ey = 44 - Math.cos(a) * 38
    line([[50 + Math.sin(a) * 16, 44 - Math.cos(a) * 16], [ex, ey]]); head(ex, ey, a)
  } else if (p.kind === 'destination') {
    line([[38, 86], [38, 18]])
    ctx.beginPath(); ctx.moveTo(...P(38, 20)); ctx.lineTo(...P(72, 30)); ctx.lineTo(...P(38, 42)); ctx.closePath(); ctx.fill()
  } else {
    ctx.beginPath(); ctx.arc(50 * s, 72 * s, 10 * s, 0, Math.PI * 2); ctx.fill()
    line([[50, 60], [50, 22]]); head(50, 20, 0)
  }
}
