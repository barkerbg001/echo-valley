# Builds Kage the ninja's hideout in Blender and exports public/buildings/hideout.glb.
#
# "Just a woodshed. Nothing to see." A small, plain farmhouse in the valley's chunky style, from the
# floor plan the game also uses (sources/Game/State/hideoutPlan.json), so the walls you see are the
# walls you bump into. After the old ninja houses of Iga and Koka, which looked like any farmhouse
# outside and hid their tricks within:
#   outside: a stone base, a porch up five steps, dark cedar posts and boards, a thick straw-thatched
#            hip roof with a dark ridge; a bamboo grove round the back and sides; a little waterfall
#            off a mossy rock into a stone pool; two stone lanterns and stepping stones; and a sign by
#            the steps that says there is nothing to see.
#   inside:  the woodshed (stacked firewood, a chopping block, a tool rack, and a rug that is really
#            a trapdoor); the back room (a straw mat hung on the wall, hiding a ladder); Kage's shadow
#            room behind a spinning wall plank (a training dummy, a board of star tokens, a staff
#            rack, indigo cloth); the lookout loft (a chest, a round window, a cushion); and down in
#            the base the tea cellar (a low table set for two, cushions, shelves of jars, a ladder).
# Parts, by name, which the game shows and hides: `hideout-ground` (the grounds, always), `hideout-
# plinth` (the stone base's sides and the earth inside it), `hideout-cellar`, `hideout-floor` (the main floor and everything
# on it, to waist height), `hideout-high` (the walls above), `hideout-loft`, `hideout-roof`, and three
# moving pieces: `hideout-hatch` (the trapdoor), `hideout-panel` (the spinning plank) and
# `hideout-mat` (the straw mat over the ladder).
#
#   blender --background --factory-startup --python art/hideout/build_hideout.py
import os
import sys
import math
import json

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else r'C:\Users\barke_l6e0e8k\Documents\GitHub\echo-valley\art\hideout'
sys.path.insert(0, os.path.dirname(HERE))
import importlib
import numpy as np
import bpy
import bmesh
from mathutils import Vector
import blocky as B
importlib.reload(B)

REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
PLAN = json.load(open(os.path.join(REPO, 'sources', 'Game', 'State', 'hideoutPlan.json'), encoding='utf-8'))
OUT = os.path.join(REPO, 'public', 'buildings', 'hideout.glb')

B.reset()
F = PLAN['floor']  # the main floor's top
CF = PLAN['cellarFloor']
L = PLAN['loft']
WALL = PLAN['wall']
LOW = PLAN['low']
TOP = F + WALL
rng = np.random.default_rng(11)

# ---------------------------------------------------------------- colours (sRGB), from the research
HEX = lambda h: tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))
C = {k: HEX(v) for k, v in dict(
    cedar='#3b2e25', board='#6e5338', floor='#a27a4c', thatch='#b89b5e', ridge='#4a3a2a', stone='#8c8a82',
    moss='#5f7a3e', bamboo='#7fa65a', dry='#c9b57a', leaf='#4f8a3a', indigo='#2e3a5c', red='#a8443a',
    paper='#efe6cf', black='#1d1b1a', water='#6fb0c8', foam='#e6f4f8', earth='#4a3b2e', straw='#cdb47a',
    rope='#9c7f4d', iron='#4b4f55', gold='#d6ae45', tea='#6b8a4a', clay='#a8643a', cushion='#7a4a8a',
    log='#8a6a44', logend='#d2b483', white='#f3efe4',
).items()}


# ---------------------------------------------------------------- textures (small, crisp pixel art)
def boards(size=64, base=C['board'], board=8, vertical=False):
    img = np.ones((size, size, 3)) * np.array(base)
    for row in range(0, size, board):
        img[row:row + board] *= 0.88 + rng.random() * 0.24
        img[row] *= 0.55
        for joint in rng.integers(0, size, 1):
            img[row:row + board, joint] *= 0.65
    img *= 0.95 + B.noise(size, 3, 21)[..., None] * 0.1
    img = np.clip(img, 0, 1)
    return img.transpose(1, 0, 2) if vertical else img


def thatch(size=64):
    img = np.ones((size, size, 3)) * np.array(C['thatch'])
    r = np.random.default_rng(3)
    for _ in range(900):
        x, y = r.integers(0, size, 2)
        length = int(r.integers(4, 12))
        img[y:y + length, x] *= 0.75 + r.random() * 0.45
    for row in range(0, size, 16):
        img[row:row + 2] *= 0.7  # each layer's lip
    return np.clip(img, 0, 1)


def mottled(colour, seed, amount=0.12, size=64):
    return np.clip(B.mottled(size, colour, seed, amount), 0, 1)


def rug(size=64):
    """A woven rug: indigo with a red border and a pale diamond (and a hairline gap round it)."""
    img = np.ones((size, size, 3)) * np.array(C['indigo'])
    img[:6] = img[-6:] = C['red']
    img[:, :6] = img[:, -6:] = C['red']
    for y in range(size):
        for x in range(size):
            if abs(x - size / 2) + abs(y - size / 2) < 14:
                img[y, x] = C['paper']
            if abs(x - size / 2) + abs(y - size / 2) < 8:
                img[y, x] = C['red']
    img[::4] *= 0.92
    return img


def sign(size=64):
    """The sign: pale boards with a few brush strokes (nothing to see, it says)."""
    img = np.ones((size, size, 3)) * np.array(C['dry'])
    img *= 0.93 + B.noise(size, 5, 31)[..., None] * 0.1
    r = np.random.default_rng(9)
    for k in range(3):
        y = 14 + k * 16
        x0 = 10 + int(r.integers(0, 6))
        img[y:y + 3, x0:size - 12] = C['black']
        img[y - 4:y + 6, x0 + 6:x0 + 9] = C['black']
    return np.clip(img, 0, 1)


def stars(size=64):
    """A board of star tokens: dark wood with four-point stars in rows."""
    img = np.ones((size, size, 3)) * np.array(C['cedar'])
    for cy in range(10, size, 16):
        for cx in range(10, size, 16):
            for d in range(6):
                img[cy - d:cy + d + 1, cx - (5 - d) // 2:cx + (5 - d) // 2 + 1] = C['iron']
                img[cy - (5 - d) // 2:cy + (5 - d) // 2 + 1, cx - d:cx + d + 1] = C['iron']
            img[cy, cx] = C['gold']
    return img


def bamboo_tex(size=32):
    img = np.ones((size, size, 3)) * np.array(C['bamboo'])
    img[:, : size // 3] *= 1.15  # the lit side
    for row in range(0, size, 11):
        img[row:row + 2] = np.array(C['dry'])  # the nodes
    return np.clip(img, 0, 1)


M = {}


def mat(name, pixels=None, colour=None, metres=1.0):
    if name not in M:
        m = B.material(name, pixels, colour or (0.5, 0.5, 0.5))
        M[name] = (m, metres)
    return name


for name, colour in C.items():
    mat(name, colour=colour)
mat('boards', boards(), metres=1.6)
mat('boards-up', boards(vertical=True), metres=1.6)
mat('cedar-tex', boards(base=C['cedar'], board=16), metres=1.5)
mat('floor-tex', boards(base=C['floor']), metres=2.0)
mat('thatch-tex', thatch(), metres=1.6)
mat('stone-tex', mottled(C['stone'], 4, 0.22), metres=1.5)
mat('moss-tex', mottled(C['moss'], 5, 0.25), metres=1.5)
mat('earth-tex', mottled(C['earth'], 6, 0.2), metres=1.5)
mat('rug-tex', rug(), metres=1.2)
mat('sign-tex', sign(), metres=1.0)
mat('stars-tex', stars(), metres=1.0)
mat('bamboo-tex', bamboo_tex(), metres=0.6)

# ---------------------------------------------------------------- the parts
PARTS = ('hideout-ground', 'hideout-plinth', 'hideout-cellar', 'hideout-floor', 'hideout-high', 'hideout-loft', 'hideout-roof')
GROUPS = {g: [] for g in PARTS}


def to_blender(x, y, z):
    """The game's (x, y up, z towards the front) to Blender's (x, -z, y), which glTF turns back."""
    return Vector((x, -z, y))


def uv_world(obj, metres):
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    world = obj.matrix_world
    turn = world.to_3x3()
    for face in bm.faces:
        n = turn @ face.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        a, b = [i for i in range(3) if i != axis]
        for loop in face.loops:
            co = world @ loop.vert.co
            loop[uv].uv = (co[a] / metres, co[b] / metres)
    bm.to_mesh(me)
    bm.free()


def finish(obj, material, group, euler=None):
    m, metres = M[material]
    obj.data.materials.append(m)
    bpy.context.scene.collection.objects.link(obj)
    if euler:
        obj.rotation_euler = (euler[0], -euler[2], euler[1])
    bpy.context.view_layer.update()
    uv_world(obj, metres)
    if group in GROUPS:
        GROUPS[group].append(obj)
    else:
        obj.name = group  # a moving piece of its own
    return obj


def box(c, s, material, group='hideout-ground', euler=None):
    """A box centred at the game point `c`, `s` = (width x, height y, depth z)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * s[0], v.co.y * s[2], v.co.z * s[1]))
    me = bpy.data.meshes.new('box')
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new('box', me)
    obj.location = to_blender(*c)
    return finish(obj, material, group, euler)


def span(x0, x1, y0, y1, z0, z1, material, group='hideout-ground'):
    return box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (abs(x1 - x0), abs(y1 - y0), abs(z1 - z0)), material, group)


def cyl(c, radius, height, material, group='hideout-ground', segments=8, top=None, euler=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius if top is None else top, depth=height)
    me = bpy.data.meshes.new('cyl')
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new('cyl', me)
    obj.location = to_blender(*c)
    return finish(obj, material, group, euler)


def mesh(verts, faces, material, group, thickness=0.0):
    me = bpy.data.meshes.new('mesh')
    me.from_pydata([to_blender(*v) for v in verts], [], faces)
    me.update()
    obj = bpy.data.objects.new('mesh', me)
    finish(obj, material, group)
    if thickness:
        mod = obj.modifiers.new('solid', 'SOLIDIFY')
        mod.thickness = thickness
        mod.offset = -1
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.ops.object.modifier_apply(modifier='solid')
        uv_world(obj, M[material][1])
    return obj


def rect_minus(outer, hole):
    """Up to four boxes covering `outer` but not `hole` (both [x0, x1, z0, z1], the hole inside)."""
    x0, x1, z0, z1 = outer
    a0, a1, b0, b1 = hole
    out = [(x0, x1, z0, b0), (x0, x1, b1, z1), (x0, a0, b0, b1), (a1, x1, b0, b1)]
    return [r for r in out if r[1] - r[0] > 1e-3 and r[3] - r[2] > 1e-3]


hx0, hx1, hz0, hz1 = PLAN['house']
px0, px1, pz0, pz1 = PLAN['porch']
sx0, sx1, sz0, sz1 = PLAN['steps']
cx0, cx1, cz0, cz1 = PLAN['cellar']
tx0, tx1, tz0, tz1 = PLAN['hatch']
lx0, lx1, lz0, lz1 = PLAN['loftBox']

# ---------------------------------------------------------------- the stone base, the cellar and the floors
T = 0.45  # the base's wall thickness
span(hx0 - 0.15, hx1 + 0.15, -3, F - 0.12, hz0 - 0.15, hz0 - 0.15 + T, 'stone-tex', 'hideout-plinth')
span(hx0 - 0.15, hx1 + 0.15, -3, F - 0.12, hz1 + 0.15 - T, hz1 + 0.15, 'stone-tex', 'hideout-plinth')
span(hx0 - 0.15, hx0 - 0.15 + T, -3, F - 0.12, hz0, hz1, 'stone-tex', 'hideout-plinth')
span(hx1 + 0.15 - T, hx1 + 0.15, -3, F - 0.12, hz0, hz1, 'stone-tex', 'hideout-plinth')
span(px0, px1, -3, F - 0.12, pz0, pz1, 'stone-tex', 'hideout-plinth')
# packed earth inside the base, all round the cellar
for (a0, a1, b0, b1) in rect_minus([hx0 + 0.3, hx1 - 0.3, hz0 + 0.3, hz1 - 0.3], [cx0 - 0.1, cx1 + 0.1, cz0 - 0.1, cz1 + 0.1]):
    span(a0, a1, -3, F - 0.16, b0, b1, 'earth-tex', 'hideout-plinth')  # (fades with the base, so the cellar can be seen)
# the tea cellar: a board floor, board walls, a low table set for two, cushions, shelves of jars, a ladder
span(cx0, cx1, -3, CF, cz0, cz1, 'floor-tex', 'hideout-cellar')
for (a0, a1, b0, b1) in [(cx0 - 0.1, cx1 + 0.1, cz0 - 0.1, cz0), (cx0 - 0.1, cx1 + 0.1, cz1, cz1 + 0.1), (cx0 - 0.1, cx0, cz0, cz1), (cx1, cx1 + 0.1, cz0, cz1)]:
    span(a0, a1, CF, F - 0.14, b0, b1, 'boards-up', 'hideout-plinth')  # (see-through from the cellar, like the base)
span(cx0 + 0.3, cx1 - 0.3, CF, CF + 0.02, cz0 + 0.5, cz1 - 0.3, 'straw', 'hideout-cellar')  # a straw mat
tea = next(s for s in PLAN['solid'] if s['what'] == 'tea table')
box((tea['x'], CF + 0.2, tea['z']), (0.9, 0.06, 0.7), 'cedar', 'hideout-cellar')
for dx in (-0.36, 0.36):
    for dz in (-0.26, 0.26):
        box((tea['x'] + dx, CF + 0.1, tea['z'] + dz), (0.08, 0.2, 0.08), 'cedar', 'hideout-cellar')
cyl((tea['x'], CF + 0.31, tea['z']), 0.11, 0.16, 'iron', 'hideout-cellar', top=0.08)  # the teapot
box((tea['x'] + 0.13, CF + 0.36, tea['z']), (0.12, 0.03, 0.03), 'iron', 'hideout-cellar')
for dx in (-0.3, 0.3):
    cyl((tea['x'] + dx, CF + 0.27, tea['z'] + 0.15), 0.05, 0.08, 'tea', 'hideout-cellar')  # cups
    box((tea['x'] + dx * 2.2, CF + 0.07, tea['z']), (0.5, 0.1, 0.5), 'cushion', 'hideout-cellar')
cake = (tea['x'], CF + 0.27, tea['z'] - 0.2)
cyl(cake, 0.1, 0.1, 'white', 'hideout-cellar', segments=10)  # Sensei Moo's cake
for k, x in enumerate(np.arange(cx0 + 0.6, cx1 - 0.4, 0.55)):
    span(x - 0.25, x + 0.25, CF + 0.9, CF + 0.94, cz1 - 0.35, cz1 - 0.08, 'cedar', 'hideout-cellar')
    cyl((x, CF + 1.05, cz1 - 0.22), 0.09, 0.2, ['clay', 'tea', 'paper'][k % 3], 'hideout-cellar')
lad = PLAN['cellarLadder']
for dx in (-0.25, 0.25):
    box((lad['x'] + dx, (CF + F) / 2, lad['z'] - 0.3), (0.07, F - CF, 0.07), 'log', 'hideout-cellar')
for y in np.arange(CF + 0.3, F - 0.1, 0.32):
    box((lad['x'], y, lad['z'] - 0.3), (0.5, 0.05, 0.05), 'log', 'hideout-cellar')
box((cx1 - 0.4, CF + 0.3, cz0 + 0.4), (0.22, 0.4, 0.22), 'paper', 'hideout-cellar')  # a paper lantern
# the main floor: boards, with a hole for the trapdoor
for (a0, a1, b0, b1) in rect_minus([hx0, hx1, hz0, hz1], [tx0, tx1, tz0, tz1]):
    span(a0, a1, F - 0.14, F, b0, b1, 'floor-tex', 'hideout-floor')
span(px0, px1, F - 0.16, F - 0.02, pz0, pz1, 'boards', 'hideout-ground')  # the porch
# the trapdoor, under a rug
box(((tx0 + tx1) / 2, F - 0.05, (tz0 + tz1) / 2), (tx1 - tx0 - 0.02, 0.1, tz1 - tz0 - 0.02), 'rug-tex', 'hideout-hatch')
# the steps
n = 5
for i in range(n):
    z0 = sz0 + (sz1 - sz0) * i / n
    z1 = sz0 + (sz1 - sz0) * (i + 1) / n
    y = F - 0.02 - (F + 0.1) * (i + 1) / n
    span(sx0 - i * 0.05, sx1 + i * 0.05, -1.5, y + 0.2, z0, z1, 'stone-tex')
# porch rails
for x in (px0, px1):
    for z in (pz0 + 0.6, pz1 - 0.1):
        box((x, F + 0.45, z), (0.12, 0.9, 0.12), 'cedar')
    span(x - 0.06, x + 0.06, F + 0.8, F + 0.9, pz0 + 0.3, pz1, 'cedar')


# ---------------------------------------------------------------- walls: a low part and a high part
def wall_piece(a0, a1, along_x, at, outside=True):
    t = 0.2
    def piece(y0, y1, material, group, grow=0.0):
        if along_x:
            span(a0, a1, y0, y1, at - t / 2 - grow, at + t / 2 + grow, material, group)
        else:
            span(at - t / 2 - grow, at + t / 2 + grow, y0, y1, a0, a1, material, group)
    piece(F, F + LOW, 'boards', 'hideout-floor')
    piece(F + LOW, TOP, 'boards', 'hideout-high')
    piece(TOP - 0.2, TOP, 'cedar', 'hideout-high', 0.04)
    count = max(1, round((a1 - a0) / 3))
    for i in range(count + 1):
        p = a0 + (a1 - a0) * i / count
        c = (p, 0, at) if along_x else (at, 0, p)
        box((c[0], F + LOW / 2, c[2]), (0.24, LOW, 0.24), 'cedar', 'hideout-floor')
        box((c[0], F + LOW + (WALL - LOW) / 2, c[2]), (0.24, WALL - LOW, 0.24), 'cedar', 'hideout-high')


SPIN = PLAN['spin']
for wall in PLAN['walls']:
    if wall['level'] == 'cellar':
        continue
    (x0, z0), (x1, z1) = wall['from'], wall['to']
    along_x = z0 == z1
    a0, a1 = (x0, x1) if along_x else (z0, z1)
    at = z0 if along_x else x0
    cuts = list(wall.get('doors', []))
    if along_x and at == 0:
        cuts.append([SPIN['x'] - SPIN['half'], SPIN['x'] + SPIN['half']])  # the spinning plank's gap
    start = a0
    for d0, d1 in sorted(cuts):
        wall_piece(start, d0, along_x, at)
        span(d0, d1, F + 2.2, TOP, at - 0.1, at + 0.1, 'boards', 'hideout-high') if along_x else span(at - 0.1, at + 0.1, F + 2.2, TOP, d0, d1, 'boards', 'hideout-high')
        start = d1
    wall_piece(start, a1, along_x, at)
# the spinning plank: it looks like the wall, with one scuffed board
box((SPIN['x'], F + 1.1, 0), (SPIN['half'] * 2 - 0.04, 2.2, 0.18), 'boards', 'hideout-panel')
# small windows with wooden bars (the "trick windows" look as if they don't open)
for x in (-4, 3.6):
    for z, push in ((hz1, 0.12), (hz0, -0.12)):
        span(x - 0.6, x + 0.6, F + 1.4, F + 2.1, z + push - 0.02, z + push + 0.02, 'paper', 'hideout-high')
        for k in range(5):
            bx = x - 0.5 + k * 0.25
            span(bx - 0.03, bx + 0.03, F + 1.4, F + 2.1, z + push * 1.4 - 0.03, z + push * 1.4 + 0.03, 'cedar', 'hideout-high')
# the front door: one wooden sliding door, pushed aside
span(0.85, 2.3, F, F + 2.2, hz1 + 0.14, hz1 + 0.2, 'cedar-tex', 'hideout-floor')

# ---------------------------------------------------------------- inside: the woodshed, the back room, the shadow room
for s in PLAN['solid']:
    w, x, z = s['what'], s['x'], s['z']
    if w == 'firewood':  # a stack of split logs
        for row in range(4):
            for k in range(3):
                cyl((x + (k - 1) * 0.32, F + 0.16 + row * 0.28, z), 0.14, 1.0, 'log', 'hideout-floor', segments=6, euler=(math.pi / 2, 0, 0))
        for k in range(3):
            box((x + (k - 1) * 0.32, F + 0.6, z + 0.5), (0.24, 1.1, 0.02), 'logend', 'hideout-floor')
    elif w == 'chopping block':
        cyl((x, F + 0.25, z), 0.32, 0.5, 'log', 'hideout-floor', segments=8)
        box((x + 0.1, F + 0.62, z), (0.05, 0.08, 0.5), 'iron', 'hideout-floor', euler=(0.5, 0, 0))  # an axe
        box((x + 0.1, F + 0.8, z - 0.2), (0.04, 0.5, 0.04), 'log', 'hideout-floor', euler=(0.5, 0, 0))
    elif w == 'tool rack':
        box((x, F + 0.9, z + 0.3), (0.9, 0.08, 0.08), 'cedar', 'hideout-floor')
        for k, colour in enumerate(['log', 'straw', 'log']):
            box((x - 0.3 + k * 0.3, F + 0.8, z + 0.38), (0.06, 1.6, 0.06), colour, 'hideout-floor')
    elif w == 'dummy':  # a wooden training post with two arms
        cyl((x, F + 0.85, z), 0.2, 1.7, 'log', 'hideout-floor', segments=8)
        for y, turn in ((F + 1.2, 0.5), (F + 0.9, -0.5)):
            box((x, y, z + 0.25), (0.08, 0.08, 0.5), 'cedar', 'hideout-floor', euler=(0, turn, 0))
        cyl((x, F + 1.8, z), 0.17, 0.2, 'indigo', 'hideout-floor')
    elif w == 'star board':
        span(x - 0.5, x + 0.5, F + 0.9, F + 1.9, hz0 + 0.12, hz0 + 0.18, 'stars-tex', 'hideout-floor')
        for k in range(2):  # a staff rack beside it
            box((x - 1.2 + k * 0.2, F + 0.9, hz0 + 0.25), (0.06, 1.8, 0.06), 'log', 'hideout-floor')
    elif w == 'chest':
        box((x, L + 0.25, z), (0.9, 0.5, 0.6), 'cedar-tex', 'hideout-loft')
        box((x, L + 0.25, z + 0.31), (0.16, 0.16, 0.03), 'gold', 'hideout-loft')
# indigo cloth on the shadow room's walls, and a scroll naming Kage's rival
span(hx1 - 0.14, hx1 - 0.1, F + 0.4, F + 2.6, -4, -0.6, 'indigo', 'hideout-floor')
span(2.0, 2.6, F + 0.9, F + 2.0, hz0 + 0.12, hz0 + 0.16, 'paper', 'hideout-floor')
span(2.25, 2.35, F + 1.1, F + 1.8, hz0 + 0.165, hz0 + 0.17, 'black', 'hideout-floor')
# the back room: a straw mat hung over the hidden ladder
lad = PLAN['ladder']
for dx in (-0.25, 0.25):
    box((lad['x'] + dx, (F + L) / 2 + 0.1, lad['z'] - 0.35), (0.07, L - F + 0.3, 0.07), 'log', 'hideout-floor')
for y in np.arange(F + 0.3, L, 0.33):
    box((lad['x'], y, lad['z'] - 0.35), (0.5, 0.05, 0.05), 'log', 'hideout-floor')
box((lad['x'], F + 1.25, lad['z'] + 0.05), (1.0, 2.1, 0.05), 'straw', 'hideout-mat')
# a little shelf with a lamp and a pot, so the back room looks lived in
span(-2.6, -1.6, F + 1.1, F + 1.15, hz0 + 0.12, hz0 + 0.45, 'cedar', 'hideout-floor')
cyl((-2.3, F + 1.25, hz0 + 0.3), 0.08, 0.2, 'clay', 'hideout-floor')

# ---------------------------------------------------------------- the loft
for (a0, a1, b0, b1) in rect_minus([lx0 + 0.1, lx1 - 0.1, lz0 + 0.1, lz1 - 0.05], [lad['x'] - 0.45, lad['x'] + 0.45, lad['z'] - 0.6, lad['z'] + 0.3]):
    span(a0, a1, L - 0.14, L, b0, b1, 'boards', 'hideout-loft')
span(lx0 + 0.1, lx1 - 0.1, L - 0.34, L - 0.14, lz1 - 0.15, lz1 - 0.05, 'cedar', 'hideout-loft')  # its edge beam
box((-3.6, L + 0.07, -3.6), (0.6, 0.12, 0.6), 'cushion', 'hideout-loft')
cyl((-3.6, L + 0.9, hz0 + 0.1), 0.45, 0.04, 'paper', 'hideout-loft', segments=12, euler=(math.pi / 2, 0, 0))  # a round window
box((-1.8, L + 0.3, -4.0), (0.5, 0.6, 0.3), 'iron', 'hideout-loft')  # a spyglass stand
box((-1.8, L + 0.65, -3.9), (0.08, 0.08, 0.5), 'gold', 'hideout-loft', euler=(0.3, 0, 0))

# ---------------------------------------------------------------- the roof: a thick straw hip roof
E = TOP - 0.1
R = E + 3.2
ex0, ex1, ez0, ez1 = hx0 - 0.9, hx1 + 0.9, hz0 - 0.9, hz1 + 0.9
rz = (ez0 + ez1) / 2
rx0, rx1 = ex0 + 3.6, ex1 - 3.6
mesh([(ex0, E, ez1), (ex1, E, ez1), (rx1, R, rz), (rx0, R, rz)], [(0, 1, 2, 3)], 'thatch-tex', 'hideout-roof', thickness=0.5)
mesh([(ex1, E, ez0), (ex0, E, ez0), (rx0, R, rz), (rx1, R, rz)], [(0, 1, 2, 3)], 'thatch-tex', 'hideout-roof', thickness=0.5)
mesh([(ex0, E, ez0), (ex0, E, ez1), (rx0, R, rz)], [(0, 1, 2)], 'thatch-tex', 'hideout-roof', thickness=0.5)
mesh([(ex1, E, ez1), (ex1, E, ez0), (rx1, R, rz)], [(0, 1, 2)], 'thatch-tex', 'hideout-roof', thickness=0.5)
box(((rx0 + rx1) / 2, R + 0.12, rz), (rx1 - rx0 + 0.8, 0.4, 0.7), 'ridge', 'hideout-roof')
for x in np.arange(rx0, rx1 + 0.01, (rx1 - rx0) / 4):
    box((x, R + 0.2, rz), (0.14, 0.3, 0.9), 'bamboo', 'hideout-roof')  # bamboo ties along the ridge

# ---------------------------------------------------------------- the grounds: bamboo, the waterfall, lanterns, the sign
for k, (bx, bz, br) in enumerate(PLAN['bamboo']):
    r = np.random.default_rng(100 + k)
    for i in range(int(5 + br * 3)):
        a = r.random() * math.pi * 2
        d = r.random() * br * 0.8
        h = 6 + r.random() * 3.5
        x, z = bx + math.sin(a) * d, bz + math.cos(a) * d
        cyl((x, h / 2 - 1.5, z), 0.06 + r.random() * 0.04, h, 'bamboo-tex', segments=6, euler=((r.random() - 0.5) * 0.12, 0, (r.random() - 0.5) * 0.12))
        for j in range(3):  # leaf tufts near the top
            ly = h - 1.5 - j * 0.9 - r.random() * 0.4
            box((x + (r.random() - 0.5) * 0.6, ly, z + (r.random() - 0.5) * 0.6), (0.9 + r.random() * 0.6, 0.12, 0.35), 'leaf', euler=(0, r.random() * math.pi, (r.random() - 0.5) * 0.5))
# the waterfall: a stack of mossy rock, a lip the water spills from, and a stone pool
FALLS = PLAN['falls']
for s in PLAN['solid']:
    if s['what'] == 'cliff':
        r = s['r']
        for i, y in enumerate((0.0, 1.4, 2.6)):
            box((s['x'] + (i - 1) * 0.15, y - 1 + 0.7, s['z'] + i * 0.1), (r * 2 - i * 0.3, 1.6, r * 2 - i * 0.35), 'stone-tex' if i < 2 else 'moss-tex', euler=(0, 0.3 * i + s['x'], 0))
box((FALLS['x'], FALLS['top'] - 0.6, FALLS['z'] - 2.4), (2.2, 1.2, 1.6), 'moss-tex')
box((FALLS['x'], FALLS['top'] - 0.05, FALLS['z'] - 1.7), (1.1, 0.12, 0.8), 'stone-tex')  # the lip
box((FALLS['x'], (FALLS['top'] - 1.2) / 2 - 0.5, FALLS['z'] - 2.2), (1.6, FALLS['top'] - 0.2, 1.0), 'stone-tex')
for k in range(10):
    a = k / 10 * math.pi * 2
    box((FALLS['x'] + math.sin(a) * 1.9, -0.6, FALLS['z'] + math.cos(a) * 1.9), (1.0, 1.6, 0.6), 'stone-tex', euler=(0, a, 0))
cyl((FALLS['x'], 0.05, FALLS['z']), 1.8, 0.1, 'water', segments=14)
cyl((FALLS['x'], 0.08, FALLS['z'] - 1.2), 0.6, 0.05, 'foam', segments=10)
# stone lanterns (ishi-doro), the sign, stepping stones
for s in PLAN['solid']:
    if s['what'] == 'lantern':
        x, z = s['x'], s['z']
        box((x, 0.1, z), (0.6, 0.6, 0.6), 'stone-tex')
        box((x, 0.7, z), (0.22, 0.6, 0.22), 'stone-tex')
        box((x, 1.1, z), (0.5, 0.12, 0.5), 'stone-tex')
        box((x, 1.35, z), (0.38, 0.38, 0.38), 'paper')
        mesh([(x - 0.42, 1.55, z - 0.42), (x + 0.42, 1.55, z - 0.42), (x + 0.42, 1.55, z + 0.42), (x - 0.42, 1.55, z + 0.42), (x, 1.9, z)], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], 'stone-tex', 'hideout-ground')
    elif s['what'] == 'sign':
        box((s['x'], 0.3, s['z']), (0.12, 1.8, 0.12), 'cedar')
        box((s['x'], 1.2, s['z'] + 0.08), (0.5, 0.9, 0.05), 'sign-tex', euler=(0, 0.2, 0))
for i, z in enumerate(np.arange(sz1 + 0.5, 12, 0.85)):
    box((0.15 * math.sin(i * 1.9), -0.12, z), (0.7 + 0.1 * (i % 2), 0.3, 0.5), 'stone-tex', euler=(0, 0.3 * math.sin(i * 2.1), 0))

# ---------------------------------------------------------------- join each part into one, and export
for group, objs in GROUPS.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = group
    joined.data.name = group


def render(path, eye, target, hide=(), size=720, lens=35):
    scene = bpy.context.scene
    for name in hide:
        bpy.data.objects[name].hide_render = True
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    cam.location = to_blender(*eye)
    cam.rotation_euler = (to_blender(*target) - to_blender(*eye)).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens
    scene.camera = cam
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'TEXTURE'
    scene.display.shading.show_shadows = True
    scene.render.resolution_x = size
    scene.render.resolution_y = int(size * 0.66)
    if not scene.world:
        scene.world = bpy.data.worlds.new('w')
    scene.world.color = (0.55, 0.7, 0.85)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)
    for name in hide:
        bpy.data.objects[name].hide_render = False


if '--no-export' not in sys.argv:
    print('exported', B.export(OUT), 'bytes')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'hideout.blend'))
    shots = os.path.join(HERE, 'shots')
    os.makedirs(shots, exist_ok=True)
    paths = []
    upper = ('hideout-roof', 'hideout-high')
    for i, (eye, target, hide) in enumerate([
        ((12, 8, 22), (0, 2, 0), ()),
        ((-14, 12, -16), (0, 2, -2), ()),
        ((8, 20, 14), (0, 2, -1), upper),
        ((0.5, 18, 3), (-3.5, 0, 2), upper + ('hideout-floor', 'hideout-loft', 'hideout-hatch', 'hideout-panel', 'hideout-mat', 'hideout-plinth')),
    ]):
        path = os.path.join(shots, f'{i}.png')
        render(path, eye, target, hide)
        paths.append(path)
    B.sheet(paths, os.path.join(HERE, 'preview-sheet.png'), columns=2)
