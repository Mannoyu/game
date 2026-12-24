"""Run with blender -b --factory-startup -P art-source/export_table.py."""
import bpy
import bmesh
from pathlib import Path
from math import cos, radians, sin, sqrt
from mathutils import Vector
from mathutils.bvhtree import BVHTree

project = Path(__file__).resolve().parents[1]
bpy.ops.wm.open_mainfile(filepath=str(project / 'art-source/Royal.blend'))
# These values are surface IDs in ClubSurface.effect. The table is a single draw.
materials = ['Tour cloth', 'Cushion', 'Wood long', 'Wood short', 'Champagne',
             'Highlights', 'Bronze', 'Gunmetal', 'Pebble leather', 'Void']
scene = bpy.context.scene
parts = []
for collection in list(scene.collection.children)[:3]:
    for obj in collection.objects:
        if obj.hide_render or obj.type != 'MESH':
            continue
        surface = obj.data.materials[0].name
        if surface not in materials:
            continue
        for modifier in list(obj.modifiers):
            if modifier.type == 'BEVEL':
                if modifier.width < .016:
                    obj.modifiers.remove(modifier)
                else:
                    # Preserve the rounded cushion nose and broad polished rail edges.
                    modifier.segments = 3 if modifier.width >= .045 else 2
        parts.append((obj, materials.index(surface)))

# Bake the pocket subtractions first. Dissolve coplanar cuts and subpixel arcs.
deps = bpy.context.evaluated_depsgraph_get()
positions, faces, ids = [], [], []
for obj, surface in parts:
    bm = bmesh.new()
    bm.from_mesh(obj.evaluated_get(deps).data)
    bm.transform(obj.matrix_world)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=.00025)
    bmesh.ops.dissolve_limit(bm, angle_limit=radians(1.0), verts=bm.verts[:], edges=bm.edges[:])
    if surface in (4, 5, 6, 8, 9) and len(bm.verts) > 90:
        bmesh.ops.dissolve_limit(bm, angle_limit=radians(6), verts=bm.verts[:], edges=bm.edges[:])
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
        ids.append(surface)
    bm.free()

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
        uv.data[index].uv = ((surface + .125 + .75 * baked[key]) / 16, .5)

bpy.ops.export_scene.gltf(filepath=str(project/'assets/resources/Table.glb'),
                          use_selection=True, export_format='GLB', export_materials='NONE',
                          export_texcoords=True, export_yup=True)
print('Table triangles',len(faces),'per surface',[ids.count(i) for i in range(len(materials))])

# A single smooth resin shell shared by all nine finishes.
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=22, radius=.5)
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
                          export_texcoords=True, export_yup=True)
