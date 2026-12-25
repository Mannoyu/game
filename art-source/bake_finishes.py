"""Bake repeatable table finishes, contact shadows and the club's light rig.
Run with Python, NumPy and Pillow. Values are authored in ClubSurface's display space.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter


assets = Path(__file__).resolve().parents[1] / 'assets/resources'
rng = np.random.default_rng(8246)


def grid(size):
    t = (np.arange(size, dtype=np.float32) + .5) / size
    return np.meshgrid(t, t)


def pixels(data):
    return Image.fromarray(np.uint8(np.clip(data, 0, 1) * 255 + .5))


def noise(u, v, cols, rows):
    """Periodic value noise, including after domain warping."""
    knots = rng.uniform(-1, 1, (rows, cols)).astype(np.float32)
    x = (u % 1) * cols
    y = (v % 1) * rows
    i, j = x.astype(int), y.astype(int)
    x, y = x - i, y - j
    x = x * x * (3 - 2 * x)
    y = y * y * (3 - 2 * y)
    a = knots[j % rows, i % cols] * (1 - x) + knots[j % rows, (i + 1) % cols] * x
    b = knots[(j + 1) % rows, i % cols] * (1 - x) + knots[(j + 1) % rows, (i + 1) % cols] * x
    return a * (1 - y) + b * y


def surface_atlas():
    u, v = grid(512)
    # R: cut walnut with irregular growth rings and fine open pores, running along V.
    cut = u + .052 * noise(u, v, 4, 3) + .011 * noise(u, v, 9, 7) + .002 * noise(u, v, 25, 15)
    ring = np.cos(2 * np.pi * (cut * 34 + .34 * noise(cut, v, 16, 5)))
    pores = noise(cut, v, 318, 49)
    walnut = .54 + .23 * noise(cut, v, 18, 4) + .13 * noise(cut, v, 99, 6)
    walnut += .065 * ring - .12 * np.maximum(0, ring) ** 8 + .09 * pores
    walnut -= .2 * np.maximum(0, -pores - .43)
    # G: short combed fibres. Stagger the weave to avoid a regular screen pattern.
    strands = rng.normal(0, .136, u.shape)
    fibre = strands + .44 * np.roll(strands, 1, axis=0) + .29 * np.roll(strands, -1, axis=0)
    slub = noise(u, v, 108, 207)
    # B: low-frequency changes in the lay of the pile along the length of the table.
    nap = .5 + .14 * noise(u, v, 9, 5) + .106 * noise(u, v, 31, 17) + .114 * noise(u, v, 73, 57)
    walnut += .052 * noise(cut, v, 380, 86) + .056 * noise(cut, v, 74, 3)
    phase = .095 * noise(u + v, v, 226, 95) + .54 * nap
    warp = np.sin(2 * np.pi * (u * 127 + v * 95 + phase))
    weft = np.cos(2 * np.pi * (v * 137 - u * 93 + phase))
    cloth = .5 + fibre + .082 * warp + .04 * weft + .061 * slub
    pixels(np.dstack((walnut, cloth, nap))).save(assets / 'Walnut.jpg', quality=91, subsampling=0)


def club_floor():
    # Smoked oak parquet and a double brass perimeter, in units of one ball diameter.
    u, v = grid(1024)
    x, z = (u - .5) * 74, (v - .5) * 74
    a = (x + z) / (1.42 * np.sqrt(2))
    b = (x - z) / (1.42 * np.sqrt(2))
    # A diagonal row alternates four-unit horizontal and vertical planks.
    row = np.floor((np.floor(a) + np.floor(b)) / 4)
    across = (row % 2) == 0
    width = np.where(across, b, a)
    length = np.where(across, a, b) + np.floor(width) - row * 4
    grain = noise(width * .08, length * .014, 184, 64)
    joints = np.minimum(.5 - abs(width % 1 - .5), 2 - abs(length - 2))
    hue = np.sin(np.floor(width) * 721.3 + row * 15.2)
    oak = (.87 + .14 * hue + .08 * grain) * (.66 + .34 * np.clip(joints * 26, 0, 1))
    floor = oak[:, :, None] * np.array([.172, .112, .082])
    edge = np.abs(np.dstack((x, z))) - (11.5, 17.5)
    radius = np.linalg.norm(np.maximum(edge, 0), axis=2)
    rug = np.array([.036, .098, .104]) * (1 + noise(u, v, 413, 480) * .12)[:, :, None]
    floor = np.where((radius < 3.9)[:, :, None], rug, floor)
    braid = np.exp(-((radius - 3.53) / .058) ** 2) + .57 * np.exp(-((radius - 3.24) / .1) ** 2)
    floor += braid[:, :, None] * [.245, .128, .035]
    # Raked light pools fade into a blue-black perimeter beyond the table.
    warm = np.exp(-((x + 12) / 8) ** 2 - ((z - 5) / 21) ** 2)
    cool = np.exp(-((x - 10) / 10) ** 2 - ((z + 8) / 17) ** 2)
    cast = 1 - .82 * np.exp(-(x / 8.7) ** 4 - (z / 15.1) ** 4)
    feet = (np.abs(x) - 5.32) ** 2 + (np.abs(z) - 10.85) ** 2
    cast *= 1 - .87 * np.exp(-feet / 2.4)
    floor *= (.44 + .84 * warm + .56 * cool)[:, :, None] * cast[:, :, None]
    floor += warm[:, :, None] * [.036,.018,.006] + cool[:, :, None] * [.002,.014,.029]
    fade = np.clip((30 - np.maximum(abs(x), abs(z))) / 9, 0, 1)
    floor = floor * fade[:, :, None] + np.array([.012,.026,.032])
    pixels(floor).filter(ImageFilter.GaussianBlur(1.45)).save(assets / 'Club.jpg', quality=94)


def studio():
    # Inverse octahedral projection. The centre is the ceiling, the corners the felt.
    u, v = grid(512)
    x, z = 2 * u - 1, 2 * v - 1
    y = 1 - np.abs(x) - np.abs(z)
    fold = np.maximum(-y, 0)
    x -= np.sign(x) * fold
    z -= np.sign(z) * fold
    direction = np.dstack((x, y, z))
    direction /= np.linalg.norm(direction, axis=2, keepdims=True)
    height = direction[:, :, 1:2]
    ceiling = np.clip(height, 0, 1) ** 2
    bounce = np.clip(-height, 0, 1) ** .7
    room = np.array([.032, .038, .047]) + ceiling * [.115, .126, .148] + bounce * [.035, .177, .13]
    room += np.exp(-((height - .02) / .023) ** 2) * [.135, .088, .048]

    def panel(centre, width, length, colour):
        axis = np.array(centre) / np.linalg.norm(centre)
        across = np.cross([0, 1, 0], axis)
        across /= np.linalg.norm(across)
        up = np.cross(axis, across)
        depth = direction @ axis
        px = (direction @ across) / width
        py = (direction @ up) / length
        # Rounded lamp covers with a softbox skirt and a broader reflected halo.
        radius = (px ** 6 + py ** 6) ** (1 / 6) / np.maximum(depth, .05)
        light = .79 * np.clip((1.12 - radius) / .23, 0, 1)
        light += .17 * np.exp(-radius ** 2 * .65) + .074 * np.exp(-radius ** 2 * .082)
        room[:] += (light * (depth > 0))[:, :, None] * colour

    # Rectangular sources occupy the same sides of the room as the Royal.blend area lights.
    panel((-6, 14, -4), .35, .195, (1, .972, .88))
    panel((6, 10, 3), .225, .19, (.87, .94, 1))
    panel((0, 7, -15), .40, .064, (.72, .84, .94))
    panel((-10, 3, 9), .31, .039, (.89, .717, .504))
    panel((1, 4, 19), .206, .033, (1, .842, .654))
    panel((12, 4, -4), .425, .043, (.68, .805, .895))
    # Dark timber wall panels, warm wall lamps and muted blue window transoms.
    azimuth = np.arctan2(direction[:, :, :1], direction[:, :, 2:])
    belt = np.exp(-((height - .145) / .1) ** 2)
    room += belt * (.52 + .48 * np.cos(azimuth * 24)) * [.066, .044, .028]
    sconces = np.maximum(0, np.cos(azimuth * 11)) ** 28
    room += sconces * np.exp(-((height - .16) / .042) ** 2) * [.61, .367, .139]
    room += np.exp(-((height - .34) / .08) ** 2) * (.5 + .5 * np.cos(azimuth * 14)) * [.049, .081, .116]
    pixels(room).save(assets / 'Studio.jpg', quality=95, subsampling=0)


def metal_finishes():
    # Separate from the wood. R = brushed slopes, G = fine pitting, B = polish variation.
    u, v = grid(256)
    skew = v + .0015 * noise(u, v, 3, 5)
    brush = .52 + .19 * noise(u, skew, 7, 219) + .17 * noise(u, skew, 21, 112)
    brush += .075 * noise(u, skew, 3, 64)
    pits = rng.normal(.5, .158, u.shape)
    polish = .5 + .156 * noise(u, v, 12, 19) + .086 * noise(u, v, 48, 69)
    pixels(np.dstack((brush, pits, polish))).save(assets / 'Finish.jpg', quality=93, subsampling=0)

    # Reflection probe for the corner fittings. Keep a dark interval between each
    # softbox and its opposing bounce card. Store sqrt(radiance / 12) to retain whites.
    u, v = grid(512)
    x, z = 2 * u - 1, 2 * v - 1
    y = 1 - np.abs(x) - np.abs(z)
    fold = np.maximum(-y, 0)
    x -= np.sign(x) * fold
    z -= np.sign(z) * fold
    direction = np.dstack((x, y, z))
    direction /= np.linalg.norm(direction, axis=2, keepdims=True)
    x, y, z = direction.transpose(2, 0, 1)
    elevation = np.maximum(0, y)
    light = np.array([.035, .034, .038]) + elevation[:, :, None] * [.26, .30, .39]
    light += np.exp(-((y + .07) / .045) ** 2)[:, :, None] * [.49, .33, .17]

    def card(normal, width, height, softness, intensity):
        axis = np.array(normal) / np.linalg.norm(normal)
        right = np.cross([0, 1, 0], axis)
        right /= np.linalg.norm(right)
        down = np.cross(right, axis)
        depth = np.maximum(.001, direction @ axis)
        dx = np.abs(direction @ right) / depth - width
        dy = np.abs(direction @ down) / depth - height
        feather = np.clip(.5 - np.maximum(dx, dy) / softness, 0, 1)
        light[:] += (feather * feather * (3 - 2 * feather))[:, :, None] * intensity

    card((-.84, .61, -1), .235, .46, .53, (6.7, 6.43, 5.81))
    card((-.19, .46, -1), .24, .44, .4, (.61, .67, .78))
    card((.17, .98, -1), .097, .38, .25, (2.81, 3.03, 3.4))
    card((.76, .76, -.64), .54, .35, .49, (2.05, 2.28, 2.62))
    card((0, .28, 1), .85, .088, .12, (4.5, 4.21, 3.75))
    card((-.64, .79, .63), .25, .52, .26, (2.1, 2., 1.81))
    card((1, .19, -.08), .085, .47, .14, (6.9, 7.3, 8.5))
    card((-1, .2, .04), .07, .39, .11, (6.7, 6.15, 5.48))
    # Low, elongated bounce sources read along the vertical, curved apron.
    card((-.61, -.36, 1), .154, .58, .26, (2.2, 1.96, 1.6))
    card((-.13, -.58, 1), .19, .55, .29, (.42, .42, .48))
    card((.51, -.36, 1), .086, .81, .163, (5.18, 5.8, 6.7))
    card((1, -.7, .28), .52, .36, .37, (.6, .64, .7))
    card((1, -.45, -.62), .185, .92, .25, (2.55, 2.19, 1.71))
    card((-.22, -.5, -1), .55, .21, .36, (.52, .54, .62))
    card((-1, -.54, .46), .32, .54, .43, (1.1, 1.23, 1.58))
    pixels(np.sqrt(light / 12)).save(assets / 'Alloy.jpg', quality=96, subsampling=0)


def contact_shadow():
    u, v = grid(128)
    x, z = (u - .5) * 2.55, (v - .5) * 2.55
    radius_sq = x * x + z * z
    # Tight contact at the foot, with a broader lobe cast away from the key.
    contact = .73 * np.exp(-radius_sq / .046)
    penumbra = .228 * np.exp(-radius_sq / .306)
    cast = .343 * np.exp(-((x - .33) ** 2 / .283 + z ** 2 / .192))
    opacity = (contact + penumbra + cast) * np.clip((1.52 - radius_sq) * 2, 0, 1)
    shadow = np.zeros((*u.shape, 4), dtype=np.float32)
    shadow[:, :, :3] = [.009, .031, .03]
    shadow[:, :, 3] = opacity
    pixels(shadow).save(assets / 'Shade.png', optimize=True)


if __name__ == '__main__':
    surface_atlas()
    studio()
    contact_shadow()
    club_floor()
    metal_finishes()
