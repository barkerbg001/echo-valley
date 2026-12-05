# Builds the karate cow's dojo in Blender and exports public/buildings/dojo.glb.
#
# A small traditional karate dojo in the valley's chunky style, from the floor plan the game also uses
# (sources/Game/State/dojoPlan.json), so the walls you see are the walls you bump into:
#   outside: a stone base, a veranda and a gabled entrance porch up three steps; dark timber posts and
#            beams round white plaster, a dark wooden skirt, shoji windows; a hip-and-gable (irimoya)
#            roof of grey-blue tiles with upturned ridge ends; a vertical sign by the door; and in the
#            grounds a wooden gate, two stone lanterns, stepping stones, a cloud-pruned pine, a stone
#            water basin with a bamboo spout and an outdoor makiwara.
#   inside:  the genkan (shoe racks, slippers), the training hall (honey floorboards; on the front
#            wall of honour the kamidana shrine shelf, calligraphy scrolls, founders' photos and two
#            flags; the name board of belts; a weapons rack of bo staffs and bokken; two makiwara;
#            a taiko drum; a punching bag; a mirror; stacked mats; stone weights; a bench; a clock),
#            the changing room (lockers, bench, gis on hooks, a wash basin) and Sensei's tea room
#            (tatami, a tokonoma alcove with a scroll and a vase, a low table set for tea, cushions,
#            a desk, a shelf of trophies).
# Three parts, by name: `dojo-base` (everything from the ground to waist height, and the props),
# `dojo-high` (the walls above that) and `dojo-roof`. Indoors the game lifts the roof away and turns
# the high walls see-through, like a doll's house.
#
#   blender --background --factory-startup --python art/dojo/build_dojo.py
import os
import sys
import math
import json

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else r'C:\Users\barke_l6e0e8k\Documents\GitHub\echo-valley\art\dojo'
sys.path.insert(0, os.path.dirname(HERE))
import importlib
import numpy as np
import bpy
import bmesh
from mathutils import Vector, Matrix
import blocky as B
importlib.reload(B)

REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
PLAN = json.load(open(os.path.join(REPO, 'sources', 'Game', 'State', 'dojoPlan.json'), encoding='utf-8'))
OUT = os.path.join(REPO, 'public', 'buildings', 'dojo.glb')

B.reset()
F = PLAN['floor']  # the floor's top
WALL = PLAN['wall']
LOW = PLAN['low']  # the high walls start this far above the floor
TOP = F + WALL
rng = np.random.default_rng(7)

# ---------------------------------------------------------------- colours (sRGB), from the research
HEX = lambda h: tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))
C = {k: HEX(v) for k, v in dict(
    honey='#c89a5b', timber='#4a3426', plaster='#efeae0', tile='#5c6670', stone='#9a968c', tatami='#c9c48a',
    shoji='#f4efdf', red='#b23a2e', black='#1d1b1a', white='#f6f3ea', gravel='#b9b3a5', straw='#cdb47a',
    rope='#9c7f4d', pine='#3f6b3a', bark='#5e4330', leather='#7a3b2a', skin='#e6d8b8', drum='#8a4428',
    gold='#d6ae45', glass='#a9c7d6', green='#4f7a3c', blue='#3a5f9c', cushion='#a8443a', bamboo='#8fa64a',
    water='#3d6f86', paper='#efe6cf', lamp='#ffe9a8', dark='#2c2420', mat='#3f6a8a', mat2='#a84a3a',
).items()}


# ---------------------------------------------------------------- textures (small, crisp pixel art)
def planks(size=64, base=C['honey'], board=8):
    img = np.ones((size, size, 3)) * np.array(base)
    for row in range(0, size, board):
        img[row:row + board] *= 0.9 + rng.random() * 0.2
        img[row] *= 0.55  # the gap between boards
        for joint in rng.integers(0, size, 1):
            img[row:row + board, joint] *= 0.65
    img *= 0.95 + B.noise(size, 3, 11)[..., None] * 0.1
    return np.clip(img, 0, 1)


def tatami(size=64):
    img = np.ones((size, size, 3)) * np.array(C['tatami'])
    img[:, ::2] *= 0.92  # the woven rush
    img *= 0.96 + B.noise(size, 4, 12)[..., None] * 0.08
    img[:, :3] = np.array(C['green']) * 0.75  # the cloth edge along the long side
    img[:, -3:] = np.array(C['green']) * 0.75
    return np.clip(img, 0, 1)


def tiles(size=64):
    img = np.ones((size, size, 3)) * np.array(C['tile'])
    for row in range(0, size, 8):
        img[row:row + 2] *= 0.6  # each course's shadowed lip
        img[row + 2:row + 4] *= 1.15
        off = 4 if (row // 8) % 2 else 0
        img[row:row + 8, off::8] *= 0.78  # the round tiles' joins
    img *= 0.95 + B.noise(size, 3, 13)[..., None] * 0.1
    return np.clip(img, 0, 1)


def shoji(size=64):
    img = np.ones((size, size, 3)) * np.array(C['shoji'])
    for i in range(0, size, 16):
        img[:, i:i + 2] = C['timber']
    for j in range(0, size, 10):
        img[j:j + 2] = C['timber']
    img[:3] = img[-3:] = C['timber']
    img[:, :3] = img[:, -3:] = C['timber']
    return img


def mottled(colour, seed, amount=0.12, size=64):
    return np.clip(B.mottled(size, colour, seed, amount), 0, 1)


def scroll_ink(size=64, seed=1):
    """A hanging scroll: paper, a border, and a few bold brush strokes."""
    r = np.random.default_rng(seed)
    img = np.ones((size, size, 3)) * np.array(C['paper'])
    img[:, :4] = img[:, -4:] = C['blue']
    img[:4] = img[-4:] = C['blue']
    for _ in range(4):
        x = int(r.integers(18, size - 18))
        y0, y1 = sorted(r.integers(8, size - 8, 2))
        for y in range(y0, max(y0 + 6, y1)):
            w = 2 + int(2 * math.sin((y - y0) / 6))
            img[y, x - w:x + w] = C['black']
        img[int(r.integers(10, size - 10)), 14:size - 14] = C['black']
    return img


def kanban(size=64):
    img = np.ones((size, size, 3)) * np.array(C['honey']) * 0.95
    img *= 0.93 + B.noise(size, 5, 21)[..., None] * 0.1
    return np.clip(img, 0, 1)


M = {}
def mat(name, pixels=None, colour=None, metres=1.0):
    if name not in M:
        m = B.material(name, pixels, colour or (0.5, 0.5, 0.5))
        M[name] = (m, metres)
    return name


for name, colour in C.items():
    mat(name, colour=colour)
mat('planks', planks(), metres=2.0)
mat('planks-dark', planks(base=tuple(c * 0.8 for c in C['honey'])), metres=2.0)
mat('tatami-tex', tatami(), metres=1.8)
mat('tiles', tiles(), metres=1.6)
mat('shoji-tex', shoji(), metres=1.0)
mat('plaster-tex', mottled(C['plaster'], 3, 0.06), metres=3.0)
mat('stone-tex', mottled(C['stone'], 4, 0.22), metres=1.5)
mat('timber-tex', planks(base=C['timber'], board=16), metres=1.5)
mat('scroll-a', scroll_ink(seed=1), metres=1.0)
mat('scroll-b', scroll_ink(seed=5), metres=1.0)
mat('kanban-tex', kanban(), metres=1.0)

# ---------------------------------------------------------------- the three parts
GROUPS = {}
for g in ('dojo-base', 'dojo-high', 'dojo-roof'):
    empty = bpy.data.objects.new(g + '-parts', None)
    bpy.context.scene.collection.objects.link(empty)
    GROUPS[g] = []


def to_blender(x, y, z):
    """The game's (x, y up, z towards the front) to Blender's (x, -z, y), which glTF turns back."""
    return Vector((x, -z, y))


def uv_world(obj, metres):
    """Lay textures on in world space, so boards and tiles run on at the same size across pieces."""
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
        # in the game's terms: (about x, about y = turning round, about z)
        obj.rotation_euler = (euler[0], -euler[2], euler[1])
    bpy.context.view_layer.update()
    uv_world(obj, metres)
    GROUPS[group].append(obj)
    return obj


def box(c, s, material, group='dojo-base', euler=None):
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


def span(x0, x1, y0, y1, z0, z1, material, group='dojo-base'):
    """A box between two corners."""
    return box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (abs(x1 - x0), abs(y1 - y0), abs(z1 - z0)), material, group)


def cyl(c, radius, height, material, group='dojo-base', segments=10, top=None, euler=None):
    """An upright cylinder (or cone: `top` radius) standing centred on the game point `c`."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius if top is None else top, depth=height)
    me = bpy.data.meshes.new('cyl')
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new('cyl', me)
    obj.location = to_blender(*c)
    return finish(obj, material, group, euler)


def mesh(verts, faces, material, group, thickness=0.0):
    """A mesh from game points (with an optional thickness, pushed downwards)."""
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


# ---------------------------------------------------------------- the base, floors and steps
hx0, hx1, hz0, hz1 = PLAN['house']
vx0, vx1, vz0, vz1 = PLAN['veranda']
px0, px1, pz0, pz1 = PLAN['porch']
sx0, sx1, sz0, sz1 = PLAN['steps']
span(vx0 - 0.1, vx1 + 0.1, -3, F - 0.12, hz0 - 0.1, vz1, 'stone-tex')  # the stone base, down into the ground
span(px0, px1, -3, F - 0.12, pz0 - 0.1, pz1, 'stone-tex')
for room in PLAN['rooms']:
    x0, x1, z0, z1 = room['box']
    floor = {'office': 'tatami-tex', 'genkan': 'stone-tex'}.get(room['id'], 'planks')
    span(x0, x1, F - 0.12, F, z0, z1, floor)
span(-2, 2, F - 0.02, F + 0.01, 2.5, 3.6, 'planks')  # the genkan's step up, wood, before the stone
span(-2, 2, F - 0.02, F + 0.03, 3.55, 3.7, 'timber')  # its edge
span(vx0, vx1, F - 0.14, F - 0.02, vz0, vz1, 'planks-dark')  # the veranda, a step lower
span(px0, px1, F - 0.14, F - 0.02, pz0, pz1, 'planks-dark')
for i, (z0, z1) in enumerate([(sz0, sz0 + 0.47), (sz0 + 0.47, sz0 + 0.93), (sz0 + 0.93, sz1)]):
    span(sx0 - i * 0.15, sx1 + i * 0.15, -1.5, F - 0.16 - i * 0.16, z0, z1, 'stone-tex')

# ---------------------------------------------------------------- walls: a low part and a high part
def wall_piece(a0, a1, along_x, at, outside):
    """One stretch of wall between a0 and a1 (along x, or along z), with a timber skirt and posts."""
    t = 0.2
    def piece(y0, y1, material, group, grow=0.0):
        if along_x:
            span(a0, a1, y0, y1, at - t / 2 - grow, at + t / 2 + grow, material, group)
        else:
            span(at - t / 2 - grow, at + t / 2 + grow, y0, y1, a0, a1, material, group)
    piece(F, F + LOW, 'plaster-tex', 'dojo-base')
    piece(F, F + 0.75, 'timber-tex', 'dojo-base', 0.02)  # the dark wooden skirt
    piece(F + LOW, TOP, 'plaster-tex', 'dojo-high')
    piece(F + 2.35, F + 2.5, 'timber', 'dojo-high', 0.03)  # the nageshi beam
    piece(TOP - 0.2, TOP, 'timber', 'dojo-high', 0.04)  # the top beam
    # posts at each end and every three metres or so
    count = max(1, round((a1 - a0) / 3))
    for i in range(count + 1):
        p = a0 + (a1 - a0) * i / count
        c = (p, 0, at) if along_x else (at, 0, p)
        box((c[0], F + LOW / 2, c[2]), (0.26, LOW, 0.26), 'timber', 'dojo-base')
        box((c[0], F + LOW + (WALL - LOW) / 2, c[2]), (0.26, WALL - LOW, 0.26), 'timber', 'dojo-high')


for wall in PLAN['walls']:
    (x0, z0), (x1, z1) = wall['from'], wall['to']
    along_x = z0 == z1
    a0, a1 = (x0, x1) if along_x else (z0, z1)
    at = z0 if along_x else x0
    cuts = sorted(wall.get('doors', []))
    start = a0
    for d0, d1 in cuts:
        wall_piece(start, d0, along_x, at, wall.get('outside'))
        # over the doorway: a lintel and plaster up to the roof
        if along_x:
            span(d0, d1, F + 2.25, F + 2.45, at - 0.13, at + 0.13, 'timber', 'dojo-high')
            span(d0, d1, F + 2.45, TOP, at - 0.1, at + 0.1, 'plaster-tex', 'dojo-high')
        else:
            span(at - 0.13, at + 0.13, F + 2.25, F + 2.45, d0, d1, 'timber', 'dojo-high')
            span(at - 0.1, at + 0.1, F + 2.45, TOP, d0, d1, 'plaster-tex', 'dojo-high')
        start = d1
    wall_piece(start, a1, along_x, at, wall.get('outside'))

# shoji windows, high on the outside walls (from outside and in)
for x in (-6.5, -4, 4, 6.5):
    for z, push in ((hz1, 0.12), (hz0, -0.12)):
        span(x - 1, x + 1, F + 1.35, F + 2.25, z + push - 0.03, z + push + 0.03, 'shoji-tex', 'dojo-high')
        span(x - 1, x + 1, F + 1.35, F + 2.25, z - push - 0.03, z - push + 0.03, 'shoji-tex', 'dojo-high')
for z in (-3.5, 0, 3.5):
    for x, push in ((hx0, -0.12), (hx1, 0.12)):
        span(x + push - 0.03, x + push + 0.03, F + 1.35, F + 2.25, z - 1, z + 1, 'shoji-tex', 'dojo-high')
        span(x - push - 0.03, x - push + 0.03, F + 1.35, F + 2.25, z - 1, z + 1, 'shoji-tex', 'dojo-high')
# the front doors: two wooden sliding doors, pushed open either side of the doorway
for side in (-1, 1):
    span(side * 1.25, side * 2.45, F, F + 2.25, hz1 + 0.14, hz1 + 0.2, 'timber-tex', 'dojo-base')
    span(side * 1.4, side * 2.3, F + 1.2, F + 2.1, hz1 + 0.205, hz1 + 0.22, 'shoji-tex', 'dojo-base')

# veranda and porch posts (from the plan's solid bodies)
for s in PLAN['solid']:
    if s['what'] == 'post':
        box((s['x'], (F + TOP) / 2 - 0.05, s['z']), (0.24, TOP - F + 0.1, 0.24), 'timber', 'dojo-base')

# ---------------------------------------------------------------- the roof: hip-and-gable, grey-blue tiles
E = TOP - 0.1  # eaves height
R = E + 3.4  # ridge height
ex0, ex1, ez0, ez1 = vx0 - 0.9, vx1 + 0.9, hz0 - 1.3, vz1 + 0.7
rz = (ez0 + ez1) / 2
gx = 6.2  # where the gables stand
t = 0.55  # how far up the slope the gables start
gy = E + (R - E) * t
gzb = ez0 + (rz - ez0) * t
gzf = ez1 - (ez1 - rz) * t
V = [(ex0, E, ez0), (ex1, E, ez0), (ex1, E, ez1), (ex0, E, ez1),
     (-gx, R, rz), (gx, R, rz),
     (-gx, gy, gzb), (gx, gy, gzb), (-gx, gy, gzf), (gx, gy, gzf)]
roof = mesh(V, [(0, 1, 7, 5, 4, 6), (2, 3, 8, 4, 5, 9), (3, 0, 6, 8), (1, 2, 9, 7)], 'tiles', 'dojo-roof', thickness=0.22)
mesh([V[6], V[8], V[4]], [(0, 1, 2)], 'plaster-tex', 'dojo-roof')
mesh([V[9], V[7], V[5]], [(0, 1, 2)], 'plaster-tex', 'dojo-roof')
for x in (-gx, gx):  # the gables' timber trim
    box((x, (gy + R) / 2 - 0.3, rz), (0.08, 0.14, gzf - gzb + 0.3), 'timber', 'dojo-roof')
# the ridge, with its ends curling up
box((0, R + 0.18, rz), (2 * gx + 0.6, 0.36, 0.5), 'tile', 'dojo-roof')
for side in (-1, 1):
    box((side * (gx + 0.45), R + 0.42, rz), (0.5, 0.5, 0.55), 'tile', 'dojo-roof', euler=(0, 0, side * -0.5))
    box((side * (gx + 0.62), R + 0.75, rz), (0.26, 0.4, 0.4), 'dark', 'dojo-roof', euler=(0, 0, side * -0.8))
# eaves: a dark fascia all round
for z in (ez0, ez1):
    box((0, E - 0.1, z), (ex1 - ex0 + 0.1, 0.22, 0.14), 'timber', 'dojo-roof')
for x in (ex0, ex1):
    box((x, E - 0.1, rz), (0.14, 0.22, ez1 - ez0 + 0.1), 'timber', 'dojo-roof')
# the entrance porch's own little gable roof, over the steps
pe, pr = E - 0.35, E + 1.15
pzf = sz1 - 0.2
for side in (-1, 1):
    mesh([(0, pr, hz1), (0, pr, pzf), (side * 2.8, pe, pzf), (side * 2.8, pe, hz1)], [(0, 1, 2, 3)], 'tiles', 'dojo-roof', thickness=0.18)
mesh([(-2.8, pe, pzf), (2.8, pe, pzf), (0, pr, pzf)], [(0, 1, 2)], 'timber-tex', 'dojo-roof')
box((0, pr + 0.12, (hz1 + pzf) / 2), (0.34, 0.26, pzf - hz1 + 0.3), 'tile', 'dojo-roof')

# ---------------------------------------------------------------- the sign by the door
sign = PLAN['solid'][-1]
box((sign['x'], F + 1.1, sign['z']), (0.12, 2.2, 0.12), 'timber')
box((sign['x'], F + 1.5, sign['z'] + 0.09), (0.42, 1.7, 0.08), 'kanban-tex')
bpy.ops.object.text_add()
text = bpy.context.object
text.data.body = 'M\nO\nO\n\nD\nO'
text.data.align_x = 'CENTER'
text.data.size = 0.24
text.data.space_line = 0.78
text.data.extrude = 0.012
bpy.ops.object.convert(target='MESH')
text = bpy.context.object
text.location = to_blender(sign['x'], F + 2.17, sign['z'] + 0.14)
text.rotation_euler = (math.pi / 2, 0, 0)
bpy.context.scene.collection.objects.unlink(text)
for col in text.users_collection:
    col.objects.unlink(text)
finish(text, 'black', 'dojo-base')

# ---------------------------------------------------------------- the training hall
BACK = hz0 + 0.12
# the kamidana: a shelf high on the front wall of honour, a little shrine with its rope and sakaki
box((0, F + 2.2, BACK + 0.2), (1.8, 0.08, 0.42), 'timber')
for x in (-0.8, 0.8):
    box((x, F + 2.05, BACK + 0.08), (0.06, 0.25, 0.16), 'timber')
box((0, F + 2.42, BACK + 0.2), (0.7, 0.36, 0.3), 'honey')
box((0, F + 2.66, BACK + 0.2), (0.9, 0.1, 0.42), 'timber', euler=(0, 0, 0))
box((0, F + 2.34, BACK + 0.36), (0.16, 0.2, 0.02), 'white')
for x in (-0.55, 0.55):
    box((x, F + 2.36, BACK + 0.22), (0.12, 0.26, 0.12), 'green')
    box((x, F + 2.27, BACK + 0.22), (0.1, 0.08, 0.1), 'white')
box((0, F + 2.12, BACK + 0.42), (1.7, 0.06, 0.06), 'rope')  # shimenawa
for x in (-0.5, 0, 0.5):
    box((x, F + 2.02, BACK + 0.44), (0.08, 0.16, 0.02), 'white')
box((0, F + 2.0, BACK + 0.42), (0.9, 0.05, 0.03), 'red')
# hanging scrolls either side, founders' photos, and two flags
for x, m in ((-2.2, 'scroll-a'), (2.2, 'scroll-b')):
    box((x, F + 1.75, BACK + 0.02), (0.7, 1.5, 0.03), m)
    box((x, F + 2.52, BACK + 0.04), (0.82, 0.06, 0.06), 'timber')
    box((x, F + 0.98, BACK + 0.04), (0.78, 0.05, 0.05), 'timber')
for x in (-1.25, 1.25):
    box((x, F + 1.6, BACK + 0.03), (0.42, 0.52, 0.04), 'black')
    box((x, F + 1.6, BACK + 0.055), (0.32, 0.42, 0.01), 'skin')
for s, cloth in zip([s for s in PLAN['solid'] if s['what'] == 'flag'], ('white', 'blue')):
    cyl((s['x'], F + 1.25, s['z']), 0.035, 2.5, 'gold')
    box((s['x'] + 0.45 * (1 if s['x'] > 0 else -1), F + 2.05, s['z']), (0.8, 0.55, 0.02), cloth)
    box((s['x'] + 0.45 * (1 if s['x'] > 0 else -1), F + 2.05, s['z'] + 0.015), (0.22, 0.22, 0.01), 'red' if cloth == 'white' else 'white')
# the taiko drum on its stand
drum = next(s for s in PLAN['solid'] if s['what'] == 'taiko drum')
for dz in (-0.35, 0.35):
    box((drum['x'], F + 0.4, drum['z'] + dz), (0.9, 0.08, 0.08), 'timber', euler=(0, 0, 0))
    for dx in (-0.35, 0.35):
        box((drum['x'] + dx, F + 0.3, drum['z'] + dz), (0.08, 0.6, 0.08), 'timber')
cyl((drum['x'], F + 0.95, drum['z']), 0.5, 0.7, 'drum', segments=14, euler=(math.pi / 2, 0, 0))
for dz in (-0.36, 0.36):
    cyl((drum['x'], F + 0.95, drum['z'] + dz), 0.46, 0.03, 'skin', segments=14, euler=(math.pi / 2, 0, 0))
box((drum['x'] + 0.55, F + 0.9, drum['z'] + 0.3), (0.04, 0.5, 0.04), 'honey', euler=(0.5, 0, 0.3))  # a bachi stick
# makiwara: a tapering post with a straw pad bound in rope
for s in PLAN['makiwara']:
    cyl((s['x'], F + 0.7, s['z']), 0.11, 1.4, 'honey', segments=6, top=0.06)
    box((s['x'] - 0.07, F + 1.25, s['z']), (0.08, 0.32, 0.22), 'straw')
    for dy in (-0.1, 0.0, 0.1):
        box((s['x'] - 0.075, F + 1.25 + dy, s['z']), (0.085, 0.025, 0.225), 'rope')
# chikara-ishi: stone weights on sticks
for dz in (0, 0.5):
    cyl((6.0, F + 0.35, 1.8 + dz), 0.025, 0.7, 'honey', segments=6)
    cyl((6.0, F + 0.12, 1.8 + dz), 0.14, 0.18, 'stone', segments=8)
# the name board of belts (nafudakake), on the side wall: rows of plaques, a coloured strip per rank
SIDE = hx0 + 0.12
box((SIDE, F + 1.95, -1.6), (0.05, 1.3, 2.6), 'timber')
for row, belt in enumerate(PLAN['belts'][::-1][:6]):
    y = F + 2.45 - row * 0.19
    box((SIDE + 0.04, y, -1.6), (0.02, 0.04, 2.3), 'mat' if False else 'black')
    box((SIDE + 0.05, y - 0.07, -2.75), (0.02, 0.1, 0.08), 'timber')
    mat('belt-' + belt['name'], colour=HEX(belt['colour']))
    box((SIDE + 0.05, y - 0.07, -2.62), (0.025, 0.1, 0.16), 'belt-' + belt['name'])
    for k in range(int(rng.integers(2, 7))):
        box((SIDE + 0.05, y - 0.07, -2.35 + k * 0.22), (0.02, 0.13, 0.16), 'honey')
        box((SIDE + 0.062, y - 0.07, -2.35 + k * 0.22), (0.005, 0.07, 0.03), 'black')
# a long wall mirror, and stacked mats in the corner
box((SIDE, F + 1.2, -4.4), (0.05, 1.8, 2.2), 'timber')
box((SIDE + 0.03, F + 1.2, -4.4), (0.02, 1.65, 2.05), 'glass')
mats = next(s for s in PLAN['solid'] if s['what'] == 'stacked mats')
for i in range(6):
    box((mats['x'], F + 0.06 + i * 0.1, mats['z']), (1.0, 0.09, 1.0), 'mat' if i % 2 else 'mat2', euler=(0, 0.08 * (i % 3 - 1), 0))
# the weapons rack on the other side wall: bo staffs standing, bokken across
RACK = hx1 - 0.15
box((RACK, F + 0.25, -0.8), (0.25, 0.08, 2.2), 'timber')
box((RACK, F + 1.6, -0.8), (0.2, 0.1, 2.2), 'timber')
for dz in (-1.8, 0.2):
    box((RACK, F + 0.95, -0.8 + dz / 2 + (0.5 if dz < 0 else -0.5)), (0.08, 1.5, 0.08), 'timber')
for i in range(6):
    cyl((RACK - 0.02, F + 1.15, -1.7 + i * 0.36), 0.03, 1.8, 'honey', segments=6)
for i in range(3):
    box((RACK - 0.05, F + 1.78 + i * 0.14, -0.8), (0.05, 0.05, 1.0), 'dark' if i % 2 else 'honey')
# the punching bag, hanging from a beam
bag = next(s for s in PLAN['solid'] if s['what'] == 'punching bag')
box((bag['x'], TOP - 0.3, bag['z']), (0.2, 0.2, 3.2), 'timber', 'dojo-high')
box((bag['x'], F + 2.4, bag['z']), (0.03, 1.0, 0.03), 'dark')
cyl((bag['x'], F + 1.25, bag['z']), 0.27, 1.3, 'leather', segments=10)
for dy in (-0.5, 0.5):
    cyl((bag['x'], F + 1.25 + dy, bag['z']), 0.28, 0.06, 'dark', segments=10)
# a bench and a clock by the way in
box((-2.9, F + 0.42, 2.2), (2.4, 0.08, 0.38), 'honey')
for x in (-3.9, -1.9):
    box((x, F + 0.2, 2.2), (0.08, 0.4, 0.3), 'timber')
cyl((0, F + 2.75, 2.5 - 0.14), 0.2, 0.06, 'white', segments=12, euler=(math.pi / 2, 0, 0))
box((0, F + 2.8, 2.5 - 0.18), (0.02, 0.13, 0.01), 'black')
box((0.04, F + 2.75, 2.5 - 0.18), (0.1, 0.02, 0.01), 'black')

# ---------------------------------------------------------------- the genkan: shoe racks and slippers
for x in (-1.72, 1.72):
    box((x, F + 0.6, 4.7), (0.42, 1.2, 1.8), 'timber-tex')
    for k in range(4):
        box((x - (0.215 if x < 0 else -0.215), F + 0.2 + k * 0.28, 4.7), (0.01, 0.02, 1.7), 'dark')
for i, x in enumerate((-0.9, -0.3, 0.3, 0.9)):
    for dx in (-0.07, 0.07):
        box((x + dx, F + 0.04, 3.1), (0.1, 0.05, 0.26), 'red' if i % 2 else 'blue')

# ---------------------------------------------------------------- the changing room
for s in [s for s in PLAN['solid'] if s['what'] == 'lockers']:
    box((s['x'], F + 0.95, s['z']), (1.1, 1.9, 0.6), 'blue')
    box((s['x'], F + 0.95, s['z'] - 0.31), (0.02, 1.85, 0.01), 'dark')
    for dx in (-0.3, 0.3):
        box((s['x'] + dx, F + 1.6, s['z'] - 0.31), (0.2, 0.04, 0.01), 'dark')
box((-4.9, F + 0.42, 4.1), (2.2, 0.08, 0.4), 'honey')
for x in (-5.8, -4.0):
    box((x, F + 0.2, 4.1), (0.08, 0.4, 0.3), 'timber')
for i, z in enumerate((3.2, 4.0, 4.8, 5.5)):
    box((-2.2, F + 1.6, z), (0.05, 0.05, 0.05), 'timber')
    box((-2.28, F + 1.25, z), (0.08, 0.7, 0.5), 'white')  # a gi on its hook
    mat('belt-%d' % i, colour=HEX(PLAN['belts'][i + 1]['colour']))
    box((-2.3, F + 1.12, z), (0.09, 0.08, 0.52), 'belt-%d' % i)
basin = next(s for s in PLAN['solid'] if s['what'] == 'wash basin')
box((basin['x'], F + 0.4, basin['z']), (0.5, 0.8, 0.5), 'timber-tex')
cyl((basin['x'], F + 0.85, basin['z']), 0.22, 0.12, 'white', segments=10)
box((basin['x'] - 0.2, F + 1.5, basin['z']), (0.04, 0.6, 0.5), 'glass')

# ---------------------------------------------------------------- Sensei's tea room
alcove = next(s for s in PLAN['solid'] if s['what'] == 'alcove')
span(7.8, 8.88, F, F + 0.16, 3.2, 5.4, 'planks-dark')
box((8.82, F + 1.4, 4.3), (0.03, 1.3, 0.5), 'scroll-a')
cyl((8.35, F + 0.3, 4.3), 0.1, 0.28, 'blue', segments=8, top=0.06)
for dz, colour in ((-0.06, 'red'), (0.05, 'white'), (0.0, 'green')):
    cyl((8.35, F + 0.55, 4.3 + dz), 0.015, 0.3, 'green', segments=4)
    box((8.35, F + 0.72, 4.3 + dz), (0.08, 0.08, 0.08), colour)
table = next(s for s in PLAN['solid'] if s['what'] == 'low table')
box((table['x'], F + 0.3, table['z']), (1.3, 0.06, 0.8), 'timber')
for dx in (-0.55, 0.55):
    for dz in (-0.32, 0.32):
        box((table['x'] + dx, F + 0.14, table['z'] + dz), (0.06, 0.28, 0.06), 'timber')
cyl((table['x'], F + 0.42, table['z']), 0.1, 0.16, 'dark', segments=8, top=0.07)
for dx in (-0.35, 0.35):
    cyl((table['x'] + dx, F + 0.37, table['z'] + 0.15), 0.05, 0.08, 'white', segments=8)
for dx, dz in ((-1.0, 0), (1.0, 0), (0, -0.75), (0, 0.75)):
    box((table['x'] + dx, F + 0.05, table['z'] + dz), (0.55, 0.1, 0.55), 'cushion')
desk = next(s for s in PLAN['solid'] if s['what'] == 'desk')
box((desk['x'], F + 0.36, desk['z']), (1.3, 0.06, 0.6), 'timber')
for dx in (-0.55, 0.55):
    box((desk['x'] + dx, F + 0.17, desk['z']), (0.08, 0.34, 0.5), 'timber')
box((desk['x'] - 0.2, F + 0.4, desk['z']), (0.5, 0.02, 0.35), 'paper')
cyl((desk['x'] + 0.35, F + 0.43, desk['z'] - 0.1), 0.05, 0.08, 'black', segments=6)
box((7.0, F + 1.6, 2.5 + 0.22), (3.0, 0.06, 0.3), 'timber')
for i, x in enumerate((5.8, 6.4, 7.0, 7.6, 8.2)):
    cyl((x, F + 1.68, 2.5 + 0.22), 0.06, 0.1, 'gold', segments=8)
    cyl((x, F + 1.83, 2.5 + 0.22), 0.09 if i % 2 else 0.07, 0.2, 'gold', segments=8, top=0.12)
box((7.0, F + 2.0, 2.5 + 0.13), (1.6, 0.08, 0.04), 'black')  # her own black belt, on display
box((6.2, F + 1.85, 2.5 + 0.13), (0.08, 0.3, 0.04), 'black')
box((7.8, F + 1.85, 2.5 + 0.13), (0.08, 0.3, 0.04), 'black')

# ---------------------------------------------------------------- the grounds
for s in PLAN['solid']:
    x, z = s['x'], s['z']
    if s['what'] == 'lantern':  # a stone lantern (tōrō): foot, pillar, light box, cap, jewel
        cyl((x, 0.1, z), 0.38, 0.5, 'stone-tex', segments=6)
        cyl((x, 0.75, z), 0.14, 0.9, 'stone-tex', segments=6)
        box((x, 1.3, z), (0.62, 0.14, 0.62), 'stone-tex')
        box((x, 1.56, z), (0.46, 0.4, 0.46), 'stone-tex')
        box((x, 1.56, z), (0.3, 0.26, 0.48), 'lamp')
        box((x, 1.56, z), (0.48, 0.26, 0.3), 'lamp')
        cyl((x, 1.92, z), 0.55, 0.32, 'stone-tex', segments=6, top=0.08)
        box((x, 2.14, z), (0.14, 0.16, 0.14), 'stone-tex')
    elif s['what'] == 'pine':  # a cloud-pruned pine
        cyl((x, 1.2, z), 0.18, 2.6, 'bark', segments=6, top=0.1, euler=(0.1, 0, 0.15))
        for dx, y, dz, r in ((0.3, 2.4, 0, 1.2), (-0.6, 1.8, 0.4, 0.9), (0.7, 1.4, -0.4, 0.8), (0.1, 3.0, 0.1, 0.8)):
            cyl((x + dx, y, z + dz), r, 0.4, 'pine', segments=7, top=r * 0.75)
            box((x + dx * 0.5, y - 0.3, z + dz * 0.5), (abs(dx) + 0.1, 0.1, 0.1), 'bark')
    elif s['what'] == 'water basin':  # a stone basin with a bamboo spout dripping in
        box((x, 0.25, z), (0.8, 0.6, 0.8), 'stone-tex')
        box((x, 0.555, z), (0.56, 0.02, 0.56), 'water')
        cyl((x + 0.6, 0.45, z), 0.04, 0.9, 'bamboo', segments=6)
        cyl((x + 0.42, 0.88, z), 0.035, 0.45, 'bamboo', segments=6, euler=(0, 0, math.pi / 2 - 0.25))
        cyl((x - 0.35, 0.1, z + 0.6), 0.2, 0.25, 'stone', segments=6)
    elif s['what'] == 'makiwara' and z > 8:  # the outdoor makiwara
        cyl((x, 0.65, z), 0.11, 1.7, 'honey', segments=6, top=0.06)
        box((x, 1.3, z + 0.07), (0.22, 0.32, 0.08), 'straw')
        for dy in (-0.1, 0.0, 0.1):
            box((x, 1.3 + dy, z + 0.075), (0.225, 0.025, 0.085), 'rope')
        cyl((x, 0.02, z), 0.5, 0.06, 'gravel', segments=10)
# the gate: two posts, a tie beam and a little tiled roof
gate_z = 15
for x in (-1.9, 1.9):
    box((x, 1.35, gate_z), (0.26, 2.7, 0.26), 'timber')
    box((x, 0.1, gate_z), (0.4, 0.2, 0.4), 'stone')
box((0, 2.2, gate_z), (4.0, 0.16, 0.16), 'timber')
box((0, 2.82, gate_z), (4.8, 0.18, 0.3), 'timber')
for side in (-1, 1):
    mesh([(-2.7, 3.55, gate_z), (2.7, 3.55, gate_z), (2.9, 2.95, gate_z + side * 0.9), (-2.9, 2.95, gate_z + side * 0.9)], [(0, 1, 2, 3)], 'tiles', 'dojo-base', thickness=0.12)
box((0, 3.6, gate_z), (5.6, 0.14, 0.2), 'tile')
# stepping stones up the path to the steps
for i, z in enumerate(np.arange(sz1 + 0.5, gate_z - 0.4, 0.85)):
    box((0.12 * math.sin(i * 1.7), -0.12, z), (0.75 + 0.1 * (i % 2), 0.3, 0.55), 'stone-tex', euler=(0, 0.25 * math.sin(i * 2.3), 0))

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
for empty in [o for o in bpy.data.objects if o.type == 'EMPTY']:
    bpy.data.objects.remove(empty)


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
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'dojo.blend'))
    shots = os.path.join(HERE, 'shots')
    os.makedirs(shots, exist_ok=True)
    paths = []
    for i, (eye, target, hide) in enumerate([
        ((14, 9, 26), (0, 2, 2), ()),
        ((-16, 12, -14), (0, 2, 0), ()),
        ((10, 20, 16), (0, 0, -1), ('dojo-roof',)),
        ((0.5, 22, 4), (0, 0, 0), ('dojo-roof', 'dojo-high')),
    ]):
        path = os.path.join(shots, f'{i}.png')
        render(path, eye, target, hide)
        paths.append(path)
    B.sheet(paths, os.path.join(HERE, 'preview-sheet.png'), columns=2)
