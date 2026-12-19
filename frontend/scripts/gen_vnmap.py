"""Sinh src/components/tree/vnMap.ts từ Natural Earth admin-1 1:10m (public domain).

Ranh giới dùng 34 tỉnh/thành sau sáp nhập (Nghị quyết 202/2025/QH15, từ 12/6/2025),
ghép từ 63 tỉnh cũ của Natural Earth.

Chạy (trong frontend/):
  uv run --no-project --with shapely python -I scripts/gen_vnmap.py ne_10m_admin_1_states_provinces.geojson src/components/tree/vnMap.ts
Tải file geojson tại github.com/nvkelso/natural-earth-vector (thư mục geojson/).
"""

import json
import math
import sys

from shapely.geometry import MultiPolygon, Polygon, box
from shapely.geometry import shape as to_shape
from shapely.ops import unary_union

src, out = sys.argv[1], sys.argv[2]
feats = [f for f in json.load(open(src))["features"] if f["properties"].get("adm0_a3") == "VNM"]
old = {f["properties"]["name"]: to_shape(f["geometry"]).buffer(0) for f in feats}

# Tỉnh mới ← các tỉnh cũ (tên theo Natural Earth, vài tên trong đó bị ghi sai vùng).
MERGE = {
    "Hà Nội": ["Ha Noi"],
    "Huế": ["Thừa Thiên - Huế"],
    "Lai Châu": ["Lai Chau"],
    "Điện Biên": ["Điện Biên"],
    "Sơn La": ["Son La"],
    "Lạng Sơn": ["Lạng Sơn"],
    "Quảng Ninh": ["Quảng Ninh"],
    "Thanh Hóa": ["Thanh Hóa"],
    "Nghệ An": ["Nghệ An"],
    "Hà Tĩnh": ["Ha Tinh"],
    "Cao Bằng": ["Cao Bằng"],
    "Tuyên Quang": ["Tuyên Quang", "Hà Giang"],
    "Lào Cai": ["Lào Cai", "Yên Bái"],
    "Thái Nguyên": ["Thái Nguyên", "Đông Bắc"],  # "Đông Bắc" = Bắc Kạn
    "Phú Thọ": ["Phú Thọ", "Vĩnh Phúc", "Hòa Bình"],
    "Bắc Ninh": ["Bắc Ninh", "Bắc Giang"],
    "Hưng Yên": ["Đồng Bằng Sông Hồng", "Thái Bình"],  # "Đồng Bằng Sông Hồng" = Hưng Yên
    "Hải Phòng": ["Hải Phòng", "Hải Dương"],
    "Ninh Bình": ["Ninh Bình", "Hà Nam", "Nam Định"],
    "Quảng Trị": ["Quảng Trị", "Quảng Bình"],
    "Đà Nẵng": ["Đà Nẵng", "Quàng Nam"],
    "Quảng Ngãi": ["Quảng Ngãi", "Kon Tum"],
    "Gia Lai": ["Gia Lai", "Bình Định"],
    "Đắk Lắk": ["Đắk Lắk", "Phú Yên"],
    "Khánh Hòa": ["Khánh Hòa", "Ninh Thuận"],
    "Lâm Đồng": ["Lâm Đồng", "Đắk Nông", "Bình Thuận"],
    "Đồng Nai": ["Đông Nam Bộ", "Bình Phước"],  # "Đông Nam Bộ" = Đồng Nai
    "TP Hồ Chí Minh": ["Hồ Chí Minh city", "Bình Dương", "Bà Rịa - Vũng Tàu"],
    "Tây Ninh": ["Tây Ninh", "Long An"],
    "Đồng Tháp": ["Ðong Tháp", "Tiền Giang"],
    "Vĩnh Long": ["Vĩnh Long", "Bến Tre", "Trà Vinh"],
    "Cần Thơ": ["Can Tho", "Sóc Trăng", "Hau Giang"],
    "An Giang": ["An Giang", "Kiên Giang"],
    "Cà Mau": ["Cà Mau", "Bạc Liêu"],
}
used = [n for v in MERGE.values() for n in v]
assert sorted(used) == sorted(old), set(old) ^ set(used)
assert len(MERGE) == 34
prov = {n: unary_union([old[o] for o in olds]).buffer(0) for n, olds in MERGE.items()}

COS = math.cos(math.radians(16))
HOME = (106.33, 20.94)  # TP Hải Dương cũ, nay thuộc TP Hải Phòng


def proj(lon0, lat1, k):
    return lambda lon, lat: ((lon - lon0) * k * COS, (lat1 - lat) * k)


def polys(g):
    return [g] if isinstance(g, Polygon) else [p for p in getattr(g, "geoms", []) if isinstance(p, Polygon)]


def ring_d(coords, P, prec):
    s, last = [], None
    for x, y in (P(*c) for c in coords):
        t = (round(x, prec), round(y, prec))
        if t != last:
            s.append(f"{t[0]:g} {t[1]:g}")
            last = t
    return "M" + " L".join(s) + "Z" if len(s) >= 3 else ""


def area_d(g, P, min_area=0.0, prec=1):
    return "".join(ring_d(p.exterior.coords, P, prec) for p in polys(g) if p.area >= min_area)


def line_d(g, P, prec=1, min_len=0.005):
    lines = [g] if g.geom_type == "LineString" else list(getattr(g, "geoms", []))
    out = []
    for ln in lines:
        if ln.geom_type != "LineString" or ln.length < min_len:
            continue
        out.append("M" + " L".join(f"{round(x, prec):g} {round(y, prec):g}" for x, y in (P(*c) for c in ln.coords)))
    return "".join(out)


def r1(v):
    return round(v, 1)


# ---- Toàn quốc ----
LON0, LON1, LAT0, LAT1, K = 101.9, 115.6, 8.2, 23.6, 60
P = proj(LON0, LAT1, K)
country = unary_union(list(prov.values())).buffer(0)
outline = area_d(country.simplify(0.025), P, min_area=0.004)
inner = unary_union([g.boundary for g in prov.values()]).difference(country.boundary.buffer(0.01))
inner_d = line_d(inner.simplify(0.03), P, min_len=0.02)


def pts(lst):
    return [[r1(P(lo, la)[0]), r1(P(lo, la)[1])] for lo, la in lst]


hoang_sa = pts([(111.6, 16.55), (111.75, 16.45), (112.3, 16.85), (112.0, 16.95), (112.35, 16.6), (111.2, 15.8)])
truong_sa = pts([(114.35, 10.38), (114.0, 11.1), (114.28, 11.43), (113.85, 10.18), (114.9, 10.85), (114.45, 9.45), (115.1, 9.9), (112.9, 8.65), (114.65, 10.2)])
hx, hy = P(*HOME)

# ---- Hải Phòng mới và vùng lân cận ----
hp = prov["Hải Phòng"]
hp_main = unary_union([p for p in polys(hp) if p.area > 0.01])  # bỏ đảo xa (Bạch Long Vĩ)
minx, miny, maxx, maxy = hp_main.bounds
PAD = 0.55
bx0, by0, bx1, by1 = minx - PAD, miny - PAD, maxx + PAD, maxy + PAD
K2 = 1000 / ((bx1 - bx0) * COS)
P2 = proj(bx0, by1, K2)
frame = box(bx0, by0, bx1, by1)
inside = box(bx0 + 0.12, by0 + 0.08, bx1 - 0.12, by1 - 0.08)
lines2 = unary_union([g.boundary for n, g in prov.items() if n != "Hải Phòng"]).intersection(frame)
lines2 = lines2.difference(hp.boundary.buffer(0.003))
labels = []
for n, g in prov.items():
    if n == "Hải Phòng":
        continue
    part = g.intersection(inside)
    if part.is_empty or part.area < 0.02:
        continue
    # Đẩy nhãn ra xa Hải Phòng để các tên không túm tụm quanh tâm bản đồ.
    away = part.difference(hp_main.buffer(0.25))
    if not away.is_empty and away.area > 0.008:
        part = away
    big = max(polys(part), key=lambda p: p.area)
    lx, ly = P2(big.representative_point().x, big.representative_point().y)
    labels.append({"name": n, "x": round(lx), "y": round(ly)})
hd_old = old["Hải Dương"]
hp_rp = hp_main.difference(hd_old).representative_point()
hp_lx, hp_ly = P2(hp_rp.x, hp_rp.y)
tx, ty = P2(*HOME)

ts = f"""// Sinh tự động bằng scripts/gen_vnmap.py từ Natural Earth (admin-1, 1:10m, public domain) — đừng sửa tay.
// 34 tỉnh/thành sau sáp nhập 2025. Toạ độ đã chiếu sang khung SVG; geo() đổi kinh/vĩ độ sang toạ độ đó.

export type MapProj = {{ lon0: number; lat1: number; k: number }};
const COS = {COS!r};
export function geo(p: MapProj, lon: number, lat: number): [number, number] {{
  return [(lon - p.lon0) * p.k * COS, (p.lat1 - lat) * p.k];
}}

export const VN_MAP = {{
  proj: {{ lon0: {LON0}, lat1: {LAT1}, k: {K} }},
  w: {r1((LON1 - LON0) * K * COS)},
  h: {r1((LAT1 - LAT0) * K)},
  outline: {json.dumps(outline)},
  provinces: {json.dumps(inner_d)},
  target: {{ x: {r1(hx)}, y: {r1(hy)} }},
  hoangSa: {json.dumps(hoang_sa)},
  truongSa: {json.dumps(truong_sa)},
}} as const;

export const HP_MAP = {{
  proj: {{ lon0: {bx0!r}, lat1: {by1!r}, k: {K2!r} }},
  w: 1000,
  h: {r1((by1 - by0) * K2)},
  outline: {json.dumps(area_d(hp.simplify(0.002), P2, min_area=0.0005, prec=0))},
  oldHaiDuong: {json.dumps(area_d(hd_old.simplify(0.002), P2, prec=0))},
  neighbors: {json.dumps(line_d(lines2.simplify(0.003), P2, prec=0))},
  labels: {json.dumps(labels, ensure_ascii=False)},
  label: {{ x: {round(hp_lx)}, y: {round(hp_ly)} }},
  target: {{ x: {r1(tx)}, y: {r1(ty)} }},
}} as const;
"""
open(out, "w").write(ts)
print("labels", [lb["name"] for lb in labels], "frame", (round(bx0, 2), round(by0, 2), round(bx1, 2), round(by1, 2)))
