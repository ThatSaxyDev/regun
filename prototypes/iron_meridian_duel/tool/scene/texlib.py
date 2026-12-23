"""Procedural PBR texture bakery.

Everything is tileable and written as PNG without any third party library.
Each surface returns an albedo map, an ORM map (glTF packs occlusion in R,
roughness in G, metalness in B) and a tangent space normal map derived from the
height field that generated the seams, rivets and grit.
"""

import math
import os
import struct
import zlib

CACHE = {}


# --------------------------------------------------------------------- png out
def png(width, height, rows, alpha=False):
    channels = 4 if alpha else 3
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        raw.extend(rows[y])
    def chunk(tag, data):
        out = bytearray()
        out.extend(struct.pack('>I', len(data)))
        out.extend(tag)
        out.extend(data)
        out.extend(struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff))
        return out
    header = bytearray()
    header.extend(struct.pack('>IIBBBBB', width, height, 8, 6 if alpha else 2,
                              0, 0, 0))
    out = bytearray(b'\x89PNG\r\n\x1a\n')
    out.extend(chunk(b'IHDR', bytes(header)))
    out.extend(chunk(b'IDAT', zlib.compress(bytes(raw), 9)))
    out.extend(chunk(b'IEND', b''))
    return bytes(out)


# ----------------------------------------------------------------------- noise
def _hash(ix, iy, seed):
    h = (ix * 374761393 + iy * 668265263 + seed * 1442695040888963407) & 0xffffffff
    h = (h ^ (h >> 13)) * 1274126177 & 0xffffffff
    return ((h ^ (h >> 16)) & 0xffffff) / 0xffffff


def noise(x, y, period, seed):
    x0 = math.floor(x)
    y0 = math.floor(y)
    fx = x - x0
    fy = y - y0
    fx = fx * fx * (3 - 2 * fx)
    fy = fy * fy * (3 - 2 * fy)
    x0i = int(x0) % period
    y0i = int(y0) % period
    x1i = (x0i + 1) % period
    y1i = (y0i + 1) % period
    a = _hash(x0i, y0i, seed)
    b = _hash(x1i, y0i, seed)
    c = _hash(x0i, y1i, seed)
    d = _hash(x1i, y1i, seed)
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy


def fbm(x, y, period, octaves=4, seed=1, gain=.5):
    total = 0.0
    amplitude = 1.0
    weight = 0.0
    for octave in range(octaves):
        total += noise(x, y, period, seed + octave * 131) * amplitude
        weight += amplitude
        amplitude *= gain
        x *= 2.0
        y *= 2.0
        period *= 2
    return total / weight


def worley(x, y, period, seed):
    """Distance to nearest jittered cell point, 0 at the point."""
    x0 = math.floor(x)
    y0 = math.floor(y)
    best = 9.0
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            cx = x0 + dx
            cy = y0 + dy
            px = cx + _hash(cx % period, cy % period, seed)
            py = cy + _hash(cx % period, cy % period, seed + 7919)
            d = (px - x) ** 2 + (py - y) ** 2
            if d < best:
                best = d
    return math.sqrt(best)


def streak(x, y, freq_x, freq_y, period, seed):
    return fbm(x * freq_x, y * freq_y, max(1, int(period * max(freq_x, 1))),
               4, seed)


# ------------------------------------------------------------------- surfaces
def _edge(uv, spacing, width):
    f = (uv / spacing) % 1.0
    d = min(f, 1.0 - f) * spacing
    return max(0.0, 1.0 - d / width)


def _rivet(uv, along, spacing, offset, radius):
    f = (uv - offset) % spacing
    d = min(f, spacing - f)
    return max(0.0, 1.0 - d / radius)


class Surface:
    def __init__(self, name, size):
        self.name = name
        self.size = size
        self.albedo = [bytearray(size * 3) for _ in range(size)]
        self.height = [bytearray(size) for _ in range(size)]
        self.rough = [bytearray(size) for _ in range(size)]
        self.metal = [bytearray(size) for _ in range(size)]

    def put(self, x, y, rgb, height, rough, metal):
        row = self.albedo[y]
        row[x * 3] = int(max(0, min(255, rgb[0] * 255)))
        row[x * 3 + 1] = int(max(0, min(255, rgb[1] * 255)))
        row[x * 3 + 2] = int(max(0, min(255, rgb[2] * 255)))
        self.height[y][x] = int(max(0, min(255, height * 255)))
        self.rough[y][x] = int(max(0, min(255, rough * 255)))
        self.metal[y][x] = int(max(0, min(255, metal * 255)))

    # ------------------------------------------------------------------ output
    def normal_map(self, strength=2.0):
        size = self.size
        rows = []
        for y in range(size):
            row = bytearray(size * 3)
            up = self.height[(y - 1) % size]
            down = self.height[(y + 1) % size]
            here = self.height[y]
            for x in range(size):
                left = here[(x - 1) % size]
                right = here[(x + 1) % size]
                dx = (left - right) / 255.0 * strength
                dy = (up[x] - down[x]) / 255.0 * strength
                length = math.sqrt(dx * dx + dy * dy + 1.0)
                row[x * 3] = int((dx / length * .5 + .5) * 255)
                row[x * 3 + 1] = int((dy / length * .5 + .5) * 255)
                row[x * 3 + 2] = int((1.0 / length * .5 + .5) * 255)
            rows.append(row)
        return png(size, size, rows)

    def orm_map(self):
        rows = []
        for y in range(self.size):
            row = bytearray(self.size * 3)
            ambient = self.height[y]
            rough = self.rough[y]
            metal = self.metal[y]
            for x in range(self.size):
                ao = 92 + int(ambient[x] / 255 * 163)
                row[x * 3] = ao
                row[x * 3 + 1] = rough[x]
                row[x * 3 + 2] = metal[x]
            rows.append(row)
        return png(self.size, self.size, rows)

    def albedo_map(self):
        return png(self.size, self.size, self.albedo)

    def bake(self, folder, force=False):
        os.makedirs(folder, exist_ok=True)
        paths = {kind: os.path.join(folder, '%s_%s.png' % (self.name, kind))
                 for kind in ('albedo', 'orm', 'normal')}
        if all(os.path.exists(p) for p in paths.values()) and not force:
            return {k: open(p, 'rb').read() for k, p in paths.items()}
        data = {'albedo': self.albedo_map(), 'orm': self.orm_map(),
                'normal': self.normal_map()}
        for kind, blob in data.items():
            with open(paths[kind], 'wb') as handle:
                handle.write(blob)
        return data


def _mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return (a[0] + (b[0] - a[0]) * t,
            a[1] + (b[1] - a[1]) * t,
            a[2] + (b[2] - a[2]) * t)


def painted(name, size, paint, seed=7, panel=.5, chip=.66):
    """Enamel over steel: panel seams, rivet rows, chipped paint, rust bleed."""
    surface = Surface(name, size)
    steel = (0.205, 0.210, 0.200)
    rust = (0.365, 0.180, 0.085)
    grime = (0.070, 0.072, 0.058)
    for y in range(size):
        v = y / size
        for x in range(size):
            u = x / size
            pu, pv = u / panel, v / panel
            cell_u, cell_v = math.floor(pu), math.floor(pv)
            fu, fv = pu - cell_u, pv - cell_v
            du = min(fu, 1 - fu) * panel
            dv = min(fv, 1 - fv) * panel
            seam = max(max(0.0, 1.0 - du / 0.0075),
                       max(0.0, 1.0 - dv / 0.0075))
            near_seam = max(max(0.0, 1.0 - du / 0.035),
                            max(0.0, 1.0 - dv / 0.035))
            # rivets: bumps spaced along each seam line
            rivet = 0.0
            if du < 0.012 or dv < 0.012:
                along = fv * panel if du < dv else fu * panel
                step = 0.062
                reach = min(along % step, step - along % step)
                if reach < 0.011:
                    across = du if du < dv else dv
                    if across < 0.012:
                        rivet = 1.0 - reach / 0.011
            grain = fbm(u * 26, v * 26, 26, 4, seed)
            blotch = fbm(u * 5, v * 5, 5, 4, seed + 11)
            wear = fbm(u * 15, v * 15, 15, 4, seed + 23)
            plate_tone = _hash(cell_u % 64, cell_v % 64, seed + 77) - .5
            tone = _mix(paint, _mix(paint, (0, 0, 0), .30), .5 + plate_tone)
            tone = _mix(tone, _mix(tone, (0, 0, 0), .30), blotch * .75)
            tone = _mix(tone, _mix(tone, (1, 1, 1), .14), grain * .30)
            height = .55 + grain * .05 + rivet * .30
            rough = .46 + grain * .10 + blotch * .12
            metal = .05
            if seam > 0:
                tone = _mix(tone, grime, .35 + seam * .55)
                height -= seam * .34
                rough = .46 + seam * .40
            if rivet > 0:
                tone = _mix(tone, _mix(paint, (1, 1, 1), .12), rivet * .55)
                rough = .42
                metal = max(metal, rivet * .45)
            damaged = wear * .48 + blotch * .34 + near_seam * .42
            if damaged > chip:
                bite = min(1.0, (damaged - chip) * 7.0)
                tone = _mix(tone, steel, bite * .90)
                height -= bite * .20
                rough = .46 + bite * .28
                metal = .05 + bite * .85
                halo = max(0.0, min(1.0, (damaged - chip * .84) * 5.0))
                tone = _mix(tone, rust, halo * .38 * (1.0 - bite * .4))
            bleed = fbm(u * 9, v * 38, 9, 3, seed + 47)
            if bleed > .62 and blotch > .38:
                drip = min(1.0, (bleed - .62) * 8.0) * min(1.0, blotch * 1.9)
                tone = _mix(tone, rust, drip * .42)
                rough = .46 + drip * .42
                metal = metal * (1 - drip * .5)
            grime_amt = max(0.0, fbm(u * 3, v * 3, 3, 3, seed + 91) - .45) * .9
            tone = _mix(tone, grime, grime_amt * .28)
            surface.put(x, y, tone, height, min(1, rough), min(1, metal))
    return surface


def steel(name, size, seed=31):
    surface = Surface(name, size)
    base = (0.178, 0.183, 0.175)
    dark = (0.072, 0.075, 0.070)
    rust = (0.335, 0.150, 0.062)
    for y in range(size):
        v = y / size
        for x in range(size):
            u = x / size
            brush = fbm(u * 90, v * 6, 90, 3, seed)
            patch = fbm(u * 6, v * 6, 6, 4, seed + 5)
            pit = worley(u * 34, v * 34, 34, seed + 13)
            tone = _mix(base, dark, brush * .55)
            tone = _mix(tone, (0.46, 0.47, 0.45), max(0, patch - .58) * .8)
            height = .50 + brush * .12 - max(0, .30 - pit) * .5
            rough = .30 + brush * .22 + max(0, patch - .5) * .5
            metal = .92
            if patch > .66 and pit < .28:
                oxide = min(1.0, (patch - .66) * 5.0)
                tone = _mix(tone, rust, oxide * .55)
                rough = .30 + oxide * .55
                metal = .92 - oxide * .45
            surface.put(x, y, tone, height, min(1, rough), min(1, metal))
    return surface


def concrete(name, size, seed=57, board=.62):
    """Shuttered concrete: form board seams, tie holes, aggregate, cracks."""
    surface = Surface(name, size)
    base = (0.205, 0.198, 0.184)
    stain = (0.145, 0.140, 0.120)
    for y in range(size):
        v = y / size
        for x in range(size):
            u = x / size
            grit = fbm(u * 60, v * 60, 60, 3, seed)
            patch = fbm(u * 5, v * 5, 5, 4, seed + 3)
            pebble = worley(u * 26, v * 26, 26, seed + 9)
            crack = worley(u * 7, v * 7, 7, seed + 21)
            bv = (v / board) % 1.0
            board_seam = max(0.0, 1.0 - min(bv, 1 - bv) * board / 0.006)
            tu = (u / (board * 1.4)) % 1.0
            tv = (v / (board * 1.4)) % 1.0
            tie = math.hypot(min(tu, 1 - tu), min(tv, 1 - tv)) * board * 1.4
            tone = _mix(base, _mix(base, (1, 1, 1), .22), grit * .45)
            height = .48 + grit * .12
            if pebble < .17:
                tone = _mix(tone, _mix(base, (0.62, 0.60, 0.55), .5), .55)
                height += .16
            tone = _mix(tone, stain, max(0, patch - .52) * .85)
            if board_seam > 0:
                tone = _mix(tone, _mix(stain, (0, 0, 0), .35), board_seam * .55)
                height -= board_seam * .25
            if tie < 0.012:
                tone = _mix(tone, (0.16, 0.15, 0.13), .7)
                height -= (.0 if tie > 0.006 else .30)
            if crack < .045 and patch > .35:
                tone = _mix(tone, (0.10, 0.098, 0.085), .80)
                height -= .35
            rough = .88 + grit * .10
            surface.put(x, y, tone, height, rough, 0.0)
    return surface


def cinders(name, size, seed=97):
    surface = Surface(name, size)
    base = (0.172, 0.165, 0.145)
    ash = (0.205, 0.198, 0.180)
    coal = (0.030, 0.030, 0.028)
    for y in range(size):
        v = y / size
        for x in range(size):
            u = x / size
            macro = fbm(u * 3.2, v * 3.2, 4, 4, seed)
            grit = fbm(u * 45, v * 45, 45, 4, seed + 3)
            stone = worley(u * 14, v * 14, 14, seed + 17)
            pebble = worley(u * 34, v * 34, 34, seed + 29)
            spark = fbm(u * 120, v * 120, 120, 2, seed + 41)
            shade = 0.86 + macro * 0.52
            tone = (base[0] * shade, base[1] * shade, base[2] * shade)
            height = .40 + macro * .12 + grit * .14
            if stone < .11:
                lift = _hash(int(u * 14) % 16, int(v * 14) % 16, seed + 5)
                shade_stone = 0.55 + lift * 0.62
                tone = _mix(tone, (ash[0] * shade_stone, ash[1] * shade_stone,
                                   ash[2] * shade_stone), .80)
                height += .34
            if pebble < .10:
                tone = _mix(tone, (ash[0] * .70, ash[1] * .70, ash[2] * .70), .50)
                height += .18
            if grit < .30:
                tone = _mix(tone, coal, .50)
                height -= .06
            if spark > .82:
                tone = _mix(tone, ash, .22)
            # soaked-in oil and diesel, soft edged and baked in
            soak = fbm(u * 5.5, v * 5.5, 6, 4, seed + 61)
            if soak > .62:
                depth = min(1.0, (soak - .62) * 3.0)
                tone = _mix(tone, (0.055, 0.052, 0.044), depth * .45)
                height -= depth * .05
            surface.put(x, y, tone, height, .92 + grit * .06, 0.0)
    return surface


def hazard(name, size, seed=13):
    surface = Surface(name, size)
    yellow = (0.520, 0.365, 0.055)
    black = (0.055, 0.052, 0.045)
    for y in range(size):
        v = y / size
        for x in range(size):
            u = x / size
            band = ((u + v) * 4.0) % 1.0 < .5
            wear = fbm(u * 20, v * 20, 20, 4, seed)
            chip = fbm(u * 34, v * 34, 34, 4, seed + 5)
            tone = yellow if band else black
            height = .55 + wear * .05
            rough = .52 + wear * .15
            metal = .10
            if chip > .56:
                bite = min(1.0, (chip - .56) * 8.0)
                tone = _mix(tone, (0.175, 0.180, 0.172), bite * .9)
                metal = .10 + bite * .8
                height -= bite * .2
            tone = _mix(tone, _mix(tone, (0, 0, 0), .5),
                        max(0, fbm(u * 3, v * 3, 3, 3, seed + 31) - .5))
            surface.put(x, y, tone, height, rough, metal)
    return surface


def timber(name, size, seed=61):
    """Creosoted sleeper timber: grain, knots, splits and diesel staining."""
    surface = Surface(name, size)
    base = (0.165, 0.118, 0.078)
    dark = (0.070, 0.050, 0.036)
    for y in range(size):
        v = y / size
        for x in range(size):
            u = x / size
            grain = fbm(u * 5, v * 70, 70, 4, seed)
            fine = fbm(u * 20, v * 150, 150, 3, seed + 3)
            knot = worley(u * 6, v * 6, 6, seed + 9)
            split = fbm(u * 2, v * 26, 26, 3, seed + 17)
            tone = _mix(base, dark, grain * .8)
            tone = _mix(tone, _mix(base, (1, 1, 1), .18), fine * .30)
            height = .45 + grain * .18 + fine * .05
            if knot < .10:
                tone = _mix(tone, dark, .55)
                height += .22
            if split > .665:
                tone = _mix(tone, (0.045, 0.035, 0.026), .75)
                height -= .28
            surface.put(x, y, tone, height, .86 + grain * .10, 0.0)
    return surface


def stain(name, size, seed=83):
    """Oil and diesel stain decal with an alpha falloff."""
    rows = []
    edge = 0.62
    for y in range(size):
        v = (y / size - .5) * 2
        row = bytearray(size * 4)
        for x in range(size):
            u = (x / size - .5) * 2
            radius = math.hypot(u, v)
            wobble = fbm(u * 3 + 4, v * 3 + 4, 8, 3, seed) - .5
            reach = radius + wobble * .55
            alpha = max(0.0, min(1.0, (edge + .30 - reach) * 3.0))
            alpha *= alpha
            grain = fbm(u * 14, v * 14, 14, 3, seed + 7)
            tone = _mix((0.035, 0.032, 0.026), (0.085, 0.075, 0.058), grain)
            row[x * 4] = int(tone[0] * 255)
            row[x * 4 + 1] = int(tone[1] * 255)
            row[x * 4 + 2] = int(tone[2] * 255)
            row[x * 4 + 3] = int(min(1.0, alpha * .52) * 255)
        rows.append(row)
    return png(size, size, rows, alpha=True)


def rubber(name, size, seed=41):
    surface = Surface(name, size)
    for y in range(size):
        v = y / size
        for x in range(size):
            u = x / size
            grain = fbm(u * 40, v * 40, 40, 3, seed)
            tone = _mix((0.055, 0.056, 0.052), (0.095, 0.093, 0.085), grain * .7)
            surface.put(x, y, tone, .5 + grain * .1, .92 - grain * .1, 0.0)
    return surface


def bake_all(folder, force=False, sizes=None):
    sizes = sizes or {}
    jobs = {
        'paint_blue': lambda: painted('paint_blue', sizes.get('paint', 768),
                                      (0.315, 0.385, 0.365), 7),
        'paint_red': lambda: painted('paint_red', sizes.get('paint', 768),
                                     (0.470, 0.245, 0.170), 19),
        'steel': lambda: steel('steel', sizes.get('steel', 512), 31),
        'concrete': lambda: concrete('concrete', sizes.get('concrete', 512), 57),
        'cinders': lambda: cinders('cinders', sizes.get('cinders', 1024), 97),
        'hazard': lambda: hazard('hazard', sizes.get('hazard', 256), 13),
        'timber': lambda: timber('timber', sizes.get('timber', 512), 61),
        'rubber': lambda: rubber('rubber', sizes.get('rubber', 256), 41),
    }
    out = {}
    os.makedirs(folder, exist_ok=True)
    for name, job in jobs.items():
        paths = [os.path.join(folder, '%s_%s.png' % (name, kind))
                 for kind in ('albedo', 'orm', 'normal')]
        if not force and all(os.path.exists(p) for p in paths):
            out[name] = {kind: open(p, 'rb').read()
                         for kind, p in zip(('albedo', 'orm', 'normal'), paths)}
            continue
        out[name] = job().bake(folder, force)
        print('baked', name)
    return out
