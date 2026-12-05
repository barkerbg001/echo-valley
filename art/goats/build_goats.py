# Builds Echo Valley's goats in Blender and exports public/creatures/goat-white.glb and goat-brown.glb.
#
# A sturdy little mountain goat in the game's chunky style, standing with its hooves at the model's
# origin: a deep body, a neck and head that drop to graze, swept-back ridged horns, floppy-ish ears that
# flick, a beard, amber eyes with the goat's sideways pupils, a short tail that flicks up, and four
# legs in two parts each with dark hooves. Two coats from the one model: white (cream face, pale
# horns) and brown (a dark stripe down the back, a cream muzzle, a dark beard).
# Animations: idle, walk, run, graze, look, bleat, hop.
#
#   blender --background --factory-startup --python art/goats/build_goats.py
import os
import sys
import math

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else r'C:\Users\barke_l6e0e8k\Documents\GitHub\echo-valley\art\goats'
sys.path.insert(0, os.path.dirname(HERE))
import importlib
import numpy as np
import blocky as B
importlib.reload(B)
from mathutils import Matrix, Vector

REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(REPO, 'public', 'creatures')
rx = lambda deg: Matrix.Rotation(math.radians(deg), 3, 'X')
ry = lambda deg: Matrix.Rotation(math.radians(deg), 3, 'Y')

B.reset()


def coat(size, base, seed, count=1600, length=(3, 7), mottle=0.1):
    """Soft short fur: gently mottled, with fine strands a little lighter and darker than the coat."""
    img = B.mottled(size, base, seed, mottle)
    return np.clip(B.strands(img, base, seed + 1, count, length, droop=0.5, light=(0.86, 1.1)), 0, 1)


S = dict(smooth=True)
# ---------------------------------------------------------------- the white goat's colours (the brown's come later)
# (an off-white: the valley's sunlight takes anything whiter to a flat glare)
MATS = {
    'coat': B.material('Coat', coat(120, (0.78, 0.76, 0.7), 31), **S),
    'belly': B.material('Belly', coat(64, (0.82, 0.81, 0.76), 32, count=300), **S),
    'stripe': B.material('Stripe', coat(64, (0.74, 0.71, 0.64), 33, count=300), **S),
    'face': B.material('Face', coat(64, (0.8, 0.78, 0.72), 34, count=300), **S),
    'muzzle': B.material('Muzzle', colour=(0.76, 0.7, 0.64)),
    'nose': B.material('Nose', colour=(0.62, 0.48, 0.46), rough=0.5),
    'ear': B.material('EarInside', colour=(0.86, 0.68, 0.62)),
    'beard': B.material('Beard', coat(32, (0.74, 0.72, 0.66), 35, count=120, length=(4, 9)), **S),
    'horn': B.material('Horn', B.wavy(32, (0.62, 0.56, 0.46), (0.5, 0.44, 0.36), 36, gap=2), rough=0.6, **S),
    'hoof': B.material('Hoof', colour=(0.24, 0.21, 0.19), rough=0.6),
    'eye': B.material('Eye', colour=(0.86, 0.62, 0.18), rough=0.2),
    'pupil': B.material('Pupil', colour=(0.04, 0.03, 0.03), rough=0.2),
    'glint': B.material('Glint', colour=(0.96, 0.96, 0.92), rough=0.2),
}

# ---------------------------------------------------------------- skeleton (faces -Y; hooves at z = 0)
BONES = [
    ('root', (0, 0, 0), (0, 0, 0.1), None),
    ('body', (0, 0.32, 0.62), (0, -0.3, 0.62), 'root'),
    ('tail', (0, 0.36, 0.74), (0, 0.42, 0.82), 'body'),
    ('neck', (0, -0.3, 0.7), (0, -0.4, 0.92), 'body'),
    ('head', (0, -0.42, 0.96), (0, -0.64, 0.9), 'neck'),
]
for side, s in (('L', 1), ('R', -1)):
    BONES += [
        (f'ear.{side}', (0.07 * s, -0.44, 1.0), (0.17 * s, -0.43, 0.97), 'head'),
        (f'leg.F.{side}', (0.1 * s, -0.24, 0.52), (0.1 * s, -0.24, 0.28), 'body'),
        (f'shin.F.{side}', (0.1 * s, -0.24, 0.28), (0.1 * s, -0.24, 0.02), f'leg.F.{side}'),
        (f'leg.B.{side}', (0.1 * s, 0.24, 0.54), (0.1 * s, 0.28, 0.3), 'body'),
        (f'shin.B.{side}', (0.1 * s, 0.28, 0.3), (0.1 * s, 0.25, 0.02), f'leg.B.{side}'),
    ]
rig = B.skeleton('Goat', BONES)

# ---------------------------------------------------------------- the goat
body = B.Body(rig, MATS, tile=0.3)
body.block((0, 0.0, 0.61), (0.34, 0.62, 0.37), 'body', 'coat', bevel=0.05, taper=0.92)
body.block((0, -0.27, 0.6), (0.32, 0.16, 0.38), 'body', 'coat', bevel=0.05)  # chest
body.block((0, 0.29, 0.63), (0.32, 0.14, 0.34), 'body', 'coat', bevel=0.05, taper=0.9)  # rump
body.block((0, 0.0, 0.425), (0.26, 0.5, 0.04), 'body', 'belly', bevel=0.015)
body.block((0, 0.02, 0.796), (0.07, 0.66, 0.012), 'body', 'stripe', bevel=0.004)  # down the back
body.block((0, 0.4, 0.79), (0.06, 0.1, 0.045), 'tail', 'coat', bevel=0.015, rotate=rx(-40))
body.block((0, 0.43, 0.83), (0.045, 0.05, 0.03), 'tail', 'stripe', bevel=0.01, rotate=rx(-40))
# neck, leaning forward, with a little mane of the back's stripe
body.block((0, -0.37, 0.82), (0.15, 0.14, 0.3), 'neck', 'coat', bevel=0.03, rotate=rx(28))
body.block((0, -0.31, 0.86), (0.04, 0.06, 0.22), 'neck', 'stripe', bevel=0.01, rotate=rx(28))
# head: a long face, a soft muzzle and a pink-grey nose
body.block((0, -0.5, 0.97), (0.15, 0.2, 0.15), 'head', 'face', bevel=0.03)
body.block((0, -0.63, 0.92), (0.11, 0.12, 0.1), 'head', 'muzzle', bevel=0.025, taper=0.9)
body.block((0, -0.69, 0.935), (0.07, 0.012, 0.035), 'head', 'nose', bevel=0.004)
for s in (1, -1):
    body.block((0.074 * s, -0.5, 1.0), (0.012, 0.04, 0.032), 'head', 'eye', bevel=0.004)
    body.block((0.08 * s, -0.5, 1.0), (0.004, 0.028, 0.009), 'head', 'pupil', bevel=0)  # sideways, like a goat's
    body.block((0.081 * s, -0.51, 1.01), (0.003, 0.007, 0.007), 'head', 'glint', bevel=0)
# beard
body.cone((0, -0.62, 0.88), (0, 0.15, -1), 0.11, 0.028, 'head', 'beard', sides=4, tip=0.006)
# horns: two segments each, rising then sweeping back, with the base hidden in the head
for s in (1, -1):
    d1 = Vector((0.18 * s, 0.45, 1)).normalized()
    b1 = Vector((0.04 * s, -0.47, 1.02))
    body.cone(tuple(b1), tuple(d1), 0.12, 0.028, 'head', 'horn', sides=5, tip=0.019)
    d2 = Vector((0.22 * s, 1, 0.05)).normalized()
    body.cone(tuple(b1 + d1 * 0.115), tuple(d2), 0.11, 0.019, 'head', 'horn', sides=5, tip=0.004)
# ears, sideways and a little drooped, pink inside
for side, s in (('L', 1), ('R', -1)):
    body.block((0.12 * s, -0.435, 0.985), (0.11, 0.045, 0.03), f'ear.{side}', 'face', bevel=0.01, rotate=ry(-14 * s))
    body.block((0.125 * s, -0.457, 0.985), (0.08, 0.004, 0.018), f'ear.{side}', 'ear', bevel=0, rotate=ry(-14 * s))
# legs: upper and lower, dark hooves on the lower
for side, s in (('L', 1), ('R', -1)):
    body.block((0.1 * s, -0.24, 0.41), (0.1, 0.12, 0.26), f'leg.F.{side}', 'coat', bevel=0.02)
    body.block((0.1 * s, -0.24, 0.17), (0.075, 0.085, 0.24), f'shin.F.{side}', 'coat', bevel=0.015)
    body.block((0.1 * s, -0.245, 0.03), (0.085, 0.1, 0.06), f'shin.F.{side}', 'hoof', bevel=0.01)
    body.block((0.1 * s, 0.26, 0.43), (0.12, 0.16, 0.26), f'leg.B.{side}', 'coat', bevel=0.025)
    body.block((0.1 * s, 0.265, 0.17), (0.075, 0.085, 0.25), f'shin.B.{side}', 'coat', bevel=0.015)
    body.block((0.1 * s, 0.255, 0.03), (0.085, 0.1, 0.06), f'shin.B.{side}', 'hoof', bevel=0.01)
goat = body.build('Goat')

# ---------------------------------------------------------------- animations
A = B.Animator(rig)
legs = lambda fl, fr, bl, br, sfl=0, sfr=0, sbl=0, sbr=0: {
    'leg.F.L': (fl, 0), 'leg.F.R': (fr, 0), 'leg.B.L': (bl, 0), 'leg.B.R': (br, 0),
    'shin.F.L': (sfl, 0), 'shin.F.R': (sfr, 0), 'shin.B.L': (sbl, 0), 'shin.B.R': (sbr, 0)}

A.animation('idle', [
    (1, {'lift': 0.0, 'neck': (0, 0), 'ear.L': (0, 0), 'ear.R': (0, 0), 'tail': (0, 0)}),
    (16, {'lift': -0.006, 'neck': (3, 6), 'head': (2, 0), 'ear.L': (-20, 0), 'ear.R': (0, 0), 'tail': (10, 0)}),
    (20, {'lift': -0.006, 'neck': (3, 6), 'head': (2, 0), 'ear.L': (10, 0), 'ear.R': (0, 0), 'tail': (0, 0)}),
    (36, {'lift': 0.0, 'neck': (-2, -8), 'head': (-3, 0), 'ear.L': (0, 0), 'ear.R': (-15, 0)}),
    (48, {'lift': -0.004, 'neck': (0, -4), 'ear.L': (0, 0), 'ear.R': (5, 0), 'tail': (15, 0)}),
])
# walk: a four-beat stride, diagonal legs together
stride = {**legs(22, -22, -20, 22), 'neck': (4, 0), 'tail': (5, 0), 'lift': 0.0}
passing = {**legs(0, 0, 0, 0, sfr=-45, sbl=-40), 'neck': (0, 0), 'lift': 0.018}
A.animation('walk', [(1, stride), (5, passing), (9, B.mirror(stride)), (13, B.mirror(passing))])
# run: a bounding gallop, front legs together then back legs together, the body rocking
reach = {**legs(40, 34, -38, -32, sfl=-10, sfr=-10), 'body': (6, 0), 'neck': (-8, 0), 'tail': (30, 0), 'lift': 0.1}
gather = {**legs(-30, -36, 32, 38, sfl=-60, sfr=-55, sbl=-50, sbr=-45), 'body': (-6, 0), 'neck': (10, 0), 'tail': (15, 0), 'lift': 0.02}
A.animation('run', [(1, reach), (5, gather)])
# graze: head right down to the grass, nibbling, with a chew and an ear flick
down = {'neck': (95, 0), 'head': (35, 0), 'body': (-4, 0), **legs(-6, -6, 0, 0), 'lift': -0.02}
A.animation('graze', [
    (1, {}), (10, down), (14, {**down, 'head': (42, 6)}), (18, {**down, 'head': (35, -6)}), (22, {**down, 'head': (42, 0)}),
    (28, {**down, 'ear.L': (-20, 0), 'head': (36, 4)}), (34, {**down, 'head': (42, -4), 'tail': (20, 0)}), (40, down), (52, {}),
])
# look: head up and round, one way then the other, ears pricked
up = {'neck': (-10, 0), 'head': (-8, 0), 'ear.L': (-25, 0), 'ear.R': (-25, 0)}
A.animation('look', [
    (1, {}), (8, {**up, 'neck': (-10, 40), 'head': (-8, 15)}), (22, {**up, 'neck': (-10, 40), 'head': (-8, 15)}),
    (30, {**up, 'neck': (-10, -38), 'head': (-8, -15)}), (44, {**up, 'neck': (-10, -38), 'head': (-8, -15)}), (52, {}),
], loop=False)
# bleat: chin up, a shake of the head
call = {'neck': (-25, 0), 'head': (-35, 0), 'ear.L': (15, 0), 'ear.R': (15, 0), 'tail': (20, 0)}
A.animation('bleat', [(1, {}), (6, call), (9, {**call, 'head': (-35, 0, 8)}), (12, {**call, 'head': (-35, 0, -8)}), (15, call), (22, {})], loop=False)
# hop: a playful spring straight up with all four legs tucked, and a kick of the back legs
tuck = {**legs(30, 30, -30, -30, sfl=-70, sfr=-70, sbl=-60, sbr=-60), 'tail': (30, 0), 'neck': (-10, 0)}
A.animation('hop', [
    (1, {}), (4, {**legs(-10, -10, 15, 15, sbl=-30, sbr=-30), 'lift': -0.06, 'body': (-6, 0)}),
    (9, {**tuck, 'lift': 0.38, 'body': (5, 0)}), (12, {**tuck, 'lift': 0.42, 'body': (-6, 0), 'leg.B.L': (-55, 0), 'leg.B.R': (-55, 0), 'shin.B.L': (-10, 0), 'shin.B.R': (-10, 0)}),
    (16, {**legs(15, 15, -10, -10), 'lift': 0.12, 'body': (-4, 0)}), (19, {**legs(5, 5, 0, 0), 'lift': -0.04}), (24, {}),
], loop=False)
A.finish()

# ---------------------------------------------------------------- previews, export (white, then brown)
previews = os.environ.get('PREVIEWS', '1') == '1'
eye, target = (2.0, -2.6, 1.3), (0, 0, 0.55)
shots = [('rest', None, 1), ('walk', 'walk', 1), ('run', 'run', 1), ('graze', 'graze', 22), ('look', 'look', 14), ('bleat', 'bleat', 8), ('hop', 'hop', 12)]
paths = []
if previews:
    for name, action, frame in shots:
        p = os.path.join(HERE, f'preview-white-{name}.png')
        B.preview(rig, p, action, frame, eye, target, 300, 50)
        paths.append(p)
size_white = B.export(os.path.join(OUT, 'goat-white.glb'))

# the brown goat: the same goat in a warm brown coat, a dark stripe and beard, a cream muzzle
B.repaint(MATS['coat'], coat(120, (0.55, 0.36, 0.22), 41))
B.repaint(MATS['belly'], coat(64, (0.72, 0.58, 0.42), 42, count=300))
B.repaint(MATS['stripe'], coat(64, (0.26, 0.17, 0.11), 43, count=300))
B.repaint(MATS['face'], coat(64, (0.58, 0.39, 0.24), 44, count=300))
B.repaint(MATS['muzzle'], colour=(0.86, 0.76, 0.6))
B.repaint(MATS['beard'], coat(32, (0.3, 0.2, 0.13), 45, count=120, length=(4, 9)))
B.repaint(MATS['horn'], B.wavy(32, (0.42, 0.36, 0.3), (0.32, 0.27, 0.22), 46, gap=2))
B.repaint(MATS['ear'], colour=(0.7, 0.5, 0.42))
if previews:
    for name, action, frame in (shots[0], shots[3]):
        p = os.path.join(HERE, f'preview-brown-{name}.png')
        B.preview(rig, p, action, frame, eye, target, 300, 50)
        paths.append(p)
    B.sheet(paths, os.path.join(HERE, 'preview-sheet.png'), columns=3)
size_brown = B.export(os.path.join(OUT, 'goat-brown.glb'))

import bpy
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'goats.blend'))
print('GOATS', {'white': size_white, 'brown': size_brown, 'triangles': sum(len(p.vertices) - 2 for p in goat.data.polygons), 'actions': [a.name for a in A.actions]})
