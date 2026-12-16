// maneuver-icons.js — vẽ mũi tên chỉ hướng (SVG) từ khóa maneuver (64 khóa của assets/gnav-watch-maneuvers.json).
// Hình tự vẽ bằng hình học, không dùng ảnh của G Navigation.

// Góc rẽ (độ, dương = phải) theo hậu tố
const ANGLE = { straight: 0, slight_right: 45, normal_right: 90, sharp_right: 135, slight_left: -45, normal_left: -90, sharp_left: -135 };

function parse(key) {
  const k = key.replace(/^maneuver_/, "");
  if (k === "depart") return { kind: "depart" };
  if (k.startsWith("destination")) return { kind: "destination", side: k.endsWith("left") ? -1 : k.endsWith("right") ? 1 : 0 };
  if (k.startsWith("roundabout")) {
    const m = k.match(/_(straight|slight_right|normal_right|sharp_right|slight_left|normal_left|sharp_left|u_turn)$/);
    return { kind: "roundabout", exitAngle: m ? (m[1] === "u_turn" ? 180 : ANGLE[m[1]]) : null, exitOnly: k.startsWith("roundabout_exit") };
  }
  if (k.startsWith("u_turn") || k.endsWith("u_turn_left") || k.endsWith("u_turn_right")) return { kind: "uturn", side: k.endsWith("left") ? -1 : 1 };
  if (k === "straight" || k === "name_change") return { kind: "turn", angle: 0 };
  if (k.startsWith("merge")) return { kind: "merge", side: k.endsWith("left") ? -1 : k.endsWith("right") ? 1 : 0 };
  if (k.startsWith("keep") || k.startsWith("fork")) return { kind: "turn", angle: k.endsWith("left") ? -30 : 30 };
  const m = k.match(/(slight|normal|sharp|keep)_(left|right)$/);
  if (m) return { kind: "turn", angle: m[1] === "keep" ? (m[2] === "left" ? -30 : 30) : ANGLE[`${m[1]}_${m[2]}`] };
  return { kind: "turn", angle: 0 };
}

// Mũi tên: thân đi lên từ đáy tới tâm, rồi bẻ theo góc
function arrowPath(angle, cx = 50, cy = 52, stem = 30, arm = 30) {
  const a = (angle * Math.PI) / 180;
  const ex = cx + Math.sin(a) * arm, ey = cy - Math.cos(a) * arm;
  const head = (x, y, dirRad) => {
    const s = 13, w = 0.55;
    const l = [x - Math.sin(dirRad - w) * s, y + Math.cos(dirRad - w) * s];
    const r = [x - Math.sin(dirRad + w) * s, y + Math.cos(dirRad + w) * s];
    return `M${l[0].toFixed(1)},${l[1].toFixed(1)} L${x.toFixed(1)},${y.toFixed(1)} L${r[0].toFixed(1)},${r[1].toFixed(1)}`;
  };
  return { line: `M${cx},${cy + stem} L${cx},${cy} L${ex.toFixed(1)},${ey.toFixed(1)}`, head: head(ex, ey, a) };
}

export function maneuverSvg(key, color = "currentColor") {
  const p = parse(key);
  const S = (d, extra = "") => `<path d="${d}" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
  let body = "";
  if (p.kind === "turn") {
    const { line, head } = arrowPath(p.angle);
    body = S(line) + S(head);
  } else if (p.kind === "uturn") {
    const sx = p.side > 0 ? 36 : 64, ex = p.side > 0 ? 64 : 36;
    body = S(`M${sx},86 L${sx},40 A14,14 0 0 ${p.side > 0 ? 1 : 0} ${ex},40 L${ex},58`) + S(`M${ex - 11},48 L${ex},60 L${ex + 11},48`);
  } else if (p.kind === "merge") {
    const side = p.side || 1;
    body = S(`M50,88 L50,20`) + S(`M38,32 L50,18 L62,32`) + S(`M${50 + side * 28},88 Q${50 + side * 26},58 50,48`, 'opacity="0.55"');
  } else if (p.kind === "roundabout") {
    body = `<circle cx="50" cy="44" r="16" fill="none" stroke="${color}" stroke-width="8" opacity="0.55"/>` + S(`M50,90 L50,60`);
    const ang = p.exitAngle ?? 0;
    const a = (ang * Math.PI) / 180;
    const sx = 50 + Math.sin(a) * 16, sy = 44 - Math.cos(a) * 16;
    const ex = 50 + Math.sin(a) * 38, ey = 44 - Math.cos(a) * 38;
    body += S(`M${sx.toFixed(1)},${sy.toFixed(1)} L${ex.toFixed(1)},${ey.toFixed(1)}`);
    // đầu mũi tên tại lối ra
    const s = 12, w = 0.55;
    const l = [ex - Math.sin(a - w) * s, ey + Math.cos(a - w) * s], r = [ex - Math.sin(a + w) * s, ey + Math.cos(a + w) * s];
    body += S(`M${l[0].toFixed(1)},${l[1].toFixed(1)} L${ex.toFixed(1)},${ey.toFixed(1)} L${r[0].toFixed(1)},${r[1].toFixed(1)}`);
  } else if (p.kind === "destination") {
    const x = 50 + (p.side || 0) * 14;
    body = S(`M${x - 12},86 L${x - 12},18`) + `<path d="M${x - 12},20 L${x + 22},30 L${x - 12},42 Z" fill="${color}"/>`;
  } else if (p.kind === "depart") {
    body = `<circle cx="50" cy="72" r="10" fill="${color}"/>` + S(`M50,60 L50,22`) + S(`M38,34 L50,20 L62,34`);
  }
  return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
}
