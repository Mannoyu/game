"""Run with blender -b --factory-startup -P art-source/export_table.py."""
import bpy
import bmesh
from pathlib import Path
from math import cos, radians, sin, sqrt
from mathutils import Vector
from mathutils.bvhtree import BVHTree

project = Path(__file__).resolve().parents[1]
bpy.ops.wm.open_mainfile(filepath=str(project / 'art-source/Royal.blend'))
# These values are surface IDs in ClubSurface.effect.
materials = ['Tour cloth', 'Cushion', 'Wood long', 'Wood short', 'Champagne',
             'Highlights', 'Bronze', 'Gunmetal', 'Pebble leather', 'Void', 'Thread']
scene = bpy.context.scene

carcass, rails, fittings = list(scene.collection.children)[:3]
# Continue the pocket bore below the top laminate through the support and bands.
for obj in carcass.objects:
    for modifier in obj.modifiers:
        if modifier.type == 'BOOLEAN' and modifier.object:
            modifier.object.dimensions.z = 5


def cushion_profile(obj):
    # Sweep the rubber between the two actual bores. A cylindrical cut through
    # the old bevel can erase a whole long rail. Build the radii directly instead.
    end_rail = obj.dimensions.x > obj.dimensions.y
    first = obj.data.vertices[0].co
    sign = 1 if (first.y if end_rail else first.x) > 0 else -1
    if end_rail:
        start, stop = -5.93, 5.93
    else:
        start, stop = (-11.93, 0) if first.y < 0 else (0, 11.93)
    # Keep the nose at x=6 or y=12, 0.635 ball diameters above the bed.
    profile = [(.16,-.5), (.009,.087), (0,.122), (0,.135), (.007,.15),
               (.022,.164), (.05,.176), (.141,.19), (.45,.201), (.503,.197),
               (.565,.177), (.58,.152), (.58,-.5)]
    sections = (0, .013, .038, .072, .125, .19, .28, .39, .54)
    points, quads = [], []
    for end, direction, offsets in ((start, 1, sections), (stop, -1, reversed(sections))):
        for offset in offsets:
            for depth, height in profile:
                across = sign * ((12 if end_rail else 6) + depth)
                radius = .887 + offset
                along = end + direction * sqrt(radius**2 - (.07 + depth)**2)
                # The cloth wraps down the end as it meets the sloping leather.
                fold = max(0, 1 - offset / .39)**2 * max(0, 1 - depth / .37)
                z = height - (height + .5) * .61 * fold
                points.append((along, across, z) if end_rail else (across, along, z))
    count = len(profile)
    for base in range(0, len(points)-count, count):
        for i in range(count):
            a, b = base + i, base + (i+1) % count
            quads.append((a, b, b + count, a + count))
    quads.extend([tuple(range(count)), tuple(reversed(range(len(points)-count, len(points))))])
    shell = bpy.data.meshes.new('Wrapped rail')
    shell.from_pydata(points, [], quads)
    shell.materials.append(obj.data.materials[0])
    obj.modifiers.clear()
    obj.data = shell


# Cut the slot into the head instead of laying a black rectangle on its face.
# Each matching pair shares a centre in the fittings collection.
slots = {tuple(o.location.xy): o for o in fittings.objects if o.data.materials[0].name == 'Gunmetal'}
for obj in fittings.objects:
    if obj.data.materials[0].name != 'Highlights' or tuple(obj.location.xy) not in slots:
        continue
    cutter = slots[tuple(obj.location.xy)]
    obj.location.z = .297
    cutter.location.z = .319
    cutter.scale.z = 3.6
    cutter.rotation_euler.z += .54 * sin(obj.location.x * 17 + obj.location.y * 3)
    for modifier in list(cutter.modifiers):
        cutter.modifiers.remove(modifier)
    slot = obj.modifiers.new('Recessed driver slot', 'BOOLEAN')
    slot.operation = 'DIFFERENCE'
    slot.object = cutter
    obj.modifiers.move(len(obj.modifiers) - 1, 0)


# Two shallow turned grooves. Let the shader darken the groove at each centre.
def cut_reveal(bm):
    for level in (-.603, -.572, -.541, -.494, -.475, -.457):
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:],
                               plane_co=(0, 0, level), plane_no=(0, 0, 1), dist=.00001)
    bm.normal_update()
    for vertex in bm.verts:
        if -.59 < vertex.co.z < -.55:
            vertex.co -= vertex.normal * .016
        elif -.49 < vertex.co.z < -.46:
            vertex.co -= vertex.normal * .009
    bm.normal_update()


parts = []
for collection in (carcass, rails, fittings):
    for obj in collection.objects:
        if obj.hide_render or obj.type != 'MESH':
            continue
        surface = obj.data.materials[0].name
        if surface not in materials:
            continue
        if surface == 'Void':
            obj.location.z = -2.34
        if surface == 'Cushion':
            cushion_profile(obj)
        finish = .5
        if collection == rails and surface == 'Highlights':
            finish = .375  # Pearl sights, distinct from polished brass
        if collection == fittings:
            if surface == 'Gunmetal':
                continue  # The slot cutters are not display geometry.
            if surface == 'Champagne':
                finish = 0  # Satin casting
            elif surface in ('Bronze', 'Highlights'):
                finish = .25 if obj.location.z > .2 else .125  # Screw or rolled lip
        for modifier in list(obj.modifiers):
            if modifier.type == 'BEVEL':
                if finish == .25:
                    modifier.width = .005 if surface == 'Highlights' else .008
                    modifier.segments = 1
                elif modifier.width < .016 and surface not in ('Tour cloth', 'Pebble leather') and finish != .375:
                    obj.modifiers.remove(modifier)
                else:
                    # Preserve the rounded cushion nose and broad polished rail edges.
                    modifier.segments = 4 if modifier.width >= .045 else 2
        parts.append((obj, materials.index(surface), finish))

# Bake the pocket subtractions first. Dissolve coplanar cuts and subpixel arcs.
deps = bpy.context.evaluated_depsgraph_get()
positions, faces, ids = [], [], []
hardware = {}
for obj, surface, finish in parts:
    bm = bmesh.new()
    bm.from_mesh(obj.evaluated_get(deps).data)
    bm.transform(obj.matrix_world)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=.00025)
    bmesh.ops.dissolve_limit(bm, angle_limit=radians(1.0), verts=bm.verts[:], edges=bm.edges[:])
    if surface == 1:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    elif finish == 0:
        cut_reveal(bm)
    elif finish == .25:
        # These fasteners span only a few pixels in play. Merge short arcs but keep the slot.
        bmesh.ops.dissolve_limit(bm, angle_limit=radians(12), verts=bm.verts[:], edges=bm.edges[:])
    elif finish == .5 and surface in (4, 5, 6, 8, 9) and len(bm.verts) > 90:
        bmesh.ops.dissolve_limit(bm, angle_limit=radians(4.5), verts=bm.verts[:], edges=bm.edges[:])
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    # Bottom faces cannot be seen from the rail-height-limited orbit.
    bottom = [f for f in bm.faces if f.normal.z < -.98]
    bmesh.ops.delete(bm, geom=bottom, context='FACES')
    if not bm.faces:
        bm.free()
        continue
    bm.verts.index_update()
    offset = len(positions)
    positions.extend(tuple(v.co) for v in bm.verts)
    for face in bm.faces:
        faces.append(tuple(offset+v.index for v in face.verts))
        if finish != .5:
            hardware[len(ids)] = finish
        ids.append(surface)
    bm.free()

# One unit is one ball diameter. A 57.15 mm ball puts the slate 742 mm above the floor.
# Revolve the metal ferrules, reeded legs and leather drop pockets.
def turn(x, y, profile, sides, fluting=0):
    start = len(positions)
    for radius, level, _ in profile:
        for i in range(sides):
            angle = 2 * i * 3.14159265 / sides
            r = radius + fluting * cos(angle * 12)
            positions.append((x + r * cos(angle), y + r * sin(angle), level))
    for ring, (_, _, material) in enumerate(profile[1:]):
        offset = start + ring * sides
        for i in range(sides):
            a, b = offset + i, offset + (i + 1) % sides
            faces.extend(((a, b, b + sides), (a, b + sides, a + sides)))
            ids.extend((material, material))


def apron(x, y, length, across):
    # Routed side panel with a brass fillet and a rebated lower edge.
    section = [(0, -3.96, 7), (.19, -3.96, 7), (.265, -3.89, 6), (.265, -3.76, 4),
               (.20, -3.69, 6), (.20, -2.12, 2 if across else 3), (.27, -2.06, 6),
               (.27, -1.98, 5), (.22, -1.93, 6), (.24, -1.68, 7), (-.28, -1.68, 7), (-.28, -3.96, 7)]
    offset = len(positions)
    for depth, level, _ in section:
        for sign in (-1, 1):
            along = sign * length * .5
            if across:
                positions.append((x + depth, along, level))
            else:
                positions.append((-along, y + depth, level))
    for i, (_, _, material) in enumerate(section):
        a, b = offset + 2 * (i - 1 if i else len(section) - 1), offset + 2 * i
        faces.extend(((a, a + 1, b), (a + 1, b + 1, b)))
        ids.extend((material, material))


for x in (-5.32, 5.32):
    for y in (-10.85, 10.85):
        turn(x, y, [(.9, -13.5, 7), (1.04, -13.42, 7), (1.08, -13.29, 6),
                    (1.08, -13.16, 5), (.98, -13.09, 4), (.76, -13.06, 7),
                    (.76, -12.62, 6), (.94, -12.56, 5), (.94, -12.28, 4),
                    (.86, -12.2, 6)], 20)
        turn(x, y, [(.82, -12.25, 2), (1.17, -5.08, 2), (1.19, -4.82, 2)], 48, .033)
        turn(x, y, [(1.17, -5.13, 7), (1.26, -5.07, 5), (1.26, -4.91, 4),
                    (1.20, -4.85, 6), (1.43, -4.48, 7), (1.55, -4.42, 4),
                    (1.55, -4.29, 5), (1.46, -4.22, 6), (1.46, -1.68, 7)], 20)

for sign in (-1, 1):
    # Rotate the opposite apron as a unit so its bevels still face outwards.
    start = len(positions)
    apron(6.99, 0, 24.25, True)
    apron(0, 12.44, 14.46, False)
    positions[start:] = [(sign*x, sign*y, z) for x, y, z in positions[start:]]
    for y in (-11.93, 0, 11.93):
        # The liner winds down on the inside. Radius remains larger than a ball.
        turn(sign * 5.93, y, [(.784, -.458, 8), (.788, -.62, 8), (.772, -.69, 6),
                             (.756, -.73, 7), (.744, -.78, 8), (.749, -.84, 8),
                             (.733, -1.44, 8), (.675, -1.55, 7), (.65, -2.13, 8),
                             (.52, -2.32, 9)], 32)

mesh = bpy.data.meshes.new('Table')
mesh.from_pydata(positions, [], faces)
mesh.update()
# Share normals along bevels and pocket arcs. Keep sharp edges on planar panels.
for face in mesh.polygons:
    face.use_smooth = True
mesh.set_sharp_from_angle(angle=radians(49))
bpy.ops.object.select_all(action='DESELECT')
table = bpy.data.objects.new('Table', mesh)
scene.collection.objects.link(table)
table.select_set(True)
bpy.context.view_layer.objects.active = table
# Keep long flat surfaces planar while rolling the highlights over each bevel.
weighted = table.modifiers.new('Rail normals', 'WEIGHTED_NORMAL')
weighted.keep_sharp = True
weighted.weight = 35
bpy.ops.object.modifier_apply(modifier=weighted.name)
mesh = table.data

# A continuous lathed profile prevents the lip from reflecting each triangle as a
# separate facet. The two sloping ends keep the normals of the leather transition.
custom = [loop.vector.copy() for loop in mesh.corner_normals]
for i, finish in hardware.items():
    if finish != .125 or ids[i] != 5:
        continue
    for index in mesh.polygons[i].loop_indices:
        x, y, z = mesh.vertices[mesh.loops[index].vertex_index].co
        if z < .276:
            continue
        cx = 5.93 if x > 0 else -5.93
        cy = 0 if abs(y) < 6 else (11.93 if y > 0 else -11.93)
        radial = Vector((x - cx, y - cy, 0))
        slope = radial.length - .94
        normal = radial.normalized() * slope
        normal.z = max(.001, z - .315)
        custom[index] = normal.normalized()
mesh.normals_split_custom_set(custom)
mesh.update()

# Cosine-weighted, short-range AO for screw seats, inlays, pocket rings and seams.
# The large felt polygons get a continuous cushion shadow in the shader instead.
bvh = BVHTree.FromPolygons(positions, faces, all_triangles=True)
samples = []
for i in range(40):
    radius = sqrt((i + .5) / 40)
    angle = 2.39996323 * i
    samples.append(Vector((radius * cos(angle), radius * sin(angle), sqrt(1 - radius * radius))))


def occlusion(point, normal):
    orientation = normal.to_track_quat('Z', 'Y')
    origin = point + normal * .003
    reach = .52
    blocked = 0
    for direction in samples:
        distance = bvh.ray_cast(origin, orientation @ direction, reach)[3]
        if distance is not None:
            blocked += 1 - distance / reach
    return blocked / len(samples)


# A world-space lighting map resolves the actual pocket cut-outs and cushion noses.
# Store key and fill visibility separately from ambient so all cloth colours share it.
def bake_bed():
    import numpy as np
    width, height = 256, 512
    data = np.ones((height, width, 4), dtype=np.float32)
    panels = []
    # Convert the live shader's Y-up light centres to the Blender Z-up frame.
    for centre, axis_u, axis_v in [((-3, 2, 14), (10., 5.56, 0), (-2.32, 4.18, 0)),
                                   ((16, -6, 7), (0, 0, 7), (0, 9, 0))]:
        panel = []
        for i in range(5):
            for j in range(5):
                across, along = (i - 2) / 5, (j - 2) / 5
                point = Vector(axis_u) * across + Vector(axis_v) * along
                panel.append(Vector(centre) + point)
        panels.append(panel)
    for row in range(height):
        y = 24 * ((row + .5) / height - .5)
        for col in range(width):
            x = 12 * ((col + .5) / width - .5)
            border = min(6 - abs(x), 12 - abs(y))
            if border > 1.75:
                continue
            point = Vector((x, y, -.496))
            for channel, panel in enumerate(panels):
                blocked = sum(bvh.ray_cast(point, source - point, 2.7)[0] is not None for source in panel)
                data[row, col, channel] = 1 - blocked / len(panel)
            ambient = 0
            for ray in samples:
                distance = bvh.ray_cast(point, ray, 1.75)[3]
                if distance is not None:
                    ambient += 1 - distance / 1.75
            data[row, col, 2] = 1 - ambient / len(samples)
    # Filter visibility, not albedo, so the cloth texture stays crisp under the penumbra.
    for axis in (0, 1):
        padded = np.pad(data, [(2, 2) if n == axis else (0, 0) for n in range(3)], mode='edge')
        data = sum(weight * padded.take(range(i, i + data.shape[axis]), axis=axis)
                   for i, weight in enumerate((1, 4, 6, 4, 1))) / 16
    # Fold the static area lights, window bounce and falloff into the visibility
    # map. Keep fibre, view-dependent sheen and moving lights in the live pass.
    x, z = np.meshgrid(12 * ((np.arange(width) + .5) / width - .5),
                       24 * (.5 - (np.arange(height) + .5) / height))
    pool = np.exp(-((x + 3) * .096)**2 - ((z + 2) * .064)**2)
    light = [.478,.563,.634] + pool[...,None] * [.633,.491,.388]
    window = np.exp(-((x - 4.7) * .216)**2 - ((z - 4.9) * .18)**2)
    diffuse = data[:,:,:3] @ np.array([[.489,.454,.411], [.146,.177,.208], [.365,.369,.381]])
    diffuse += window[...,None] * [.613,.426,.476]
    data[:,:,:3] = light * (.15 + .85 * diffuse) / 1.5
    image = bpy.data.images.new('Bed light', width=width, height=height, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(data.ravel())
    image.filepath_raw = str(project / 'assets/resources/Bed.png')
    image.file_format = 'PNG'
    image.save()


bake_bed()
uv = mesh.uv_layers.new(name='Surface')
baked = {}
for poly, surface in zip(mesh.polygons, ids):
    for index in poly.loop_indices:
        vertex = mesh.loops[index].vertex_index
        normal = mesh.corner_normals[index].vector
        key = (vertex, tuple(normal))
        if key not in baked:
            baked[key] = 0 if surface in (0, 9) else occlusion(mesh.vertices[vertex].co, normal)
        # U carries the material index and fractional AO. Independent of V flips on import.
        # The shader reads distance from the V midpoint so V flips preserve the finish.
        uv.data[index].uv = ((surface + .125 + .75 * baked[key]) / 16, hardware.get(poly.index, .5))

def export_sections():
    # Split after baking so neither AO nor bevel normals change at a boundary.
    # Only whole triangles inside a pocket box belong to that pocket. Long rails
    # stay in the frame, leaving six tight bounds for the engine's frustum cull.
    sections = {'Table': [], 'Slate': []}
    for poly, surface in zip(mesh.polygons, ids):
        if surface == 0:
            sections['Slate'].append(poly.index)
            continue
        name = 'Table'
        centre = poly.center
        side = 1 if centre.x > 0 else -1
        row = round(centre.y / 11.93)
        if all(positions[i][0] * side > 4.14 and abs(positions[i][1] - row * 11.93) < 1.88
               and positions[i][2] > -2.4 for i in poly.vertices):
            name = 'Pocket' + str((3 if side > 0 else 0) + row + 1)
        sections.setdefault(name, []).append(poly.index)

    table.select_set(False)
    table.name = mesh.name = 'Baking source'
    for name, polygons in sections.items():
        vertices, triangles, loops = {}, [], []
        for index in polygons:
            poly = mesh.polygons[index]
            triangles.append(tuple(vertices.setdefault(i, len(vertices)) for i in poly.vertices))
            loops.extend(poly.loop_indices)
        part = bpy.data.meshes.new(name)
        part.from_pydata([mesh.vertices[i].co for i in vertices], [], triangles, shade_flat=False)
        part.normals_split_custom_set([mesh.corner_normals[i].vector for i in loops])
        coords = part.uv_layers.new(name='Surface')
        for i, source in enumerate(loops):
            coords.data[i].uv = uv.data[source].uv
        part.update()
        obj = bpy.data.objects.new(name, part)
        scene.collection.objects.link(obj)
        obj.select_set(True)
        print(name, len(triangles))


export_sections()
bpy.ops.export_scene.gltf(filepath=str(project/'assets/resources/Table.glb'),
                          use_selection=True, export_format='GLB', export_materials='NONE',
                          export_texcoords=True, export_yup=True)
print('Table triangles',len(faces),'per surface',[ids.count(i) for i in range(len(materials))])

# A single smooth resin shell shared by all nine finishes.
bpy.ops.object.select_all(action='DESELECT')
# Analytic radial normals keep the specular reflection round at lower tessellation.
bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=26, radius=.5)
ball = bpy.context.object
ball.name = 'Ball'
ball.data.name = 'Ball'
for poly in ball.data.polygons:
    poly.use_smooth = True
ball.data.normals_split_custom_set_from_vertices([v.co.normalized() for v in ball.data.vertices])
ball.data.calc_loop_triangles()
print('Ball triangles', len(ball.data.loop_triangles))
bpy.ops.export_scene.gltf(filepath=str(project/'assets/resources/Ball.glb'),
                          use_selection=True, export_format='GLB', export_materials='NONE',
                          export_texcoords=False, export_yup=True)
