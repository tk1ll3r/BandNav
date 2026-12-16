// Illustrated practice streets in local coordinates. Never used for GPS navigation.
// Positions in this drawing correspond to the sample route at zoom 16.
const circuit = [
  [-111, -186],
  [-122, -138],
  [-135, -64],
  [-136, -23],
  [-123, 15],
  [-102, 80],
  [-83, 110],
  [-52, 146],
  [-27, 152],
  [54, 173],
  [99, 184],
  [126, 85],
  [142, 30],
  [148, -19],
  [134, -100],
  [125, -153],
  [36, -174],
  [-37, -182],
  [-111, -186],
]
const roads = [
  [
    [-670, -347],
    [-412, -307],
    [-239, -287],
    [88, -221],
    [196, -192],
    [587, -50],
  ],
  [
    [-629, -269],
    [-320, -220],
    [-111, -186],
  ],
  [
    [-709, -127],
    [-452, -120],
    [-310, -112],
    [-208, -101],
    [-131, -86],
  ],
  [
    [-426, -10],
    [-313, -14],
    [-222, -18],
    [-136, -23],
  ],
  [
    [-650, 85],
    [-400, 63],
    [-259, 62],
    [-109, 60],
  ],
  [
    [-540, 208],
    [-355, 163],
    [-215, 149],
    [-52, 146],
  ],
  [
    [-672, 283],
    [-377, 232],
    [-232, 214],
    [-100, 217],
    [94, 260],
    [259, 311],
    [632, 416],
  ],
  [
    [-526, 374],
    [-310, 298],
    [-158, 296],
    [-32, 313],
    [226, 402],
    [551, 501],
  ],
  [
    [-118, -562],
    [-102, -327],
    [-111, -186],
  ],
  [
    [-185, -542],
    [-175, -250],
    [-195, -140],
    [-215, 149],
    [-243, 540],
  ],
  [
    [-270, -636],
    [-239, -287],
    [-310, -112],
    [-305, 155],
    [-314, 636],
  ],
  [
    [-407, -665],
    [-412, -307],
    [-400, 63],
    [-355, 163],
    [-385, 561],
  ],
  [
    [-112, 147],
    [-138, 292],
    [-168, 605],
  ],
  [
    [-27, 152],
    [-52, 309],
    [-121, 615],
  ],
  [
    [99, 184],
    [10, 587],
  ],
  [
    [180, 31],
    [189, 200],
    [93, 599],
  ],
  [
    [32, -602],
    [53, -323],
    [36, -174],
  ],
  [
    [61, 175],
    [155, 199],
    [250, 232],
    [410, 270],
    [650, 305],
  ],
  [
    [125, -153],
    [180, -177],
    [221, -253],
    [261, -537],
  ],
  [
    [133, -104],
    [211, -78],
    [634, 27],
  ],
  [
    [148, -19],
    [249, 17],
    [554, 112],
  ],
  [
    [127, 82],
    [232, 122],
    [393, 187],
    [597, 252],
  ],
  [
    [325, -537],
    [272, -145],
    [230, 121],
    [189, 200],
    [248, 232],
    [350, 650],
  ],
  [
    [473, -488],
    [405, -115],
    [361, 106],
    [302, 244],
    [203, 570],
  ],
  [
    [584, -374],
    [456, 256],
    [392, 574],
  ],
]
const labels = [
  [-225, -211, -0.15, "Hàng Gai"],
  [-295, 64, 0, "Hàng Bông"],
  [-205, 0, -1.49, "Hàng Trống"],
  [-312, -109, 0.09, "Hàng Quạt"],
  [-123, 284, -1.4, "Bà Triệu"],
  [165, 267, 0.28, "Hai Bà Trưng"],
  [206, 110, -1.3, "Ngô Quyền"],
  [333, 152, 0.38, "Lý Thái Tổ"],
  [185, -86, 0.28, "Cầu Gỗ"],
  [-61, -257, 0.2, "Hàng Bạc"],
  [245, 359, 0.3, "Lý Thường Kiệt"],
  [65, 306, -1.34, "Hàng Bài"],
]
export function practiceStreets(ctx, c, k, bearing) {
  const angle = (bearing * Math.PI) / 180
  const trace = (pts) => {
    ctx.beginPath()
    ctx.moveTo(...pts[0])
    for (let i = 1; i < pts.length; i++) ctx.lineTo(...pts[i])
  }
  ctx.save()
  ctx.scale(k, k)
  ctx.lineCap = "round"
  ctx.lineJoin = "round"
  // Blocks behind the main streets and a few named green spaces.
  ctx.save()
  ctx.rotate(0.2)
  ctx.strokeStyle = c.road
  ctx.lineWidth = 4
  for (let i = -28; i <= 28; i++) {
    trace([
      [-1460, i * 42],
      [1460, i * 42 - 45],
    ])
    ctx.stroke()
    trace([
      [i * 53, -1090],
      [i * 53 + 64, 1090],
    ])
    ctx.stroke()
  }
  ctx.restore()
  const polygon = (p, color) => {
    trace(p)
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()
  }
  polygon(
    [
      [156, -5],
      [224, 14],
      [203, 87],
      [139, 68],
    ],
    c.park,
  )
  polygon(
    [
      [-330, 178],
      [-252, 169],
      [-263, 207],
      [-349, 224],
    ],
    c.park,
  )
  polygon(
    [
      [262, 246],
      [293, 250],
      [269, 304],
      [241, 299],
    ],
    c.park,
  )
  polygon(circuit, c.park)
  ctx.fillStyle = c.water
  ctx.beginPath()
  ctx.moveTo(-78, -159)
  ctx.bezierCurveTo(19, -175, 107, -129, 120, -69)
  ctx.bezierCurveTo(139, -19, 107, 68, 82, 121)
  ctx.bezierCurveTo(53, 171, -28, 144, -62, 104)
  ctx.bezierCurveTo(-104, 52, -134, -33, -78, -159)
  ctx.fill()
  ctx.fillStyle = c.park
  ctx.beginPath()
  ctx.ellipse(60, -90, 23, 12, -0.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(-12, 58, 10, 6, 0.3, 0, Math.PI * 2)
  ctx.fill()
  for (const border of [true, false]) {
    for (const street of [...roads, circuit]) {
      ctx.lineWidth = (street === circuit || street === roads[20] ? 14 : 8) + (border ? 2 : 0)
      ctx.strokeStyle = border ? c.outline : c.road
      trace(street)
      ctx.stroke()
    }
  }
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  const label = (x, y, rotation, name, font = "500 12px Arial") => {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(1 / k, 1 / k)
    ctx.rotate(rotation + (Math.cos(rotation - angle) < 0 ? Math.PI : 0))
    ctx.font = font
    ctx.fillStyle = c.text
    ctx.strokeStyle = c.road
    ctx.lineWidth = 3
    if (rotation !== angle) ctx.strokeText(name, 0, 0)
    ctx.fillText(name, 0, 0)
    ctx.restore()
  }
  label(0, -11, angle, "Hồ Gươm", "italic 15px Arial")
  if (k > 0.55) for (const l of labels) label(...l)
  if (k > 1.2) {
    label(69, -88, angle, "Đền Ngọc Sơn")
    label(-1, 76, angle, "Tháp Rùa")
    label(255, 254, angle, "Nhà hát Lớn")
  }
  ctx.restore()
}
