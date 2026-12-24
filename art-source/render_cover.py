"""Blender Cycles cover for the Web Mobile start screen. Standalone background render."""
from pathlib import Path
from mathutils import Vector
from math import radians
import bpy

project = Path(__file__).resolve().parents[1]
bpy.ops.wm.open_mainfile(filepath=str(project / 'art-source/Royal.blend'))
scene = bpy.context.scene
focus = Vector((3.1, -8.5, 0))
front = Vector((.36, -.933, 0)).normalized()
right = Vector((-front.y, front.x, 0))
up = Vector((0, 0, 1))


def place(obj, x, depth, height=0):
    obj.location = focus + right * x - front * depth + up * height


def look_at(obj, target):
    obj.rotation_euler = (target - obj.location).to_track_quat('-Z', 'Y').to_euler()


camera = scene.camera
camera.data.type = 'PERSP'
camera.data.lens = 59
place(camera, 0, -5.85, 1.62)
look_at(camera, focus + up * .05)
camera.rotation_euler.rotate_axis('Z', radians(-6))
camera.data.dof.use_dof = True
camera.data.dof.focus_distance = (camera.location-focus).length - .3
camera.data.dof.aperture_fstop = .55
camera.data.dof.aperture_blades = 8
for number, x, depth, pitch, yaw, twist in [
    ('8', .10, 0, 1.13, -.07, .29),
    ('3', -.94, .68, 1.04, .28, .19),
    ('1', 1.04, .98, 1.08, -.05, .19),
    ('', -1.51, -.67, 0, 0, 0),
]:
    ball = scene.objects['Lacquer ' + number]
    place(ball, x, depth)
    ball.rotation_euler = (pitch, yaw, twist)
    if number:
        digit = next(o for o in scene.objects if o.type == 'FONT' and o.data.body == number)
        digit.visible_shadow = False
        digit.rotation_euler = ball.rotation_euler
        digit.location = ball.location + ball.rotation_euler.to_matrix() @ (up * .502)

for obj in scene.objects:
    if obj.type == 'LIGHT':
        obj.data.energy *= .27


def strip(name, x, depth, z, color, power, width, height):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = power
    data.color = color
    data.shape = 'RECTANGLE'
    data.size = width
    data.size_y = height
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    place(obj, x, depth, z)
    look_at(obj, focus)


strip('Amber edge', -2.4, 2.5, 1.8, (1,.53,.17), 225, 3.8, .28)
strip('Sky reflection', 2.2, .85, 2.4, (.48,.85,1), 170, .32, 3.2)
strip('Ivory key', -2.8, -.65, 3.2, (1,.9,.74), 295, 2.6, .46)
strip('Rim', .15, 3.6, .85, (.31,1,.78), 80, 3.5, .14)
scene.view_settings.exposure = -1.12
scene.render.resolution_x = 1800
scene.render.resolution_y = 1380
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.filepath = str(project / 'temp/break-cover.png')
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 5
bpy.ops.render.render(write_still=True)
