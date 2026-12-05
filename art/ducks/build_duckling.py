# Builds Echo Valley's mallard duckling in Blender and exports public/creatures/duck-duckling.glb.
#
# A round ball of fluff in the game's blocky style, made to follow its mother in a line across the
# water: a big head on a short neck, a stubby body, wing nubs, a little tail tuft, a dark bill and
# orange feet. Coloured like a real mallard duckling: dark brown cap, back and tail, a yellow face
# and belly, a dark stripe through the eye, and yellow patches on the back and wing nubs.
# Waterline at the model's origin, facing -Y (like the grown ducks, build_ducks.py).
# Animations: idle, swim, scoot (paddling flat out after mum), peep, flap, waddle.
#
#   blender --background --factory-startup --python art/ducks/build_duckling.py
import os
import sys
import math

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else r'C:\Users\barke_l6e0e8k\Documents\GitHub\echo-valley\art\ducks'
sys.path.insert(0, os.path.dirname(HERE))
import importlib
import blocky as B
importlib.reload(B)

REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(REPO, 'public', 'creatures')

B.reset()

# ---------------------------------------------------------------- colours: brown above, yellow below
S = dict(smooth=True)
brown, brown2 = (0.3, 0.22, 0.13), (0.4, 0.3, 0.18)
yellow = (1.0, 0.85, 0.3)
MATS = {
    'back': B.material('Down', B.feathers(64, brown, brown2, 31, cell=10, rim=0.12, jitter=0.05), **S),
    'belly': B.material('Belly', B.mottled(64, yellow, 32, 0.1), **S),
    'face': B.material('Face', B.mottled(64, (1.0, 0.87, 0.34), 33, 0.08), **S),
    'cap': B.material('Cap', B.mottled(64, brown, 34, 0.12), **S),
    'stripe': B.material('EyeStripe', colour=(0.24, 0.17, 0.1)),
    'spot': B.material('Spot', colour=(0.96, 0.82, 0.38)),
    'nub': B.material('WingNub', B.mottled(64, brown2, 35, 0.12), **S),
    'tuft': B.material('Tuft', colour=(0.26, 0.19, 0.11)),
    'bill': B.material('Bill', colour=(0.22, 0.2, 0.18), rough=0.5),
    'tip': B.material('BillTip', colour=(0.85, 0.6, 0.3), rough=0.5),
    'feet': B.material('Feet', colour=(0.95, 0.58, 0.22), rough=0.6),
    'eye': B.material('Eye', colour=(0.05, 0.04, 0.04), rough=0.2),
    'glint': B.material('Glint', colour=(0.95, 0.95, 0.92), rough=0.2),
}

# ---------------------------------------------------------------- skeleton (faces -Y; waterline at z = 0)
BONES = [
    ('root', (0, 0, 0), (0, 0, 0.06), None),
    ('body', (0, 0.05, 0.04), (0, -0.06, 0.04), 'root'),
    ('tail', (0, 0.09, 0.06), (0, 0.13, 0.08), 'body'),
    ('neck', (0, -0.05, 0.06), (0, -0.06, 0.11), 'body'),
    ('head', (0, -0.06, 0.12), (0, -0.13, 0.125), 'neck'),
    ('bill', (0, -0.13, 0.112), (0, -0.17, 0.11), 'head'),
]
for side, s in (('L', 1), ('R', -1)):
    BONES += [
        (f'wing.{side}', (0.055 * s, -0.01, 0.07), (0.055 * s, 0.06, 0.07), 'body'),
        (f'leg.{side}', (0.03 * s, 0.01, 0.0), (0.03 * s, 0.015, -0.05), 'body'),
        (f'foot.{side}', (0.03 * s, 0.015, -0.052), (0.03 * s, -0.03, -0.056), f'leg.{side}'),
    ]
rig = B.skeleton('Duckling', BONES)

# ---------------------------------------------------------------- the duckling: a fluffy ball with a big head
body = B.Body(rig, MATS, tile=0.12)
body.block((0, 0.015, 0.035), (0.14, 0.17, 0.095), 'body', 'back', bevel=0.032, taper=0.9)  # brown down over the back and sides
body.block((0, 0.0, -0.014), (0.125, 0.15, 0.045), 'body', 'belly', bevel=0.018)
body.block((0, -0.06, 0.022), (0.1, 0.045, 0.06), 'body', 'belly', bevel=0.02)  # the yellow breast
for s in (1, -1):
    body.block((0.035 * s, 0.05, 0.083), (0.03, 0.03, 0.006), 'body', 'spot', bevel=0.004)  # yellow back spots
body.block((0, 0.1, 0.06), (0.045, 0.035, 0.035), 'tail', 'tuft', bevel=0.012, taper=0.6, taper_y=1)
body.block((0, -0.06, 0.085), (0.07, 0.055, 0.05), 'neck', 'face', bevel=0.018)
body.block((0, -0.085, 0.14), (0.12, 0.11, 0.09), 'head', 'face', bevel=0.032)  # a big round head
body.block((0, -0.075, 0.183), (0.09, 0.09, 0.012), 'head', 'cap', bevel=0.006)  # dark cap
body.block((0, -0.035, 0.15), (0.09, 0.022, 0.06), 'head', 'cap', bevel=0.01)  # down the back of the head
for s in (1, -1):
    body.block((0.0595 * s, -0.08, 0.148), (0.003, 0.045, 0.008), 'head', 'stripe', bevel=0)  # behind the eye
    body.block((0.058 * s, -0.11, 0.152), (0.008, 0.02, 0.02), 'head', 'eye', bevel=0.004)
    body.block((0.0615 * s, -0.115, 0.157), (0.002, 0.006, 0.006), 'head', 'glint', bevel=0)
body.block((0, -0.152, 0.125), (0.045, 0.055, 0.016), 'head', 'bill', bevel=0.006, taper=0.85)
body.block((0, -0.178, 0.127), (0.024, 0.008, 0.011), 'head', 'tip', bevel=0.002)
body.block((0, -0.148, 0.113), (0.038, 0.045, 0.009), 'bill', 'bill', bevel=0.003)
for side, s in (('L', 1), ('R', -1)):
    body.block((0.074 * s, 0.025, 0.058), (0.03, 0.07, 0.035), f'wing.{side}', 'nub', bevel=0.012)
    body.block((0.09 * s, 0.03, 0.062), (0.004, 0.025, 0.016), f'wing.{side}', 'spot', bevel=0)
    body.block((0.03 * s, 0.013, -0.028), (0.014, 0.014, 0.05), f'leg.{side}', 'feet', bevel=0.003)
    body.block((0.03 * s, -0.005, -0.055), (0.045, 0.05, 0.008), f'foot.{side}', 'feet', bevel=0.002, taper=1.3, taper_y=1)
duckling = body.build('Duckling')

# ---------------------------------------------------------------- animations
A = B.Animator(rig)
REST = {'leg.L': (-40, 0), 'leg.R': (-40, 0), 'foot.L': (20, 0), 'foot.R': (20, 0)}
A.animation('idle', [
    (1, {**REST, 'lift': 0.0, 'neck': (0, 0), 'head': (0, 0), 'tail': (0, 0)}),
    (10, {**REST, 'lift': 0.006, 'neck': (-6, 18), 'head': (6, 0, 8), 'tail': (6, 14)}),
    (20, {**REST, 'lift': 0.0, 'neck': (4, -16), 'head': (-4, 0, -6), 'tail': (0, -12)}),
    (30, {**REST, 'lift': 0.004, 'neck': (-4, 0), 'head': (10, 0), 'tail': (4, 0)}),
])
kick = {'leg.L': (-10, 0), 'foot.L': (0, 0), 'leg.R': (-60, 0), 'foot.R': (40, 0)}
A.animation('swim', [
    (1, {**kick, 'tail': (2, 16), 'neck': (6, 0), 'body': (0, 4), 'lift': 0.003}),
    (7, {**B.mirror(kick), 'tail': (2, -16), 'neck': (-4, 0), 'body': (0, -4), 'lift': 0.0}),
])
# flat out after mum: quick kicks, head forward, wing nubs going
dash = {'leg.L': (0, 0), 'foot.L': (-10, 0), 'leg.R': (-80, 0), 'foot.R': (50, 0), 'neck': (18, 0), 'head': (-12, 0), 'body': (-8, 6), 'wing.L': (0, 0, -30), 'wing.R': (0, 0, 10), 'lift': 0.012}
A.animation('scoot', [(1, dash), (4, {**B.mirror(dash), 'wing.L': (0, 0, 10), 'wing.R': (0, 0, -30)})])
A.animation('peep', [
    (1, {**REST}), (3, {**REST, 'neck': (-14, 0), 'head': (16, 0), 'bill': (-30, 0)}), (6, {**REST, 'neck': (-4, 0), 'bill': (0, 0)}),
    (8, {**REST, 'neck': (-14, 0), 'head': (18, 0), 'bill': (-32, 0)}), (12, {**REST}),
], loop=False)
stretch = {**REST, 'neck': (-20, 0), 'head': (16, 0), 'body': (-10, 0), 'lift': 0.03}
A.animation('flap', [
    (1, {**REST}), (4, {**stretch, 'wing.L': (0, 0, -55), 'wing.R': (0, 0, 55)}), (7, {**stretch, 'wing.L': (0, 0, 10), 'wing.R': (0, 0, -10)}),
    (10, {**stretch, 'wing.L': (0, 0, -55), 'wing.R': (0, 0, 55)}), (13, {**stretch, 'wing.L': (0, 0, 10), 'wing.R': (0, 0, -10)}), (18, {**REST}),
], loop=False)
step = {'leg.L': (30, 0), 'leg.R': (-30, 0), 'foot.L': (-10, 0), 'foot.R': (15, 0), 'body': (0, 10), 'neck': (8, 0), 'tail': (0, 14), 'lift': 0.05}
A.animation('waddle', [(1, step), (5, {**B.mirror(step), 'lift': 0.05})])
A.finish()

# ---------------------------------------------------------------- previews, export
previews = os.environ.get('PREVIEWS', '1') == '1'
eye, target = (0.36, -0.6, 0.3), (0, 0, 0.07)
if previews:
    paths = []
    for name, action, frame in [('rest', None, 1), ('back', None, 1), ('scoot', 'scoot', 1), ('peep', 'peep', 3), ('flap', 'flap', 4), ('waddle', 'waddle', 1)]:
        p = os.path.join(HERE, f'preview-duckling-{name}.png')
        B.preview(rig, p, action, frame, (0.34, 0.56, 0.27) if name == 'back' else eye, target, 300, 50)
        paths.append(p)
    B.sheet(paths, os.path.join(HERE, 'preview-duckling-sheet.png'), columns=3)
    for p in paths:
        os.remove(p)
size = B.export(os.path.join(OUT, 'duck-duckling.glb'))

import bpy
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'duckling.blend'))
print('DUCKLING', {'size': size, 'triangles': sum(len(p.vertices) - 2 for p in duckling.data.polygons), 'actions': [a.name for a in A.actions]})
