"""Bake repeatable table finishes, contact shadows and the club's light rig.
Run with Python, NumPy and Pillow. Values are authored in ClubSurface's display space.
"""
from pathlib import Path

import numpy as np
from PIL import Image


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
    # G: short wool fibres and a soft diagonal weave. B: larger patches of brushed nap.
    fibre = rng.normal(0, .137, u.shape)
    warp = np.sin(2 * np.pi * (u * 91 + v * 145))
    weft = np.cos(2 * np.pi * (v * 88 - u * 151))
    cloth = .5 + fibre + .08 * (warp + weft) + .15 * noise(u, v, 108, 207)
    nap = .5 + .23 * noise(u, v, 9, 5) + .15 * noise(u, v, 31, 17) + .08 * noise(u, v, 73, 57)
    pixels(np.dstack((walnut, cloth, nap))).save(assets / 'Walnut.jpg', quality=91, subsampling=0)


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

    panel((-.65, 1, -.36), .43, .138, (1, .944, .827))
    panel((.52, .91, -1), .46, .102, (.76, .878, 1))
    panel((.91, .76, .65), .18, .28, (.94, .9, .8))
    panel((-.46, .54, 1), .39, .075, (.69, .76, .84))
    panel((-1, .22, -.52), .28, .048, (.87, .615, .309))
    panel((1, .31, -.27), .075, .32, (.48, .61, .77))
    pixels(room).save(assets / 'Studio.jpg', quality=95, subsampling=0)


def contact_shadow():
    u, v = grid(128)
    x, z = (u - .5) * 2.55, (v - .5) * 2.55
    radius_sq = x * x + z * z
    contact = .55 * np.exp(-radius_sq / .069)
    penumbra = .32 * np.exp(-radius_sq / .335)
    cast = .23 * np.exp(-((x - .215) ** 2 + (z - .11) ** 2) / .305)
    opacity = (contact + penumbra + cast) * np.clip((1.52 - radius_sq) * 2, 0, 1)
    shadow = np.zeros((*u.shape, 4), dtype=np.float32)
    shadow[:, :, :3] = [.009, .031, .03]
    shadow[:, :, 3] = opacity
    pixels(shadow).save(assets / 'Shade.png', optimize=True)


if __name__ == '__main__':
    surface_atlas()
    studio()
    contact_shadow()
