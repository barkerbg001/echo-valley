# Builds the kit for Grut's cave in Blender and exports public/buildings/cave-kit.glb.
#
# Grut the orc wrestler has dug his home into a mountain. Every valley's cave is laid out differently
# by the game (sources/Game/State/caveLogic.js), on a grid of 6 m cells, so this is a kit of pieces the
# game puts together, each its own object named `cave-<piece>`:
#   rock:  floor (a 6 x 6 slab of packed earth and stone, top at y = 0; the game shears it into ramps),
#          ceiling (rock overhead with a few stalactites, its underside at y = 0), wall (a lumpy rock
#          face 6 m wide and 4.4 m high facing +z, stacked and stretched for taller walls), pillar (the
#          rock where walls meet), frame (heavy timbers round the mouth).
#   props: bed (Grut's: a log frame, straw and a fur), rug, barrel, torch (on a wall bracket), mushrooms
#          (a glowing cluster), shroom (one big one), crystals, stalagmite, cart (a mine cart on rails,
#          full of ore), timbers (a pit prop of posts and a beam), crates, ring (a wrestling ring).
# Game units: x across, y up, z towards the viewer; each prop faces +z and stands on y = 0, with
# wall pieces (torch, timbers) backed against z = 0.
#
#   blender --background --factory-startup --python art/cave/build_cave.py
import os
import sys
import math

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else r'C:\Users\barke_l6e0e8k\Documents\GitHub\echo-valley\art\cave'
sys.path.insert(0, os.path.dirname(HERE))
import importlib
import numpy as np
import bpy
import bmesh
from mathutils import Vector
import blocky as B
importlib.reload(B)

REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(REPO, 'public', 'buildings', 'cave-kit.glb')
CELL = 6.0
WALL = 4.4

B.reset()
rng = np.random.default_rng(11)

HEX = lambda h: tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))
C = {k: HEX(v) for k, v in dict(
    rock='#7d7368', rock2='#5f574f', earth='#6e5a45', timber='#6b4a2e', timber2='#4f3622', straw='#d2b46a',
    fur='#7a5a3c', fur2='#5a4029', iron='#3d3f44', ore='#9a8f84', gold='#e0b84a', cloth='#a8443a', blue='#3e5f9a',
    cap='#3fd6b4', stem='#e9e0c8', crystal='#9a7cff', crystal2='#cdbdff', flame='#ffb347', flame2='#fff0a0',
    rope='#c9a66b', pad='#2d2d33', canvas='#d8cfb8', crate='#a07a4a', leather='#7a3b2a',
).items()}


# ---------------------------------------------------------------- textures
def rock_tex(size=64, base=C['rock'], seed=1):
    img = B.mottled(size, base, seed, 0.3, scale=2)
    cracks = B.noise(size, 3, seed + 7)
    img[np.abs(cracks - 0.5) < 0.025] *= 0.55  # thin dark cracks
    img *= 0.9 + B.noise(size, 6, seed + 3)[..., None] * 0.2
    return np.clip(img, 0, 1)


def earth_tex(size=64):
    img = B.mottled(size, C['earth'], 21, 0.25)
    for _ in range(90):  # pebbles
        x, y = rng.integers(0, size, 2)
        img[y:y + 2, x:x + 2] = np.array(C['ore']) * (0.8 + rng.random() * 0.3)
    return np.clip(img, 0, 1)


def planks_tex(size=64, base=C['timber'], board=10):
    img = np.ones((size, size, 3)) * np.array(base)
    for row in range(0, size, board):
        img[row:row + board] *= 0.88 + rng.random() * 0.22
        img[row] *= 0.55
    img *= 0.94 + B.noise(size, 4, 31)[..., None] * 0.12
    return np.clip(img, 0, 1)


M = {}
def mat(name, pixels=None, colour=None, metres=1.0):
    if name not in M:
        M[name] = (B.material(name, pixels, colour or (0.5, 0.5, 0.5)), metres)
    return name


for name, colour in C.items():
    mat(name, colour=colour)
mat('rock-tex', rock_tex(), metres=2.4)
mat('rock-dark', rock_tex(base=C['rock2'], seed=4), metres=2.4)
mat('earth-tex', earth_tex(), metres=2.0)
mat('timber-tex', planks_tex(), metres=1.2)
mat('crate-tex', planks_tex(base=C['crate'], board=8), metres=0.8)
mat('fur-tex', B.fur(64, C['fur'], 41, count=1600), metres=1.0)
mat('straw-tex', B.fur(64, C['straw'], 42, count=1400, length=(4, 10)), metres=0.8)

# ---------------------------------------------------------------- helpers (as in art/dojo/build_dojo.py)
GROUPS = {}
CURRENT = ['floor']


def piece(name):
    CURRENT[0] = name
    GROUPS.setdefault(name, [])


def to_blender(x, y, z):
    """The game's (x, y up, z towards the viewer) to Blender's (x, -z, y), which glTF turns back."""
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


def finish(obj, material, euler=None):
    m, metres = M[material]
    obj.data.materials.append(m)
    bpy.context.scene.collection.objects.link(obj)
    if euler:
        obj.rotation_euler = (euler[0], -euler[2], euler[1])
    bpy.context.view_layer.update()
    uv_world(obj, metres)
    GROUPS[CURRENT[0]].append(obj)
    return obj


def box(c, s, material, euler=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * s[0], v.co.y * s[2], v.co.z * s[1]))
    me = bpy.data.meshes.new('box')
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new('box', me)
    obj.location = to_blender(*c)
    return finish(obj, material, euler)


def cyl(c, radius, height, material, segments=8, top=None, euler=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius if top is None else top, depth=height)
    me = bpy.data.meshes.new('cyl')
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new('cyl', me)
    obj.location = to_blender(*c)
    return finish(obj, material, euler)


def mesh(verts, faces, material):
    me = bpy.data.meshes.new('mesh')
    me.from_pydata([to_blender(*v) for v in verts], [], faces)
    me.update()
    obj = bpy.data.objects.new('mesh', me)
    return finish(obj, material)


def sheet(nu, nv, point, material, back=None):
    """A grid of quads, point(u, v) → game (x, y, z) for u, v in 0..1; `back` closes it into a slab."""
    verts = [point(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
    faces = [(j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i) for j in range(nv) for i in range(nu)]
    return mesh(verts, faces, material)


LUMPS = B.noise(64, 2, 5)
def lump(a, b):
    """Smooth noise 0..1 at (a, b) metres, the same everywhere it is asked (so pieces can share edges)."""
    x = int((a * 7) % 64)
    y = int((b * 7) % 64)
    return float(LUMPS[y, x])


def taper(u):
    """1 in the middle of a piece, 0 at its two ends, so neighbouring pieces meet flush."""
    return min(1.0, min(u, 1 - u) * 6)


# ---------------------------------------------------------------- rock: floor, ceiling, wall, pillar, frame
half = CELL / 2
piece('floor')
# faces up: the quads wound from +x back to -x
sheet(12, 12, lambda u, v: (-half + (1 - u) * CELL, (lump((1 - u) * CELL, v * CELL) - 0.5) * 0.12 * taper(u) * taper(v), -half + v * CELL), 'earth-tex')
for _ in range(7):  # loose stones
    x, z = rng.uniform(-2.4, 2.4, 2)
    box((x, 0.04, z), (rng.uniform(0.2, 0.45), 0.16, rng.uniform(0.2, 0.4)), 'rock-tex', euler=(0, rng.uniform(0, 3), 0))

piece('ceiling')
# faces down
sheet(12, 12, lambda u, v: (-half + u * CELL, -(lump(u * CELL + 20, v * CELL) - 0.3) * 0.35 * taper(u) * taper(v), -half + v * CELL), 'rock-dark')
for _ in range(5):  # stalactites
    x, z = rng.uniform(-2.2, 2.2, 2)
    length = rng.uniform(0.35, 0.8)
    cyl((x, -length / 2, z), rng.uniform(0.12, 0.22), length, 'rock-dark', segments=6, top=0.01, euler=(math.pi, 0, 0))

piece('wall')
# lumpy in the middle, flat at all four edges, so walls stacked or side by side meet without a crack
sheet(14, 10, lambda u, v: (-half + u * CELL, v * WALL, (0.1 + lump(u * CELL, v * WALL + 40) * 0.45) * taper(u) * taper(v)), 'rock-tex')

piece('pillar')
cyl((0, WALL / 2, 0), 0.55, WALL, 'rock-tex', segments=7, top=0.45)
cyl((0, 0.3, 0), 0.7, 0.6, 'rock-tex', segments=7, top=0.55)

piece('frame')  # the mouth: two posts and a lintel under the cliff
for x in (-2.55, 2.55):
    box((x, 1.8, 0.2), (0.4, 3.6, 0.4), 'timber-tex')
box((0, 3.75, 0.2), (6.0, 0.45, 0.5), 'timber-tex')
box((0, 3.75, 0.48), (1.6, 0.6, 0.06), 'timber', euler=(0.12, 0, 0))  # a board over the door
for x in (-0.45, 0, 0.45):  # three notches: Grut keeps count
    box((x, 3.78, 0.52), (0.08, 0.38, 0.03), 'timber2')

# ---------------------------------------------------------------- props
piece('bed')  # Grut is big: 2.6 m long
for x in (-1.0, 1.0):
    box((x, 0.2, 0), (0.28, 0.4, 2.6), 'timber-tex')
for z in (-1.2, 1.2):
    box((0, 0.2, z), (2.2, 0.4, 0.28), 'timber-tex')
box((0, 0.48, 0), (1.9, 0.22, 2.4), 'straw-tex')
box((0, 0.62, 0.25), (1.95, 0.1, 1.8), 'fur-tex')
box((0, 0.66, -0.85), (1.2, 0.2, 0.45), 'canvas')

piece('rug')
verts = [(0, 0.02, 0)] + [(math.sin(a) * 1.6, 0.02, math.cos(a) * 1.25) for a in np.linspace(0, math.tau, 13)[:-1]]
mesh(verts, [(0, k + 1, (k + 1) % 12 + 1) for k in range(12)], 'fur-tex')

piece('barrel')
cyl((0, 0.5, 0), 0.42, 1.0, 'timber-tex', segments=10)
for y in (0.18, 0.82):
    cyl((0, y, 0), 0.44, 0.06, 'iron', segments=10)

piece('torch')  # on a wall bracket, at about 2.2 m
box((0, 2.0, 0.05), (0.3, 0.12, 0.1), 'iron')
box((0, 2.1, 0.22), (0.12, 0.6, 0.12), 'timber', euler=(0.35, 0, 0))
box((0, 2.44, 0.33), (0.2, 0.18, 0.2), 'flame')
box((0, 2.6, 0.35), (0.11, 0.16, 0.11), 'flame2')

piece('mushrooms')
for x, z, h, r in [(0, 0, 0.9, 0.42), (0.55, 0.3, 0.55, 0.28), (-0.5, 0.25, 0.45, 0.24), (0.25, -0.45, 0.35, 0.2), (-0.3, -0.4, 0.62, 0.3)]:
    cyl((x, h / 2, z), 0.07 + r * 0.15, h, 'stem', segments=6)
    cyl((x, h, z), r, 0.16, 'cap', segments=8, top=r * 0.45)

piece('shroom')
cyl((0, 0.7, 0), 0.18, 1.4, 'stem', segments=8)
cyl((0, 1.45, 0), 0.75, 0.32, 'cap', segments=10, top=0.3)

piece('crystals')
for x, z, h, tilt, turn in [(0, 0, 1.4, 0, 0), (0.35, 0.15, 0.9, 0.35, 0.5), (-0.32, 0.2, 1.0, -0.3, 1.2), (0.1, -0.35, 0.7, 0.25, 2.5), (-0.2, -0.25, 0.55, -0.4, 4)]:
    cyl((x, h / 2, z), 0.17, h, 'crystal', segments=6, top=0.02, euler=(tilt, turn, 0))
    cyl((x, h * 0.25, z), 0.12, h * 0.4, 'crystal2', segments=6, euler=(tilt, turn, 0))

piece('stalagmite')
cyl((0, 0.6, 0), 0.4, 1.2, 'rock-tex', segments=7, top=0.04)
cyl((0.35, 0.3, 0.1), 0.2, 0.6, 'rock-tex', segments=6, top=0.02)

piece('cart')  # a mine cart on a short run of rails, full of ore, lengthways along x
for z in (-0.45, 0.45):
    box((0, 0.05, z), (2.6, 0.08, 0.08), 'iron')
for x in (-1.1, -0.55, 0, 0.55, 1.1):
    box((x, 0.02, 0), (0.18, 0.06, 1.2), 'timber')
box((0, 0.65, 0), (1.3, 0.7, 0.9), 'timber-tex')
box((0, 0.98, 0), (1.32, 0.06, 0.92), 'iron')
for x in (-0.45, 0.45):
    for z in (-0.47, 0.47):
        cyl((x, 0.22, z), 0.2, 0.08, 'iron', segments=8, euler=(math.pi / 2, 0, 0))
for k in range(6):
    box((rng.uniform(-0.45, 0.45), 1.05, rng.uniform(-0.3, 0.3)), (0.28, 0.22, 0.25), 'gold' if k == 2 else 'ore', euler=(rng.uniform(0, 1), rng.uniform(0, 3), 0))

piece('timbers')  # a pit prop against the wall: two posts and a beam
for x in (-2.4, 2.4):
    box((x, 1.7, 0.3), (0.32, 3.4, 0.32), 'timber-tex')
box((0, 3.45, 0.3), (5.4, 0.32, 0.36), 'timber-tex')

piece('crates')
box((-0.35, 0.4, 0), (0.8, 0.8, 0.8), 'crate-tex')
box((0.5, 0.35, 0.1), (0.7, 0.7, 0.7), 'crate-tex', euler=(0, 0.3, 0))
box((-0.2, 1.15, 0.05), (0.66, 0.66, 0.66), 'crate-tex', euler=(0, -0.25, 0))

piece('ring')  # a wrestling ring: a padded mat, four posts, ropes on two sides
box((0, 0.12, 0), (4.0, 0.24, 4.0), 'canvas')
box((0, 0.02, 0), (4.3, 0.04, 4.3), 'blue')
for x in (-1.9, 1.9):
    for z in (-1.9, 1.9):
        cyl((x, 0.75, z), 0.1, 1.5, 'iron', segments=6)
        box((x, 1.25, z), (0.26, 0.3, 0.26), 'pad')
for x in (-1.9, 1.9):
    for y in (0.6, 0.95, 1.3):
        box((x, y, 0), (0.05, 0.05, 3.8), 'cloth')

# ---------------------------------------------------------------- join each piece into one object, and export
for name, objs in GROUPS.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = f'cave-{name}'
    joined.data.name = f'cave-{name}'

print('exported', B.export(OUT), 'bytes', {n: sum(len(p.vertices) - 2 for p in bpy.data.objects[f'cave-{n}'].data.polygons) for n in GROUPS})
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'cave.blend'))


# ---------------------------------------------------------------- a preview: a few cells put together
def place(name, at, turn=0.0, scale=(1, 1, 1)):
    src = bpy.data.objects[f'cave-{name}']
    obj = src.copy()
    bpy.context.scene.collection.objects.link(obj)
    obj.location = to_blender(*at)
    obj.rotation_euler = (0, 0, turn)
    obj.scale = scale
    obj.hide_render = False
    return obj


SOURCES = [o for o in bpy.data.objects if o.name.startswith('cave-')]
cells = [(0, 0), (0, -6), (6, -6), (-6, -6)]
for cx, cz in cells:
    place('floor', (cx, 0, cz))
for (cx, cz, turn) in [(-3, 0, -math.pi / 2), (3, 0, math.pi / 2), (0, -9, 0), (6, -9, 0), (-6, -9, 0), (9, -6, math.pi / 2), (-9, -6, -math.pi / 2), (3, -3, math.pi), (-3, -3, math.pi), (6, -3, math.pi), (-6, -3, math.pi)]:
    # walls face +z; turn so they face into their cell
    x, z = cx, cz
    if turn == 0:
        place('wall', (x, 0, z))
    elif abs(turn - math.pi) < 0.01:
        place('wall', (x, 0, z), math.pi)
    else:
        place('wall', (x, 0, z), turn)
for (x, z) in [(3, -9), (-3, -9), (9, -9), (-9, -9), (9, -3), (-9, -3), (3, -3), (-3, -3)]:
    place('pillar', (x, 0, z))
place('frame', (0, 0, -3), math.pi)
place('bed', (-6, 0, -7.4), math.pi / 2)
place('rug', (-6, 0, -5.5))
place('torch', (0, 0, -9))
place('barrel', (-8, 0, -4.5))
place('mushrooms', (7.5, 0, -8))
place('crystals', (4.5, 0, -8.2))
place('cart', (6, 0, -4.2))
place('crates', (1.6, 0, -8))
place('stalagmite', (-1.5, 0, -7.5))

# the props on their own, in a row
for k, name in enumerate(['bed', 'rug', 'barrel', 'torch', 'mushrooms', 'shroom', 'crystals', 'stalagmite', 'cart', 'timbers', 'crates', 'ring']):
    place(name, (k * 5.5 - 30, 0, 20))

for src in SOURCES:
    src.hide_render = True
scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.light = 'STUDIO'
scene.display.shading.color_type = 'TEXTURE'
scene.display.shading.show_shadows = True
scene.world = bpy.data.worlds.new('w')
scene.world.color = (0.12, 0.11, 0.1)
shots = os.path.join(HERE, 'shots')
os.makedirs(shots, exist_ok=True)
paths = []
for i, (eye, target, size) in enumerate([((2, 13, 10), (0, 0, -5), 720), ((0, 1.7, 2.5), (0, 1.4, -8), 720), ((0, 14, 52), (0, 0.5, 20), 720)]):
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    cam.location = to_blender(*eye)
    cam.rotation_euler = (to_blender(*target) - to_blender(*eye)).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 24 if i == 1 else 35
    scene.camera = cam
    scene.render.resolution_x = size
    scene.render.resolution_y = int(size * 0.62)
    path = os.path.join(shots, f'{i}.png')
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    paths.append(path)
    bpy.data.objects.remove(cam)
B.sheet(paths, os.path.join(HERE, 'preview-sheet.png'), columns=1)
