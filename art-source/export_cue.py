"""Blender background export. The origin is the centre of the chalked tip."""
import bpy
from math import cos, pi, sin
from pathlib import Path

out = Path(__file__).resolve().parents[1] / 'assets/resources'
bpy.ops.wm.read_factory_settings(use_empty=True)
# Profile in ball diameters, from leather tip through ferrule, joint, wrap and butt.
profile = [
    (0, .049), (.008, .071), (.025, .086), (.07, .086), (.084, .081),
    (.091, .087), (.285, .089), (.292, .091), (.344, .092), (.35, .089),
    (2.53, .111), (2.54, .116), (2.61, .116), (2.62, .112), (2.68, .112),
    (2.69, .118), (2.75, .118), (2.76, .115), (3.96, .136), (3.975, .141),
    (4.04, .141), (4.05, .137), (4.1, .139), (5.52, .149), (5.535, .153),
    (5.61, .153), (5.62, .15), (5.97, .155), (5.98, .158), (6.07, .158),
    (6.09, .146), (6.1, .131), (6.16, .131), (6.19, .117), (6.2, .085),
]
segments = 24
length = profile[-1][0]
vertices, faces, coords = [], [], []
for ring, (depth, radius) in enumerate(profile):
    for j in range(segments):
        angle = 2*pi*j/segments
        vertices.append((radius*cos(angle), depth, radius*sin(angle)))
        if not ring:
            continue
        a = (ring - 1)*segments + j
        b = (ring - 1)*segments + (j+1) % segments
        faces.append((a, a+segments, b+segments, b))
        top = 1 - profile[ring-1][0]/length
        bottom = 1 - depth/length
        coords.append(((j/segments, top), (j/segments, bottom),
                       ((j+1)/segments, bottom), ((j+1)/segments, top)))
for face, v in [(range(segments), .996), (range(len(vertices)-1, len(vertices)-segments-1, -1), .004)]:
    faces.append(tuple(face))
    coords.append([(.5, v)] * segments)
mesh = bpy.data.meshes.new('Cue')
mesh.from_pydata(vertices, [], faces)
mesh.update()
uv = mesh.uv_layers.new(name='Maple')
for polygon, texcoords in zip(mesh.polygons, coords):
    polygon.use_smooth = len(texcoords) == 4
    for index, pair in zip(polygon.loop_indices, texcoords):
        uv.data[index].uv = pair

# A single wrapped material keeps the inlays, brass collars and leather in one draw.
def finish(t, a):
    if t < .065:
        return (.16, .68, .83)
    if t < .092 or t > 6.09:
        return (.12, .10, .11)
    if t < .29:
        return (1., .97, .85)
    for start, end in [(.29,.35), (2.53,2.62), (2.69,2.76), (3.96,4.05), (5.52,5.62), (5.97,6.09)]:
        if start <= t < end:
            u = (t-start)/(end-start)
            if .12 < u < .24 or .78 < u < .88:
                return (.56,.29,.10)
            return (1.,.81,.44)
    if 4.05 < t < 5.52:
        weave = .04*sin(174*t+3*a) + .026*cos(22*a-103*t)
        return (.107+weave,.154+weave,.166+weave)
    if 2.62 < t < 2.69:
        return (.07,.055,.036)
    grain = .046*cos(8*a+3*t) + .037*sin(26*a+2*sin(4*t)) + .023*sin(46*a-t)
    # Six spear points and ivory lozenges set into stained maple.
    edge = abs((a*3/pi) % 1 - .5)
    if t > 1.22:
        width = min(.43, (t-1.22)*.34) if t < 2.53 else .38-abs(t-3.33)*.72
        if edge < width:
            if edge > width-.055:
                return (1., .76, .37)
            if edge < .16-abs(t-3.33)*.58:
                return (.88,.99,.90)
            return (.035, .28+grain, .255+grain)
    if t < 2.53:
        return (.99+grain, .75+grain, .43+grain)
    return (.27+grain, .115+grain, .065+grain)

width, height = 128, 1024
texture = bpy.data.images.new('Maple', width=width, height=height, alpha=False)
pixels = []
for row in range(height):
    for column in range(width):
        rgb = finish((height-row-.5)*length/height, 2*pi*(column+.5)/width)
        pixels.extend(min(1, max(0, x)) for x in rgb)
        pixels.append(1.)
texture.pixels.foreach_set(pixels)
texture.filepath_raw = str(out / 'Maple.png')
texture.save()
cue = bpy.data.objects.new('Cue', mesh)
bpy.context.scene.collection.objects.link(cue)
cue.select_set(True)
bpy.context.view_layer.objects.active = cue
bpy.ops.export_scene.gltf(filepath=str(out / 'Cue.glb'), use_selection=True, export_format='GLB',
                          export_materials='NONE', export_texcoords=True, export_yup=True)
print('Cue triangles', len(mesh.loop_triangles), 'vertices', len(vertices))
