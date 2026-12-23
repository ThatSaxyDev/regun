"""Parametric hard-surface mesh kit.

Authored in a Blender-like frame (x right, y forward, z up) and converted to
glTF Y-up on export. Flat shaded throughout, box-projected into a texture space
measured in metres so weathering detail stays the same physical size on a bolt
and on a bulkhead.
"""

import math

TEXTURE_METRES = 1.0
AXES = ((1, 2), (2, 0), (0, 1))


def to_gl(p):
    """Blender frame (z up, y forward) -> glTF frame (y up, -z forward)."""
    return (p[0], p[2], -p[1])


def sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def add(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def mul(a, s):
    return (a[0] * s, a[1] * s, a[2] * s)


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0])


def norm(a):
    length = math.sqrt(dot(a, a))
    return (0.0, 0.0, 1.0) if length < 1e-9 else (a[0] / length, a[1] / length,
                                                  a[2] / length)


def lerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t,
            a[1] + (b[1] - a[1]) * t,
            a[2] + (b[2] - a[2]) * t)


def rotate_z(p, angle):
    if not angle:
        return p
    c, s = math.cos(angle), math.sin(angle)
    return (p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2])


class Part:
    """Collects triangles grouped by material key."""

    def __init__(self, name):
        self.name = name
        self.buckets = {}
        self._move = lambda p: p
        self._turn = 0.0

    # transform scope --------------------------------------------------------
    def at(self, offset=(0, 0, 0), rotation=0.0):
        part = self

        class Scope:
            def __enter__(self):
                self.prev = (part._move, part._turn)
                prev = part._move
                turn = part._turn

                def moved(p):
                    return prev(add(rotate_z(p, rotation), offset))

                part._move = moved
                part._turn = turn + rotation

            def __exit__(self, *exc):
                part._move, part._turn = self.prev

        return Scope()

    # ------------------------------------------------------------------ output
    def _bucket(self, mat):
        return self.buckets.setdefault(mat, {'verts': [], 'normals': [], 'uvs': [],
                                             'tangents': [], 'indices': []})

    def face(self, mat, points, normal=None, uv_scale=TEXTURE_METRES):
        pts = [self._move(p) for p in points]
        geometric = norm(cross(sub(pts[1], pts[0]), sub(pts[-1], pts[0])))
        if normal is not None:
            expected = rotate_z(normal, self._turn)
            if dot(geometric, expected) < 0:
                pts = pts[::-1]
                geometric = mul(geometric, -1)
        self._emit(mat, geometric, pts, uv_scale)

    def _emit(self, mat, n, pts, uv_scale):
        n = to_gl(n)
        pts = [to_gl(p) for p in pts]
        axis = max(range(3), key=lambda i: abs(n[i]))
        u_axis, v_axis = AXES[axis]
        if n[axis] < 0:
            u_axis, v_axis = v_axis, u_axis
        bucket = self._bucket(mat)
        base = len(bucket['verts'])
        tangent = norm(sub(pts[1], pts[0]))
        if dot(tangent, tangent) < 1e-9:
            tangent = norm(sub(pts[2], pts[0]))
        sign = 1.0 if dot(cross(n, tangent), sub(pts[-1], pts[0])) > 0 else -1.0
        for p in pts:
            bucket['verts'].append(p)
            bucket['normals'].append(n)
            bucket['uvs'].append((p[u_axis] / uv_scale, p[v_axis] / uv_scale))
            bucket['tangents'].append((tangent[0], tangent[1], tangent[2], sign))
        if len(pts) == 3:
            bucket['indices'].extend([base, base + 1, base + 2])
        else:
            bucket['indices'].extend([base, base + 1, base + 2,
                                      base, base + 2, base + 3])

    # -------------------------------------------------------------- primitives
    def box(self, mat, centre, size, chamfer=0.012, uv_scale=TEXTURE_METRES,
            rotation=0.0):
        hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
        c = max(0.0, min(chamfer, hx * .7, hy * .7, hz * .7))
        half = (hx, hy, hz)
        with self.at(centre, rotation):
            if c <= 1e-6:
                for axis in range(3):
                    for side in (-1, 1):
                        ua, va = AXES[axis]
                        pts = []
                        for uu in (-1, 1):
                            for vv in (-1, 1):
                                p = [0.0, 0.0, 0.0]
                                p[axis] = side * half[axis]
                                p[ua] = uu * half[ua]
                                p[va] = vv * half[va]
                                pts.append(tuple(p))
                        pts = [pts[0], pts[1], pts[3], pts[2]]
                        n = [0.0, 0.0, 0.0]
                        n[axis] = side
                        self.face(mat, pts, n, uv_scale)
                return
            inset = {}
            for sx in (-1, 1):
                for sy in (-1, 1):
                    for sz in (-1, 1):
                        signs = (sx, sy, sz)
                        for axis in range(3):
                            p = [signs[0] * hx, signs[1] * hy, signs[2] * hz]
                            p[axis] = signs[axis] * (half[axis] - c)
                            inset[(signs, axis)] = tuple(p)
            for axis in range(3):
                for side in (-1, 1):
                    ua, va = AXES[axis]
                    pts = []
                    for uu in (-1, 1):
                        for vv in (-1, 1):
                            signs = [0, 0, 0]
                            signs[axis] = side
                            signs[ua] = uu
                            signs[va] = vv
                            pts.append(inset[(tuple(signs), axis)])
                    pts = [pts[0], pts[1], pts[3], pts[2]]
                    n = [0.0, 0.0, 0.0]
                    n[axis] = side
                    self.face(mat, pts, n, uv_scale)
            for i in range(3):
                for j in range(i + 1, 3):
                    k = 3 - i - j
                    for si in (-1, 1):
                        for sj in (-1, 1):
                            quad = []
                            for sk in (-1, 1):
                                signs = [0, 0, 0]
                                signs[i], signs[j], signs[k] = si, sj, sk
                                quad.append(inset[(tuple(signs), i)])
                            for sk in (1, -1):
                                signs = [0, 0, 0]
                                signs[i], signs[j], signs[k] = si, sj, sk
                                quad.append(inset[(tuple(signs), j)])
                            n = [0.0, 0.0, 0.0]
                            n[i], n[j] = si, sj
                            self.face(mat, quad, n, uv_scale)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    for sz in (-1, 1):
                        signs = (sx, sy, sz)
                        pts = [inset[(signs, 0)], inset[(signs, 1)],
                               inset[(signs, 2)]]
                        self.face(mat, pts, (sx, sy, sz), uv_scale)

    def cylinder(self, mat, a, b, radius, segments=16, radius_b=None, caps=True,
                 uv_scale=TEXTURE_METRES):
        radius_b = radius if radius_b is None else radius_b
        axis = norm(sub(b, a))
        helper = (0, 0, 1) if abs(axis[2]) < .9 else (1, 0, 0)
        u = norm(cross(helper, axis))
        v = cross(axis, u)
        rings = []
        for t, r in ((0.0, radius), (1.0, radius_b)):
            centre = lerp(a, b, t)
            rings.append([add(centre, add(mul(u, math.cos(2 * math.pi * i / segments) * r),
                                          mul(v, math.sin(2 * math.pi * i / segments) * r)))
                          for i in range(segments)])
        for i in range(segments):
            j = (i + 1) % segments
            mid = mul(add(add(rings[0][i], rings[0][j]),
                          add(rings[1][i], rings[1][j])), .25)
            n = norm(sub(mid, mul(add(a, b), .5)))
            self.face(mat, [rings[0][i], rings[0][j], rings[1][j], rings[1][i]],
                      n, uv_scale)
        if caps:
            for ring, tip in ((rings[0], a), (rings[1], b)):
                for i in range(segments):
                    j = (i + 1) % segments
                    n = norm(sub(mul(add(ring[i], ring[j]), .5), tip))
                    self.face(mat, [tip, ring[i], ring[j]], n, uv_scale)

    def sphere(self, mat, centre, radii, segments=16, rings=9,
               uv_scale=TEXTURE_METRES):
        bucket = self._bucket(mat)
        grid = []
        for r in range(rings + 1):
            phi = math.pi * r / rings
            row = []
            for s in range(segments):
                theta = 2 * math.pi * s / segments
                n = (math.sin(phi) * math.cos(theta),
                     math.sin(phi) * math.sin(theta), math.cos(phi))
                row.append((to_gl(n), add(centre, (n[0] * radii[0],
                                                   n[1] * radii[1],
                                                   n[2] * radii[2]))))
            grid.append(row)
        lookup = {}
        for r, row in enumerate(grid):
            for s, (n, p) in enumerate(row):
                lookup[(r, s)] = len(bucket['verts'])
                bucket['verts'].append(to_gl(self._move(p)))
                bucket['normals'].append(n)
                bucket['uvs'].append((p[0] / uv_scale, p[1] / uv_scale))
                bucket['tangents'].append((1.0, 0.0, 0.0, 1.0))
        for r in range(rings):
            for s in range(segments):
                s2 = (s + 1) % segments
                a, b = lookup[(r, s)], lookup[(r, s2)]
                c, d = lookup[(r + 1, s2)], lookup[(r + 1, s)]
                bucket['indices'].extend([a, b, c, a, c, d])

    def frustum(self, mat, centre, bottom, top, height, uv_scale=TEXTURE_METRES,
                rotation=0.0):
        bx, by = bottom[0] / 2, bottom[1] / 2
        tx, ty = top[0] / 2, top[1] / 2
        hz = height / 2
        with self.at(centre, rotation):
            low = [(-bx, -by, -hz), (bx, -by, -hz), (bx, by, -hz), (-bx, by, -hz)]
            high = [(-tx, -ty, hz), (tx, -ty, hz), (tx, ty, hz), (-tx, ty, hz)]
            for i in range(4):
                j = (i + 1) % 4
                n = norm(cross(sub(low[j], low[i]), sub(high[i], low[i])))
                self.face(mat, [low[i], low[j], high[j], high[i]], n, uv_scale)
            self.face(mat, low, (0, 0, -1), uv_scale)
            self.face(mat, high, (0, 0, 1), uv_scale)

    def prism(self, mat, profile, z0, z1, uv_scale=TEXTURE_METRES):
        low = [(p[0], p[1], z0) for p in profile]
        high = [(p[0], p[1], z1) for p in profile]
        count = len(profile)
        for i in range(count):
            j = (i + 1) % count
            n = norm(cross(sub(low[j], low[i]), sub(high[i], low[i])))
            self.face(mat, [low[i], low[j], high[j], high[i]], n, uv_scale)
        self.face(mat, low, (0, 0, -1), uv_scale)
        self.face(mat, high, (0, 0, 1), uv_scale)

    def hexa(self, mat, corners, uv_scale=TEXTURE_METRES):
        """Arbitrary hexahedron from 8 corners, ordered bottom loop then top loop.
        Used for sloped armour, battered concrete and chipped chunks."""
        c = [self._move(p) for p in corners]
        specs = (((0, 3, 2, 1), (0, 0, -1)), ((4, 5, 6, 7), (0, 0, 1)),
                 ((0, 1, 5, 4), (0, -1, 0)), ((1, 2, 6, 5), (1, 0, 0)),
                 ((2, 3, 7, 6), (0, 1, 0)), ((3, 0, 4, 7), (-1, 0, 0)))
        for idx, n in specs:
            pts = [c[i] for i in idx]
            geometric = norm(cross(sub(pts[1], pts[0]), sub(pts[-1], pts[0])))
            if dot(geometric, n) < 0:
                pts = pts[::-1]
                geometric = mul(geometric, -1)
            self._emit(mat, geometric, pts, uv_scale)

    # ------------------------------------------------------------ detail tools
    def plate(self, mat, centre, width, depth, thickness, chamfer=0.008,
              rotation=0.0, uv_scale=TEXTURE_METRES):
        self.box(mat, centre, (width, depth, thickness), chamfer, uv_scale,
                 rotation)

    def bolts(self, mat, a, b, count, radius=0.015, normal=(0, 0, 1)):
        n = norm(normal)
        for i in range(count):
            centre = lerp(a, b, (i + .5) / count)
            self.cylinder(mat, sub(centre, mul(n, radius * .45)),
                          add(centre, mul(n, radius * .55)), radius, segments=6)

    def louvres(self, mat, centre, width, height, count, depth=0.028):
        for i in range(count):
            z = centre[2] - height / 2 + (i + .5) * height / count
            self.box(mat, (centre[0], centre[1], z),
                     (width, depth, height / count * .62), .004)

    def pipe(self, mat, points, radius, segments=7):
        for i in range(len(points) - 1):
            self.cylinder(mat, points[i], points[i + 1], radius,
                          segments=segments, caps=False)
        for point in points:
            self.sphere(mat, point, (radius, radius, radius), segments=7, rings=5)
