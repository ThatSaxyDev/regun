"""Run with Blender in background mode. All dimensions are in meters."""
import math
import random
from pathlib import Path

import bpy
from mathutils import Vector

OUT = Path(__file__).resolve().parents[1] / 'assets' / 'scene'
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)


def material(name, rgb, metal=0.0, rough=.7):
    result = bpy.data.materials.new(name)
    result.diffuse_color = (*rgb, 1)
    result.use_nodes = True
    bsdf = result.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Metallic'].default_value = metal
    bsdf.inputs['Roughness'].default_value = rough
    return result


steel = material('Oxidized manganese', (.085, .101, .095), .58, .44)
edge = material('Machined gunmetal', (.22, .238, .209), .72, .32)
rubber = material('Soot and rubber', (.027, .032, .028), .19)
brass = material('Worn brass', (.42, .25, .085), .56, .41)
bronze = material('Piston seals', (.16, .095, .042), .47)
glass = material('Honey vision glass', (.40, .248, .073), .35, .21)
glass.node_tree.nodes.get('Principled BSDF').inputs['Emission Color'].default_value = (.37, .15, .026, 1)
glass.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value = .55
blue = material('Saltline enamel', (.16, .27, .245), .47, .46)
red = material('Oxide enamel', (.36, .137, .078), .43, .50)
concrete = material('Coal dust concrete', (.237, .219, .176), 0, .93)
fracture = material('Exposed aggregate', (.374, .335, .268), 0, 1)
rail = material('Burnished rail steel', (.288, .247, .194), .72, .42)
sleepers = [material('Creosote ' + str(i), (.092 + i * .014, .063 + i * .01, .042 + i * .006), 0, .94) for i in range(4)]
rust = material('Corroded iron', (.243, .103, .052), .55, .73)


def group(name):
    node = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(node)
    return node


def finish(obj, surface, bevel=0, smooth=False):
    obj.data.materials.append(surface)
    if smooth:
        for poly in obj.data.polygons:
            poly.use_smooth = True
    if bevel:
        modifier = obj.modifiers.new('Machined radius', 'BEVEL')
        modifier.width = bevel
        modifier.segments = 2
        modifier = obj.modifiers.new('Weighted normals', 'WEIGHTED_NORMAL')
        modifier.keep_sharp = True
    return obj


def ellipsoid(pos, radii, surface, rotation=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, location=pos)
    obj = bpy.context.object
    obj.scale = radii
    obj.rotation_euler.x = rotation
    return finish(obj, surface, smooth=True)


def block(pos, scale, surface, bevel=.035):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
    obj = bpy.context.object
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(obj, surface, bevel)


def tube(a, b, radius, surface, taper=None, sides=16):
    start, end = Vector(a), Vector(b)
    delta = end - start
    bpy.ops.mesh.primitive_cone_add(
        vertices=sides, radius1=radius, radius2=radius if taper is None else taper,
        depth=delta.length, location=(start + end) * .5)
    obj = bpy.context.object
    obj.rotation_euler = delta.to_track_quat('Z', 'Y').to_euler()
    return finish(obj, surface, min(.015, radius * .13))


def ring(center, axis, major, minor, surface):
    bpy.ops.mesh.primitive_torus_add(major_segments=20, minor_segments=8,
        location=center, major_radius=major, minor_radius=minor)
    obj = bpy.context.object
    obj.rotation_euler = Vector(axis).to_track_quat('Z', 'Y').to_euler()
    return finish(obj, surface, smooth=True)


def contour(levels, surface, sides=12, bevel=.035):
    verts = [(cx + rx * math.cos(angle), cy + ry * math.sin(angle), z)
             for z, cx, cy, rx, ry in levels
             for angle in (2 * math.pi * i / sides for i in range(sides))]
    faces = [tuple(range(sides - 1, -1, -1))]
    for layer in range(len(levels) - 1):
        base = layer * sides
        for j in range(sides):
            k = (j + 1) % sides
            faces.append((base + j, base + k, base + sides + k, base + sides + j))
    faces.append(tuple((len(levels) - 1) * sides + i for i in range(sides)))
    mesh = bpy.data.meshes.new('Cast profile')
    mesh.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new('Cast section', mesh)
    bpy.context.collection.objects.link(obj)
    return finish(obj, surface, bevel)


def assembly(name, draw):
    root = group(name)
    before = set(bpy.context.scene.objects)
    draw()
    bpy.ops.object.select_all(action='DESELECT')
    for obj in set(bpy.context.scene.objects) - before:
        obj.select_set(True)
    if bpy.context.selected_objects:
        bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
        bpy.ops.object.convert(target='MESH')
        bpy.ops.object.join()
        bpy.context.object.parent = root
    return root


def hull(paint):
    contour([(-.19, 0, -.03, .50, .39), (-.06, 0, -.02, .69, .47),
        (.16, 0, .01, .68, .51), (.37, 0, -.06, .53, .37), (.47, 0, -.12, .32, .26)], paint)
    ellipsoid((0, -.14, .37), (.46, .34, .16), steel)
    tube((0,-.10,.43),(0,-.10,.53),.235,edge)
    for side in (-1, 1):
        x = side * .55
        ellipsoid((x, -.03, .13), (.24, .42, .245), paint, -.19)
        tube((x * .83, -.36, .19), (x * 1.02, -.43, .66), .072, steel)
        ring((x * 1.02, -.43, .64), (.16 * side, 0, 1), .065, .019, edge)
        tube((x, .28, .06), (x, .32, .24), .085, edge)
        for i in range(4):
            tube((x * .97, -.30 + i * .065, .28), (x * 1.20, -.30 + i * .065, .19), .018, steel)
        for dx in (-.085, 0, .085):
            ellipsoid((x * .67 + dx, .462, .20), (.031, .035, .039), glass)
    ellipsoid((0, .34, .142), (.40, .185, .178), steel)
    block((0, .493, .172), (.29, .048, .064), glass, .02)
    tube((-.26, -.17, .46),(-.36, -.22, .87), .019, edge)
    ellipsoid((-.36, -.22, .865), (.033, .033, .037), brass)


def pelvis():
    ellipsoid((0, 0, -.06), (.57, .315, .235), steel)
    for side in (-1, 1):
        tube((side*.34,0,-.08),(side*.65,0,-.08),.18,edge)
        ring((side*.64,0,-.08),(1,0,0),.157,.023,rubber)


def upper(paint):
    tube((0,0,0),(0,0,-.81),.14,steel,.12)
    ellipsoid((0,.013,-.31),(.21,.22,.40),paint)
    for side in (-1,1):
        tube((side*.16,-.13,-.08),(side*.118,-.13,-.64),.045,edge)
    tube((-.23,0,-.81),(.23,0,-.81),.145,steel)
    for side in (-1,1):
        ring((side*.228,0,-.81),(1,0,0),.122,.019,bronze)


def lower(paint):
    tube((0,0,.015),(0,.007,-.91),.13,steel,.09)
    contour([(-.72,0,0,.113,.12),(-.49,0,.025,.17,.18),
             (-.26,0,.026,.185,.19),(-.10,0,0,.135,.15)],paint,8)
    for side in (-1,1):
        tube((side*.13,-.116,-.18),(side*.113,-.09,-.72),.039,edge)
    ellipsoid((0, .004, -.91), (.139,.132,.122),steel)


def foot(paint):
    contour([(-.13,0,.10,.225,.33),(-.075,0,.12,.25,.36),
             (.006,0,.082,.22,.33),(.087,0,.025,.138,.198)],steel,10,.028)
    for x in (-.145, 0, .145):
        contour([(-.134,x,.32,.067,.13),(-.069,x,.34,.068,.129),
                 (-.02,x,.29,.065,.113)],edge,8,.015)
    ellipsoid((0,-.034,.051),(.14,.19,.071),paint)


def cannon():
    ellipsoid((0,.115,.015),(.157,.365,.145),steel)
    tube((0,.33,0),(0,1.13,0),.067,edge,.049)
    tube((0,.34,0),(0,.52,0),.088,steel,.075)
    for y in (.59,.84,1.08):
        ring((0,y,0),(0,1,0),.057,.015,steel)
    tube((0,1.10,0),(0,1.24,0),.075,steel)
    tube((0,1.227,0),(0,1.244,0),.043,rubber)
    for side in (-1,1):
        tube((side*.082,.14,-.074),(side*.076,.58,-.074),.03,edge)


def rocket():
    contour([(-.14,0,.27,.22,.40),(-.075,0,.27,.249,.44),
             (.10,0,.27,.25,.44),(.18,0,.21,.178,.38)],steel,8)
    for z in (-.025,.083):
        for x in (-.134,0,.134):
            tube((x,.51,z),(x,.69,z),.058,edge)
            tube((x,.68,z),(x,.702,z),.042,rubber)
    for x in (-.188,.188):
        tube((x,.04,-.068),(x,.50,-.068),.033,brass)


def wall():
    contour([(-.04,0,0,.45,.92),(.28,0,0,.43,.91),(.46,0,.0,.31,.89),
             (1.92,0,.02,.255,.84),(2.09,0,-.01,.225,.84)],concrete,8,.027)
    for sy in (-1,1):
        block((0,sy*.66,.27),(.81,.13,.54),concrete)
        tube((0,sy*.76,.60),(0,sy*.78,2.09),.033,rust)
    for x in (-.267,.267):
        for y in (-.56, .0, .56):
            ellipsoid((x,y,1.16),(.025,.06,.052),fracture)


def rubble():
    r = random.Random(38)
    for i in range(19):
        dy = r.uniform(-.83,.83)
        dx = r.uniform(-.64,.64)
        h = r.uniform(.075,.39)
        a = r.uniform(.09,.265)
        obj = contour([(0,dx,dy,a,a*.7), (h*.57,dx,dy,a*.94,a*.66),
                       (h,dx-a*.14,dy+.04,a*.48,a*.55)], fracture if i%3 == 0 else concrete,5,.013)
        obj.rotation_euler.z = r.uniform(-.20,.20)
    for y in (-.61,-.16,.48):
        tube((-.36,y,.08),(.56,y + .12,.20),.019,rust)


def ground():
    image_file = OUT / 'surface.jpg'
    ground_mat = material('Rail yard cinders', (.315, .296, .241), 0, .93)
    if image_file.exists():
        tree = ground_mat.node_tree
        image = tree.nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(str(image_file))
        tree.links.new(image.outputs['Color'], tree.nodes.get('Principled BSDF').inputs['Base Color'])
    bpy.ops.mesh.primitive_plane_add(size=2, location=(0,0,-.017))
    obj = bpy.context.object
    obj.scale = (22,17,1)
    finish(obj, ground_mat)


def yard():
    r = random.Random(270)
    for y in (-5.45, 5.70):
        for i in range(-28, 29):
            x = i*.56
            obj = block((x,y,.015), (.21,1.43,.062), r.choice(sleepers), .019)
            obj.rotation_euler.z = r.uniform(-.085,.085)
        for dy in (-.46,.46):
            block((0,y+dy,.075),(33,.119,.078),rust,.018)
            block((0,y+dy,.125),(33,.076,.051),rail,.010)
    for x in (-11.5, -7.7, 5.8, 10.7):
        y = 6.9 + r.uniform(-.1,.6)
        block((x,y,.11),(.79,.63,.26),concrete)
        tube((x,y,.23),(x+.06,y,2.35),.038,rust)
        tube((x+.06,y,2.35),(x+.08,y-.35,2.38),.03,rust)
        ellipsoid((x+.08,y-.35,2.33),(.13,.17,.077),edge)
    for x,y in [(-7.2,7.5),(7.8,8.1),(-11.2,-7.2),(10.9,-6.82)]:
        for dx,dy in ((0,0),(.57,.29),(-.43,.35)):
            tube((x+dx,y+dy,.03),(x+dx,y+dy,.57),.22,rust)
            for h in (.15,.43,.55):
                ring((x+dx,y+dy,h),(0,0,1),.216,.017,edge)
    for j in range(46):
        x,y = r.uniform(-14,14),r.choice([-1,1])*r.uniform(6.6,9.3)
        a = r.uniform(.08,.28)
        ellipsoid((x,y,.027),(a,a*.70,a*.55),fracture if j%5==0 else concrete)


for name, paint in [('Player',blue),('Rival',red)]:
    assembly(name+'Hull', lambda: hull(paint))
    assembly(name+'Upper', lambda: upper(paint))
    assembly(name+'Lower', lambda: lower(paint))
    assembly(name+'Foot', lambda: foot(paint))
for name, model in [('Pelvis',pelvis),('Cannon',cannon),('Rocket',rocket),
                    ('Wall',wall),('Rubble',rubble),('Surface',ground),('Yard',yard)]:
    assembly(name, model)

bpy.ops.export_scene.gltf(filepath=str(OUT/'saltline.glb'), export_format='GLB',
    export_yup=True, export_animations=False, export_cameras=False, export_lights=False)
