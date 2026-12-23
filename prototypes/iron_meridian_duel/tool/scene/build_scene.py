"""Rebuild saltline.glb: an industrial rail yard and two riveted walkers.

Run:  python3 tool/scene/build_scene.py [--force]

No Blender needed. Debug build only because Blender cannot start headless in a
sandbox; the game only ever sees the exported GLB.
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gltf
import texlib
from meshkit import Part, add, mul, norm, rotate_z, sub

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ASSETS = os.path.join(ROOT, 'assets', 'scene')
TEXDIR = os.path.join(ROOT, 'tool', 'scene', 'tex_cache')

PAINT = 'paint'
STEEL = 'steel'
EDGE = 'edge'
BRASS = 'brass'
RUBBER = 'rubber'
GLASS = 'glass'
CONCRETE = 'concrete'
HAZARD = 'hazard'
LAMP = 'lamp'
TIMBER = 'timber'
BALLAST = 'ballast'
STAIN = 'stain'


def hexabox(part, mat, centre, z0, z1, bottom, top, shift=(0.0, 0.0)):
    """Tapered block. `bottom`/`top` are (width, depth) footprints in metres."""
    cx, cy = centre
    bx, by = bottom[0] / 2, bottom[1] / 2
    tx, ty = top[0] / 2, top[1] / 2
    low = [(cx - bx, cy - by, z0), (cx + bx, cy - by, z0),
           (cx + bx, cy + by, z0), (cx - bx, cy + by, z0)]
    high = [(cx - tx + shift[0], cy - ty + shift[1], z1),
            (cx + tx + shift[0], cy - ty + shift[1], z1),
            (cx + tx + shift[0], cy + ty + shift[1], z1),
            (cx - tx + shift[0], cy + ty + shift[1], z1)]
    part.hexa(mat, low + high)


# --------------------------------------------------------------------- walker
def hull(part):
    paint, steel, edge = PAINT, STEEL, EDGE
    rubber_look = RUBBER
    # underframe, then a shoulder line that flares out over the hips
    hexabox(part, steel, (0, -.02), -.34, -.13, (.66, .78), (.86, .98))
    hexabox(part, paint, (0, 0), -.13, .07, (.96, 1.06), (1.02, 1.12))
    hexabox(part, paint, (0, -.02), .07, .26, (1.02, 1.12), (.78, .84))
    hexabox(part, paint, (0, -.07), .26, .35, (.78, .84), (.62, .68))
    # sloped glacis and hood
    hexabox(part, paint, (0, .40), -.10, .25, (.94, .30), (.70, .22),
            shift=(0, -.17))
    hexabox(part, paint, (0, .28), .25, .31, (.70, .26), (.62, .22),
            shift=(0, -.05))
    # shoulder pauldrons that overhang the weapon mounts
    for side in (-1, 1):
        hexabox(part, paint, (side * .53, .0), .10, .30, (.34, .78), (.26, .62),
                shift=(side * .03, 0))
        part.bolts(edge, (side * .56, -.30, .245), (side * .56, .30, .245), 5,
                   .016, (0, 0, 1))
        hexabox(part, paint, (side * .50, .04), -.16, .10, (.10, .86), (.08, .78),
                shift=(side * .02, 0))
        part.box(HAZARD, (side * .556, -.10, -.10), (.016, .56, .13), .004, uv_scale=.55)
        # grab rail and step
        part.cylinder(edge, (side * .44, .34, .18), (side * .44, .34, .30), .014,
                      segments=6)
        part.box(STEEL, (side * .40, .40, -.24), (.12, .10, .03), .005)
    # weapon mounts
    for side in (-1, 1):
        part.cylinder(steel, (side * .38, .01, .19), (side * .60, .01, .19), .135,
                      segments=16)
        part.cylinder(edge, (side * .575, .01, .19), (side * .615, .01, .19), .095,
                      segments=14)
        part.bolts(edge, (side * .585, -.10, .28), (side * .585, .12, .28), 3, .015,
                   (0, 0, 1))
        part.cylinder(steel, (side * .28, -.24, .19), (side * .55, -.17, .19), .05,
                      segments=10)
    # cockpit: amber canopy set into the glacis with a brow plate
    hexabox(part, GLASS, (0, .335), .09, .24, (.46, .26), (.38, .18),
            shift=(0, -.07))
    part.box(STEEL, (0, .27, .285), (.50, .18, .03), .006)
    part.box(STEEL, (0, .45, .16), (.52, .06, .13), .008)
    for side in (-1, 1):
        part.box(STEEL, (side * .245, .34, .17), (.035, .22, .13), .006)
    # vision blocks on the cheeks
    for side in (-1, 1):
        part.box(GLASS, (side * .30, .46, .075), (.10, .02, .05), .003)
    # roof furniture
    part.cylinder(steel, (0, -.16, .35), (0, -.16, .40), .15, segments=18)
    part.bolts(edge, (-.10, -.27, .40), (.10, -.27, .40), 4, .013, (0, 0, 1))
    part.box(STEEL, (.17, .16, .39), (.12, .14, .08), .008)
    part.box(GLASS, (.17, .232, .39), (.09, .012, .05), .003)
    part.louvres(edge, (-.20, .02, .37), .26, .10, 3, .03)
    part.box(STEEL, (-.30, -.30, .38), (.10, .22, .06), .006)
    # engine deck, radiators and exhausts
    hexabox(part, steel, (0, -.44), -.13, .14, (.84, .24), (.74, .20))
    part.louvres(edge, (0, -.545, .00), .60, .30, 6, .035)
    for side in (-1, 1):
        part.cylinder(steel, (side * .28, -.46, .10), (side * .28, -.46, .66), .06,
                      segments=12)
        for z in (.20, .36, .52):
            part.cylinder(BRASS, (side * .28, -.46, z), (side * .28, -.46, z + .024),
                          .072, segments=12)
        part.cylinder(edge, (side * .28, -.46, .66), (side * .28, -.46, .71), .082,
                      segments=12)
        part.cylinder(STEEL, (side * .28, -.46, .70), (side * .34, -.52, .80), .055,
                      segments=10)
        part.pipe(RUBBER, [(side * .17, -.50, .08), (side * .11, -.56, .20),
                           (side * .07, -.52, .30)], .024)
        part.box(STEEL, (side * .34, -.30, .10), (.14, .20, .22), .008)
    # roof panel lines, stowage and spare links break up the big flat plate
    for x in (-.24, .0, .24):
        part.box(edge, (x, -.12, .353), (.014, .58, .014), .002)
    part.box(paint, (.21, -.02, .40), (.28, .32, .10), .008)
    part.box(rubber_look, (.21, -.02, .40), (.29, .10, .11), .004)
    for side in (-1, 1):
        part.box(steel, (side * .29, .22, .39), (.12, .18, .08), .006)
        part.box(edge, (side * .29, .22, .435), (.13, .19, .012), .003)
    # spare track links stowed on the glacis
    for i in range(3):
        part.box(edge, (-.16 + i * .16, .455, .16), (.13, .05, .09), .004)
    # raised head with an amber sight band, and a rear radiator pack
    hexabox(part, paint, (0, .26), .35, .52, (.44, .36), (.36, .30),
            shift=(0, -.02))
    part.box(GLASS, (0, .44, .45), (.30, .02, .10), .004)
    part.box(GLASS, (.0, .40, .52), (.22, .10, .02), .003)
    part.box(STEEL, (0, .40, .335), (.46, .16, .028), .006)
    hexabox(part, paint, (0, -.46), -.02, .24, (.70, .26), (.60, .20))
    part.louvres(edge, (0, -.585, .10), .48, .22, 4, .03)
    for side in (-1, 1):
        part.box(STEEL, (side * .42, -.44, .06), (.06, .18, .16), .006)
    # stencil plates on the flanks
    for side in (-1, 1):
        part.box(STEEL, (side * .556, -.06, .0), (.014, .34, .17), .004)
    # antenna mast and whip
    part.cylinder(edge, (.27, -.32, .35), (.27, -.32, .88), .014, segments=8)
    part.sphere(BRASS, (.27, -.32, .89), (.024, .024, .024), segments=8, rings=5)
    part.cylinder(edge, (.27, -.32, .62), (.19, -.48, .78), .008, segments=6)
    # underside yoke into the pelvis
    part.cylinder(steel, (-.24, -.06, -.36), (.24, -.06, -.36), .11, segments=12)
    # machined trim along the bottom edge of the hull so the shadow reads as a seam
    part.box(edge, (0, 0, -.135), (.99, 1.09, .035), .008)
    part.box(STEEL, (0, -.06, -.40), (.34, .26, .08), .010)
    part.pipe(RUBBER, [(-.30, .18, -.30), (-.34, .0, -.34), (-.28, -.20, -.30)], .02)


def pelvis(part):
    hexabox(part, PAINT, (0, -.02), -.16, .04, (.70, .46), (.88, .58))
    part.cylinder(STEEL, (-.36, 0, -.08), (.36, 0, -.08), .105, segments=14)
    for side in (-1, 1):
        part.cylinder(STEEL, (side * .30, 0, -.08), (side * .42, 0, -.08), .175,
                      segments=16)
        part.cylinder(BRASS, (side * .41, 0, -.08), (side * .44, 0, -.08), .13,
                      segments=14)
        part.bolts(STEEL, (side * .43, -.11, .03), (side * .43, .11, .03), 3, .014,
                   (side, 0, 0))
        part.box(HAZARD, (side * .30, -.24, -.14), (.13, .07, .075), .004, uv_scale=.22)
    part.pipe(RUBBER, [(-.18, -.20, -.02), (.0, -.28, -.10), (.18, -.20, -.02)],
              .024)
    hexabox(part, PAINT, (0, -.24), -.20, .0, (.58, .20), (.50, .16))


def thigh(part):
    # hip clevis and ball joint
    for side in (-1, 1):
        part.box(STEEL, (side * .115, .01, -.07), (.055, .34, .18), .008)
        part.bolts(EDGE, (side * .145, -.10, -.02), (side * .145, -.10, -.14), 2,
                   .012, (side, 0, 0))
    part.cylinder(STEEL, (-.16, .01, 0), (.16, .01, 0), .125, segments=14)
    part.cylinder(EDGE, (-.17, .01, 0), (-.15, .01, 0), .09, segments=12)
    # thigh: broad at the hip, tightening to the knee, with an outer plate
    hexabox(part, PAINT, (0, .01), -.14, -.60, (.40, .44), (.30, .35))
    hexabox(part, PAINT, (0, .02), -.60, -.72, (.30, .35), (.26, .31))
    for side in (-1, 1):
        hexabox(part, PAINT, (side * .175, .02), -.18, -.56, (.05, .32), (.045, .26))
        part.bolts(STEEL, (side * .20, -.09, -.24), (side * .20, -.09, -.50), 3,
                   .013, (side, 0, 0))
        part.box(HAZARD, (side * .19, .02, -.60), (.035, .20, .085), .004, uv_scale=.26)
    # hydraulic ram down the front, return spring behind
    part.cylinder(STEEL, (0, .205, -.17), (0, .17, -.36), .052, segments=10)
    part.cylinder(BRASS, (0, .165, -.34), (0, .13, -.62), .028, segments=10)
    part.cylinder(STEEL, (0, -.17, -.18), (0, -.15, -.34), .046, segments=10)
    part.pipe(RUBBER, [(0, -.16, -.20), (0, -.19, -.42), (0, -.15, -.62)], .021)
    # knee: compact axle with a bolt hub and a cap plate
    part.cylinder(STEEL, (-.125, .01, -.755), (.125, .01, -.755), .115,
                  segments=16)
    for side in (-1, 1):
        part.cylinder(EDGE, (side * .125, .01, -.755), (side * .15, .01, -.755),
                      .075, segments=12)
        part.bolts(EDGE, (side * .152, -.05, -.755), (side * .152, .07, -.755), 3,
                   .011, (side, 0, 0))
    hexabox(part, PAINT, (0, .11), -.70, -.79, (.20, .10), (.16, .08))


def shin(part):
    part.cylinder(STEEL, (-.115, .01, 0), (.115, .01, 0), .105, segments=16)
    hexabox(part, PAINT, (0, .01), -.10, -.66, (.34, .38), (.24, .28))
    hexabox(part, PAINT, (0, .01), -.66, -.76, (.24, .28), (.20, .24))
    # knee shield hanging over the joint
    hexabox(part, PAINT, (0, .13), -.02, -.30, (.20, .09), (.23, .13),
            shift=(0, .02))
    part.bolts(EDGE, (-.07, .185, -.10), (.07, .185, -.10), 2, .012, (0, 1, 0))
    # calf radiator with louvres
    part.box(STEEL, (0, -.17, -.40), (.20, .11, .36), .008)
    part.louvres(EDGE, (0, -.228, -.40), .16, .30, 5, .03)
    # outer plate and hazard flash
    for side in (-1, 1):
        hexabox(part, PAINT, (side * .135, .02), -.16, -.58, (.05, .26), (.045, .20))
        part.box(HAZARD, (side * .155, .02, -.50), (.035, .18, .095), .004, uv_scale=.26)
    # ankle fork and pivot
    for side in (-1, 1):
        part.box(STEEL, (side * .10, .02, -.80), (.05, .20, .22), .008)
        part.bolts(EDGE, (side * .128, -.04, -.72), (side * .128, -.04, -.86), 2,
                   .011, (side, 0, 0))
    part.cylinder(STEEL, (-.14, .03, -.88), (.14, .03, -.88), .08, segments=12)
    part.cylinder(BRASS, (0, -.15, -.14), (0, -.11, -.64), .027, segments=10)
    part.pipe(RUBBER, [(.09, -.10, -.14), (.11, -.15, -.40), (.07, -.11, -.68)],
              .018)


def foot(part):
    # sole, tread blocks and toe cleats
    hexabox(part, STEEL, (0, .04), -.139, -.070, (.42, .66), (.36, .58))
    for y in (-.20, -.02, .17):
        part.box(RUBBER, (0, y, -.126), (.36, .12, .034), .006)
    for side in (-1, 1):
        part.box(STEEL, (side * .17, .26, -.055), (.07, .18, .08), .006)
    # ankle tower
    hexabox(part, STEEL, (0, .0), -.075, .075, (.25, .30), (.19, .22))
    part.cylinder(STEEL, (-.135, .02, -.01), (.135, .02, -.01), .075, segments=12)
    for side in (-1, 1):
        part.bolts(EDGE, (side * .10, -.04, .05), (side * .10, -.04, -.05), 2,
                   .010, (side, 0, 0))
    # toe plate and heel spur
    hexabox(part, PAINT, (0, .31), -.105, -.03, (.36, .17), (.28, .10),
            shift=(0, .02))
    part.box(HAZARD, (0, .30, -.088), (.30, .12, .014), .003)
    part.box(STEEL, (0, -.26, -.10), (.30, .14, .095), .008)
    part.box(STEEL if False else STEEL, (0, -.33, -.06), (.22, .07, .10), .006)


def cannon(part):
    hexabox(part, PAINT, (0, .12), -.16, .16, (.30, .40), (.27, .34))
    part.cylinder(STEEL, (0, .04, 0), (0, .34, 0), .135, segments=16)
    part.cylinder(STEEL, (0, .30, 0), (0, .58, 0), .098, segments=16)
    part.cylinder(EDGE, (0, .40, 0), (0, .86, 0), .075, segments=14)
    part.cylinder(EDGE, (0, .86, 0), (0, 1.06, 0), .063, segments=14)
    for y in (.62, .80, .96):
        part.cylinder(STEEL, (0, y, 0), (0, y + .028, 0), .072, segments=14)
    part.cylinder(STEEL, (0, 1.03, 0), (0, 1.21, 0), .098, segments=14)
    for side in (-1, 1):
        part.box(STEEL, (side * .08, 1.12, 0), (.035, .14, .12), .004)
    # sights, feed, ejection chute
    part.box(STEEL, (.10, .16, .20), (.07, .12, .06), .006)
    part.box(GLASS, (.10, .225, .20), (.05, .012, .04), .003)
    part.box(BRASS, (-.17, .10, -.02), (.11, .20, .18), .010)
    part.box(STEEL, (-.10, .06, -.17), (.10, .10, .06), .006)
    part.pipe(RUBBER, [(-.20, .16, -.06), (-.24, .26, -.02)], .022)
    part.bolts(EDGE, (-.12, .0, .17), (.12, .0, .17), 3, .014, (0, 0, 1))


def rocket(part):
    hexabox(part, PAINT, (0, .28), -.17, .17, (.46, .64), (.42, .58))
    part.box(STEEL, (0, .06, 0), (.30, .16, .26), .010)
    for z in (-.02, .095):
        for x in (-.135, 0, .135):
            part.cylinder(STEEL, (x, .46, z), (x, .70, z), .058, segments=12)
            part.cylinder(EDGE, (x, .69, z), (x, .715, z), .052, segments=12)
            part.sphere(RUBBER, (x, .52, z), (.038, .02, .038), segments=8, rings=4)
    part.box(HAZARD, (-.235, .28, -.02), (.012, .48, .07), .004)
    part.box(HAZARD, (.235, .28, -.02), (.012, .48, .07), .004)
    part.bolts(EDGE, (-.19, .02, .18), (.19, .02, .18), 4, .014, (0, 0, 1))
    part.box(BRASS, (.20, .10, .16), (.05, .16, .05), .004)


# ---------------------------------------------------------------------- cover
def wall(part):
    hexabox(part, CONCRETE, (0, 0), -.02, 1.84, (.80, 1.74), (.64, 1.58))
    hexabox(part, CONCRETE, (0, 0), 1.84, 2.05, (.68, 1.62), (.54, 1.46))
    for side in (-1, 1):
        hexabox(part, CONCRETE, (0, side * .70), -.02, 1.32, (.86, .17),
                (.74, .13))
        part.box(STEEL, (0, side * .745, .08), (.62, .05, .10), .006)
    part.box(STEEL, (0, 0, .045), (.88, 1.80, .09), .010)
    for z, w, d in ((.62, .84, 1.72), (1.30, .76, 1.64)):
        part.box(HAZARD, (0, 0, z), (w, d, .22), .010, uv_scale=2.4)
    # rust weeping from the base
    for side in (-1, 1):
        part.box(CONCRETE, (side * .34, 0, .12), (.03, 1.50, .22), .006)

def rubble(part):
    random.seed(19)
    for i in range(7):
        cx = random.uniform(-.30, .30)
        cy = random.uniform(-.34, .34)
        z1 = random.uniform(.09, .30)
        w = random.uniform(.14, .30)
        d = random.uniform(.12, .26)
        low = [(cx - w / 2, cy - d / 2, 0), (cx + w / 2, cy - d / 2, 0),
               (cx + w / 2, cy + d / 2, 0), (cx - w / 2, cy + d / 2, 0)]
        high = [(p[0] + random.uniform(-.05, .05), p[1] + random.uniform(-.05, .05),
                 z1 * random.uniform(.7, 1.0)) for p in low]
        part.hexa(CONCRETE if i % 3 else HAZARD, low + high)
    for i in range(3):
        angle = random.uniform(0, 6.28)
        x, y = math.cos(angle) * .22, math.sin(angle) * .22
        part.pipe(STEEL, [(x, y, .02), (x + .06, y + .05, .16),
                          (x + .16, y + .02, .22)], .012)
    part.box(STEEL, (.05, -.22, .04), (.34, .22, .05), .008)


# ----------------------------------------------------------------------- yard
def yard(part):
    random.seed(270)
    # ballast shoulders under each track, coarser and darker than the yard floor
    for track in (-5.45, 5.70):
        low = [(-17, track - 1.75, -.017), (17, track - 1.75, -.017),
               (17, track + 1.75, -.017), (-17, track + 1.75, -.017)]
        high = [(-17, track - 1.16, .014), (17, track - 1.16, .014),
                (17, track + 1.16, .014), (-17, track + 1.16, .014)]
        part.hexa(BALLAST, low + high, uv_scale=0.75)
    # two tracks: sleepers, chairs, rails
    for track in (-5.45, 5.70):
        for i in range(-30, 31):
            x = i * .56
            part.box(TIMBER, (x, track, .02), (.20, 1.44, .07), .010,
                     rotation=random.uniform(-.02, .02))
        for dy in (-.46, .46):
            part.box(STEEL, (0, track + dy, .075), (34, .13, .08), .008)
            part.box(EDGE, (0, track + dy, .125), (34, .085, .055), .006)
            for i in range(-30, 31):
                part.box(STEEL, (i * .56, track + dy, .095), (.09, .18, .03), .004)
    # catenary masts with cross arms, insulators and sagging wire
    masts = [(-11.5, 7.0), (-7.7, 7.1), (5.8, 7.0), (10.7, 7.2)]
    for x, y in masts:
        part.box(CONCRETE, (x, y, .12), (.80, .64, .26), .012)
        part.cylinder(STEEL, (x, y, .24), (x, y, 2.55), .065, segments=12)
        part.box(STEEL, (x, y - .06, 2.44), (.55, .10, .07), .006)
        for sy in (-.30, .30):
            part.cylinder(BRASS, (x + sy, y - .10, 2.32), (x + sy, y - .10, 2.42),
                          .045, segments=8)
        part.bolts(STEEL, (x - .05, y, 1.4), (x + .05, y, 1.4), 2, .014, (0, -1, 0))
    for i in range(len(masts) - 1):
        x0 = masts[i][0]
        x1 = masts[i + 1][0]
        y = masts[i][1] - .10
        sag = .16
        a = (x0, y, 2.30)
        b = (x1, y, 2.30)
        mid = ((x0 + x1) / 2, y, 2.30 - sag)
        part.pipe(STEEL, [a, mid, b], .012)
    # buffer stops at both track ends
    for x, y in ((-13.4, -5.45), (13.4, 5.70)):
        part.box(CONCRETE, (x, y, .18), (.60, 1.70, .34), .012)
        for dy in (-.46, .46):
            part.cylinder(STEEL, (x - .34, y + dy, .62), (x + .10, y + dy, .62),
                          .17, segments=14)
            part.box(STEEL, (x - .42, y + dy, .62), (.10, .24, .34), .008)
    # drums, spools, crates and junk
    spots = [(-9.4, -3.1), (-8.9, -2.4), (8.7, 2.6), (9.3, 3.2), (2.1, 3.1),
             (-3.4, 3.4), (-3.0, 2.8), (12.4, -1.8)]
    for x, y in spots:
        h = .58
        part.cylinder(STEEL, (x, y, .01), (x, y, h), .22, segments=16)
        for z in (.14, .32, .48):
            part.cylinder(EDGE, (x, y, z), (x, y, z + .02), .232, segments=16)
        part.cylinder(STEEL, (x, y, h), (x, y, h + .03), .21, segments=16)
        part.box(HAZARD, (x + .11, y, .24), (.24, .30, .06), .004, uv_scale=.7,
                 rotation=random.uniform(0, 3.14))
    for x, y in ((-6.2, 3.9), (6.9, -3.6), (11.6, 4.4)):
        part.cylinder(STEEL, (x - .22, y, .30), (x + .22, y, .30), .55, segments=16)
        for side in (-1, 1):
            part.cylinder(EDGE, (x + side * .22, y, .30), (x + side * .26, y, .30),
                          .62, segments=16)
    for x, y, w in ((-1.6, -4.0, .55), (-1.3, -3.5, .50), (4.2, 4.6, .62),
                    (11.0, -4.6, .58)):
        part.box(TIMBER, (x, y, w / 2), (w, w * .9, w), .012,
                 rotation=random.uniform(0, 3.14))
        part.box(STEEL, (x, y, w * .58), (w * 1.02, w * .92, .035), .004)
    # signal lamps
    for x, y, face in ((-12.6, -1.6, 1), (12.8, 1.4, -1)):
        part.cylinder(STEEL, (x, y, .0), (x, y, 2.1), .055, segments=10)
        part.box(STEEL, (x, y, 2.2), (.22, .18, .30), .010)
        part.box(LAMP, (x + face * .10, y, 2.26), (.03, .12, .09), .004)
        part.box(LAMP, (x + face * .10, y, 2.13), (.03, .12, .09), .004)
    # ballast and coal heaps behind the tracks
    for i in range(7):
        x = random.uniform(-13, 13)
        y = random.choice((-1, 1)) * random.uniform(6.2, 8.2)
        a = random.uniform(.34, .70)
        part.hexa(RUBBER, [(x - a, y - a, .0), (x + a, y - a, .0),
                             (x + a, y + a, .0), (x - a, y + a, .0),
                             (x - a * .55, y - a * .6, a * .55),
                             (x + a * .55, y - a * .6, a * .55),
                             (x + a * .55, y + a * .6, a * .55),
                             (x - a * .55, y + a * .6, a * .55)], uv_scale=.7)
    for i in range(24):
        x = random.uniform(-13.5, 13.5)
        y = random.choice((-1, 1)) * random.uniform(2.8, 8.4)
        s = random.uniform(.06, .18)
        part.box(STEEL if i % 3 else CONCRETE, (x, y, s * .5), (s, s * .8, s),
                 .004, rotation=random.uniform(0, 3.14))
    # gantry crane on the back edge, pure silhouette for scale
    for side in (-1, 1):
        part.box(STEEL, (side * 5.9, 9.8, 3.1), (.52, .52, 6.2), .014)
        part.box(CONCRETE, (side * 5.9, 9.8, .14), (1.30, 1.30, .28), .012)
        part.box(STEEL, (side * 5.9, 9.8, 6.05), (.9, .9, .34), .012)
    part.box(STEEL, (0, 9.8, 6.35), (12.6, .62, .70), .014)
    part.box(EDGE, (0, 9.8, 5.95), (12.6, .40, .12), .008)
    part.box(STEEL, (1.8, 9.8, 5.62), (.95, 1.05, .78), .012)
    part.cylinder(STEEL, (1.8, 9.8, 5.2), (1.8, 9.8, 3.6), .035, segments=8)
    part.box(STEEL, (1.8, 9.8, 3.5), (.5, .34, .5), .010)
    part.pipe(STEEL, [(-5.9, 9.8, 4.2), (0, 9.72, 4.05), (5.9, 9.8, 4.2)], .05)
    # fence posts along the top edge with wire runs
    for i in range(-13, 14, 2):
        part.cylinder(STEEL, (i, 8.9, .0), (i, 8.9, 1.15), .035, segments=8)
    for z in (.45, .85, 1.1):
        part.box(STEEL, (0, 8.9, z), (27, .02, .02), .004)


def surface(part):
    part.face(CONCRETE, [(-22, -17, -.017), (22, -17, -.017),
                         (22, 17, -.017), (-22, 17, -.017)], (0, 0, 1), uv_scale=3.7)


# --------------------------------------------------------------------- export
def build():
    textures = texlib.bake_all(TEXDIR, force='--force' in sys.argv,
                               sizes={'paint': 640, 'steel': 512,
                                      'concrete': 512, 'cinders': 1024,
                                      'hazard': 256, 'rubber': 256})
    out = gltf.Writer()
    tex = {}
    for name, maps in textures.items():
        tex[name] = {
            'albedo': out.texture(maps['albedo'], name + '_albedo'),
            'orm': out.texture(maps['orm'], name + '_orm'),
            'normal': out.texture(maps['normal'], name + '_normal'),
        }

    def textured(name, key, metallic=1.0, roughness=1.0, colour=(1, 1, 1)):
        maps = tex[key]
        return out.material(name, base=maps['albedo'], orm=maps['orm'],
                            normal=maps['normal'], metallic=metallic,
                            roughness=roughness, colour=colour)

    mats = {
        'paint_blue': textured('Saltline enamel', 'paint_blue'),
        'paint_red': textured('Oxide enamel', 'paint_red'),
        STEEL: textured('Oxidised steel', 'steel', 1.0, .9),
        EDGE: textured('Machined gunmetal', 'steel', 1.0, .82, (.92, .92, .88)),
        CONCRETE: textured('Shuttered concrete', 'concrete', 1.0, 1.0),
        HAZARD: textured('Hazard paint', 'hazard', 1.0, .9),
        TIMBER: textured('Creosote timber', 'timber', 0, 1.0),
        BALLAST: textured('Track ballast', 'cinders', 1.0, .95, (.80, .77, .72)),
        RUBBER: textured('Soot and rubber', 'rubber', 1.0, 1.0),
        BRASS: out.material('Worn brass', colour=(.44, .29, .11), metallic=.92,
                            roughness=.36),
        GLASS: out.material('Honey vision glass', colour=(.30, .15, .04),
                            emissive=(.42, .17, .045), metallic=.25, roughness=.18),
        LAMP: out.material('Signal lens', colour=(.18, .06, .02),
                           emissive=(1.0, .34, .10), metallic=0, roughness=.5),
        'cinders': textured('Rail yard cinders', 'cinders', 1.0, 1.0),
    }

    stain_texture = out.texture(texlib.stain('stain', 512), 'stain')
    mats[STAIN] = out.material('Diesel stain', base=stain_texture, metallic=0,
                               roughness=.38, alpha='BLEND')
    cache = {}

    def part_mesh(name, builder, mapping):
        part = Part(name)
        builder(part)
        primitives = []
        for key, bucket in part.buckets.items():
            material = mapping.get(key, mats.get(key))
            if material is None:
                raise SystemExit('unmapped material ' + key)
            primitives.append({
                'key': (builder.__name__, key),
                'material': material,
                'verts': bucket['verts'],
                'normals': bucket['normals'],
                'uvs': bucket['uvs'],
                'tangents': bucket['tangents'],
                'indices': bucket['indices'],
            })
        return out.mesh(name, primitives, cache)

    hull_map = {STEEL: mats[STEEL], PAINT: mats['paint_blue']}
    hull_map_red = dict(hull_map, **{PAINT: mats['paint_red']})
    parts = {}
    for label, mapping in (('Player', hull_map), ('Rival', hull_map_red)):
        parts[label + 'Hull'] = part_mesh(label + 'Hull', hull, mapping)
        parts[label + 'Upper'] = part_mesh(label + 'Upper', thigh, mapping)
        parts[label + 'Lower'] = part_mesh(label + 'Lower', shin, mapping)
        parts[label + 'Foot'] = part_mesh(label + 'Foot', foot, mapping)
    single = {
        'Pelvis': pelvis, 'Cannon': cannon, 'Rocket': rocket,
        'Wall': wall, 'Rubble': rubble,
    }
    for name, builder in single.items():
        parts[name] = part_mesh(name, builder,
                                {PAINT: mats['paint_blue']})

    # ground and yard, authored in world space with identity child nodes
    ground = Part('Surface')
    surface(ground)
    ground_prim = [{
        'key': ('Surface', CONCRETE),
        'material': mats['cinders'],
        'verts': ground.buckets[CONCRETE]['verts'],
        'normals': ground.buckets[CONCRETE]['normals'],
        'uvs': ground.buckets[CONCRETE]['uvs'],
        'tangents': ground.buckets[CONCRETE]['tangents'],
        'indices': ground.buckets[CONCRETE]['indices'],
    }]
    ground_mesh = out.mesh('Surface', ground_prim)
    yard_mesh = part_mesh('Yard', yard, {PAINT: mats['paint_blue']})

    surface_node = out.node('Surface')
    ground_child = out.node('SurfaceMesh', mesh=ground_mesh)
    yard_node = out.node('Yard')
    yard_child = out.node('YardMesh', mesh=yard_mesh)
    out.nodes[surface_node]['children'] = [ground_child]
    out.nodes[yard_node]['children'] = [yard_child]

    for name, mesh in parts.items():
        out.root(out.node(name, mesh=mesh))
    out.root(surface_node)
    out.root(yard_node)

    path = os.path.join(ASSETS, 'saltline.glb')
    size = out.write(path)
    tris = sum(out.accessors[prim['indices']]['count'] // 3
               for mesh in out.meshes for prim in mesh['primitives'])
    print('wrote %s  %.1f MB  meshes=%d  triangles=%d' % (
        path, size / 1e6, len(out.meshes), tris))


if __name__ == '__main__':
    build()
