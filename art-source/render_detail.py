"""Render the exported playing table using Royal.blend's Cycles finishes for the pause artwork."""
from mathutils import Vector
from pathlib import Path
import bpy

project = Path(__file__).resolve().parents[1]
bpy.ops.wm.open_mainfile(filepath=str(project / 'art-source/Royal.blend'))
scene = bpy.context.scene
for collection in list(scene.collection.children)[:3]:
    collection.hide_render = True

# Recover the surface assignments packed by export_table.py. Keep the source unmodified.
bpy.ops.import_scene.gltf(filepath=str(project / 'assets/resources/Table.glb'))
table = next(obj for obj in bpy.context.selected_objects if obj.type == 'MESH')
table.data.materials.clear()
for name in ['Tour cloth', 'Cushion', 'Wood long', 'Wood short', 'Champagne', 'Highlights',
             'Bronze', 'Gunmetal', 'Pebble leather', 'Void', 'Thread']:
    table.data.materials.append(bpy.data.materials[name])
uv = table.data.uv_layers.active.data
for face in table.data.polygons:
    face.material_index = int(uv[face.loop_start].uv.x * 16)

# Surface response in the close shot: satin on brass, high-gloss resin, short-pile felt.
for name in ['Lacquer 8', 'Lacquer 1', 'Lacquer 3', 'Lacquer ', 'Champagne', 'Tour cloth']:
    nodes = bpy.data.materials[name].node_tree.nodes
    finish = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    if name.startswith('Lacquer'):
        finish.inputs['Roughness'].default_value = .09
        finish.inputs['Coat Weight'].default_value = .56
    elif name == 'Champagne':
        finish.inputs['Roughness'].default_value = .212
    else:
        finish.inputs['Sheen Weight'].default_value = .072
        next(n for n in nodes if n.type == 'BUMP').inputs['Strength'].default_value = .36

scene.view_settings.exposure = -.94
camera = scene.camera
camera.data.type = 'PERSP'
camera.data.lens = 67
focus = Vector((3.8, -10.54, -.19))
camera.location = focus + Vector((.54, -.74, .61)).normalized() * 18.35
camera.rotation_euler = (focus - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera.data.dof.use_dof = True
camera.data.dof.focus_distance = (focus - camera.location).length
camera.data.dof.aperture_fstop = 1.25
camera.data.dof.aperture_blades = 9
scene.render.resolution_x = 1960
scene.render.resolution_y = 788
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'JPEG'
scene.render.image_settings.quality = 95
scene.render.filepath = str(project / 'assets/resources/Detail.jpg')
scene.cycles.samples = 56
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 6
bpy.ops.render.render(write_still=True)
