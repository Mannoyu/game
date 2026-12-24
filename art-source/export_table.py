"""Run with blender -b --factory-startup -P art-source/export_table.py."""
import bpy
import bmesh
from pathlib import Path
from math import radians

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
                    modifier.segments = 1 if modifier.width < .045 else 2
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
        bmesh.ops.dissolve_limit(bm, angle_limit=radians(9), verts=bm.verts[:], edges=bm.edges[:])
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
uv = mesh.uv_layers.new(name='Surface')
for poly, surface in zip(mesh.polygons, ids):
    for index in poly.loop_indices:
        uv.data[index].uv = ((surface + .5) / 16, .5)

bpy.ops.object.select_all(action='DESELECT')
table = bpy.data.objects.new('Table', mesh)
scene.collection.objects.link(table)
table.select_set(True)
bpy.context.view_layer.objects.active = table
bpy.ops.export_scene.gltf(filepath=str(project/'assets/resources/Table.glb'),
                          use_selection=True, export_format='GLB', export_materials='NONE',
                          export_texcoords=True, export_yup=True)
print('Table triangles',len(faces),'per surface',[ids.count(i) for i in range(len(materials))])

# 840 triangles keep the silhouette smooth at close range.
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16, radius=.5)
ball = bpy.context.object
ball.name = 'Ball'
ball.data.name = 'Ball'
for poly in ball.data.polygons:
    poly.use_smooth = True
bpy.ops.export_scene.gltf(filepath=str(project/'assets/resources/Ball.glb'),
                          use_selection=True, export_format='GLB', export_materials='NONE',
                          export_texcoords=True, export_yup=True)
