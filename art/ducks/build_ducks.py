# Builds Echo Valley's ducks in Blender and exports public/creatures/duck-drake.glb and duck-hen.glb.
#
# A chunky little duck in the game's style: a plump body that floats with its waterline at the
# model's origin, a tail that wags, a neck and head that turn, a bill that opens, wings that flap,
# and short legs with webbed feet. Two coats from the one model: the drake (glossy green head,
# white collar, chestnut chest, fine grey wavy flanks, blue wing patch) and the hen (speckled brown).
# Animations: idle, swim, dabble, fly, quack, preen, flap, waddle.
#
#   blender --background --factory-startup --python art/ducks/build_ducks.py
import os
import sys
import math

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else r'C:\Users\barke_l6e0e8k\Documents\GitHub\echo-valley\art\ducks'
sys.path.insert(0, os.path.dirname(HERE))
import importlib
import blocky as B
importlib.reload(B)
from mathutils import Matrix

REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(REPO, 'public', 'creatures')
rx = lambda deg: Matrix.Rotation(math.radians(deg), 3, 'X')

B.reset()

# ---------------------------------------------------------------- the drake's colours (the hen's come later)
S = dict(smooth=True)  # soft feathers, not crisp pixels
MATS = {
    'body': B.material('Flanks', B.wavy(120, (0.8, 0.79, 0.76), (0.66, 0.65, 0.62), 11, gap=2), **S),
    'belly': B.material('Belly', B.mottled(64, (0.86, 0.85, 0.8), 12, 0.08), **S),
    'chest': B.material('Chest', B.feathers(120, (0.44, 0.22, 0.13), (0.56, 0.31, 0.19), 13, rim=0.15, jitter=0.03), **S),
    'head': B.material('Head', B.sheen(64, (0.1, 0.36, 0.2), (0.16, 0.5, 0.36), 14), **S),
    'crown': B.material('Crown', colour=(0.1, 0.36, 0.22)),
    'stripe': B.material('EyeStripe', colour=(0.12, 0.42, 0.26)),
    'collar': B.material('Collar', colour=(0.95, 0.94, 0.9)),
    'wing': B.material('Wing', B.feathers(120, (0.5, 0.47, 0.43), (0.64, 0.61, 0.56), 15, rim=0.18, jitter=0.04), **S),
    'wingtip': B.material('WingTip', colour=(0.32, 0.3, 0.28)),
    'speculum': B.material('Speculum', colour=(0.2, 0.32, 0.75), rough=0.4),
    'bar': B.material('WingBar', colour=(0.95, 0.95, 0.92)),
    'tail': B.material('Tail', colour=(0.1, 0.1, 0.11)),
    'rump': B.material('Rump', B.mottled(64, (0.12, 0.12, 0.13), 17, 0.1), **S),
    'curl': B.material('Curl', colour=(0.08, 0.08, 0.09)),
    'tailfan': B.material('TailFan', B.feathers(60, (0.84, 0.84, 0.8), (0.94, 0.94, 0.9), 18, cell=15, rim=0.2, jitter=0.02), **S),
    'bill': B.material('Bill', colour=(0.9, 0.75, 0.24), rough=0.5),
    'billmark': B.material('BillMark', colour=(0.9, 0.75, 0.24), rough=0.5),
    'feet': B.material('Feet', colour=(0.96, 0.55, 0.18), rough=0.6),
    'eye': B.material('Eye', colour=(0.05, 0.04, 0.04), rough=0.2),
    'glint': B.material('Glint', colour=(0.95, 0.95, 0.92), rough=0.2),
}

# ---------------------------------------------------------------- skeleton (faces -Y; waterline at z = 0)
BONES = [
    ('root', (0, 0, 0), (0, 0, 0.1), None),
    ('body', (0, 0.1, 0.06), (0, -0.12, 0.06), 'root'),
    ('tail', (0, 0.2, 0.1), (0, 0.32, 0.16), 'body'),
    ('neck', (0, -0.15, 0.12), (0, -0.18, 0.27), 'body'),
    ('head', (0, -0.18, 0.28), (0, -0.3, 0.29), 'neck'),
    ('bill', (0, -0.27, 0.262), (0, -0.37, 0.252), 'head'),
]
for side, s in (('L', 1), ('R', -1)):
    BONES += [
        (f'wing.{side}', (0.1 * s, -0.08, 0.125), (0.1 * s, 0.18, 0.125), 'body'),  # the hinge, just inside the top of the flank
        (f'leg.{side}', (0.06 * s, 0.03, 0.0), (0.06 * s, 0.04, -0.1), 'body'),
        (f'foot.{side}', (0.06 * s, 0.04, -0.105), (0.06 * s, -0.05, -0.115), f'leg.{side}'),
    ]
rig = B.skeleton('Duck', BONES)

# ---------------------------------------------------------------- the duck
body = B.Body(rig, MATS, tile=0.25)
body.block((0, 0.04, 0.05), (0.26, 0.42, 0.17), 'body', 'body', bevel=0.03, taper=0.9)
body.block((0, 0.03, -0.035), (0.22, 0.34, 0.07), 'body', 'belly', bevel=0.02)
body.block((0, -0.14, 0.065), (0.235, 0.13, 0.16), 'body', 'chest', bevel=0.03)
body.block((0, 0.22, 0.09), (0.18, 0.14, 0.12), 'body', 'rump', bevel=0.025)  # rump
# the tail: a short fan narrowing to a point, tipped up and back out of the rump
body.block((0, 0.345, 0.145), (0.15, 0.025, 0.13), 'tail', 'tailfan', bevel=0.006, taper=0.22, taper_y=1, rotate=rx(-70))
# the drake's little curl of black feathers on the rump (taken off for the hen)
body.cone((0, 0.255, 0.155), (0, -0.25, 1), 0.035, 0.012, 'tail', 'curl', sides=4, tip=0.004)
body.cone((0, 0.246, 0.188), (0, -1, -0.3), 0.025, 0.009, 'tail', 'curl', sides=4, tip=0.003)
body.block((0, -0.17, 0.2), (0.1, 0.09, 0.16), 'neck', 'head', bevel=0.02)
body.block((0, -0.165, 0.15), (0.12, 0.105, 0.03), 'neck', 'collar', bevel=0.005)
body.block((0, -0.22, 0.31), (0.13, 0.15, 0.12), 'head', 'head', bevel=0.025)
body.block((0, -0.215, 0.368), (0.084, 0.112, 0.01), 'head', 'crown', bevel=0.003)  # the hen's dark cap
body.block((0, -0.33, 0.301), (0.04, 0.07, 0.004), 'head', 'billmark', bevel=0)  # the hen's dark saddle
for s in (1, -1):
    body.block((0.0655 * s, -0.228, 0.326), (0.004, 0.1, 0.016), 'head', 'stripe', bevel=0)  # through the eye
    body.block((0.066 * s, -0.255, 0.325), (0.012, 0.028, 0.028), 'head', 'eye', bevel=0.004)
    body.block((0.072 * s, -0.262, 0.333), (0.004, 0.008, 0.008), 'head', 'glint', bevel=0)
body.block((0, -0.33, 0.285), (0.08, 0.12, 0.03), 'head', 'bill', bevel=0.01, taper=0.85)
body.block((0, -0.315, 0.262), (0.068, 0.1, 0.018), 'bill', 'bill', bevel=0.006)
for side, s in (('L', 1), ('R', -1)):
    # modelled spread flat, hinged along the whole top edge of the flank, so it meets the body however it
    # moves; folded, it hangs down over the flank (its upper face, with the blue patch, then faces out)
    body.block((0.1725 * s, 0.05, 0.125), (0.155, 0.26, 0.022), f'wing.{side}', 'wing', bevel=0.007)  # its root just meets the body
    body.block((0.185 * s, 0.1, 0.1365), (0.07, 0.07, 0.004), f'wing.{side}', 'speculum', bevel=0)
    for y in (0.06, 0.14):  # white bars either side of the blue patch
        body.block((0.185 * s, y, 0.1365), (0.07, 0.01, 0.004), f'wing.{side}', 'bar', bevel=0)
    body.block((0.19 * s, 0.19, 0.125), (0.08, 0.08, 0.016), f'wing.{side}', 'wingtip', bevel=0.005)
    body.block((0.06 * s, 0.035, -0.055), (0.024, 0.024, 0.1), f'leg.{side}', 'feet', bevel=0.004)
    body.block((0.06 * s, -0.005, -0.112), (0.075, 0.09, 0.012), f'foot.{side}', 'feet', bevel=0.003, taper=1.3, taper_y=1)
duck = body.build('Duck')

# ---------------------------------------------------------------- animations
A = B.Animator(rig)
# the wings turn about their hinge (a twist of the wing bone): `up` is degrees above level, -72 folded
wings = lambda up, right=None: {'wing.L': (0, 0, -up), 'wing.R': (0, 0, up if right is None else right)}
FOLDED = wings(-72)
_set = A.set
A.set = lambda spec: _set({**FOLDED, **spec})  # folded unless a pose says otherwise
REST = {'leg.L': (-40, 0), 'leg.R': (-40, 0), 'foot.L': (20, 0), 'foot.R': (20, 0)}  # legs tucked back while afloat

A.animation('idle', [
    (1, {**REST, 'lift': 0.0, 'body': (1, 0), 'neck': (0, 0), 'tail': (0, 0)}),
    (14, {**REST, 'lift': 0.012, 'body': (-1, 0), 'neck': (-4, 12), 'head': (0, 0, 0), 'tail': (4, 8)}),
    (28, {**REST, 'lift': 0.0, 'body': (1, 0), 'neck': (2, -14), 'tail': (0, -6)}),
    (42, {**REST, 'lift': 0.01, 'body': (0, 0), 'neck': (-2, 0), 'head': (8, 0), 'tail': (3, 0)}),
])
kick = {'leg.L': (-10, 0), 'foot.L': (0, 0), 'leg.R': (-60, 0), 'foot.R': (40, 0)}
A.animation('swim', [
    (1, {**kick, 'tail': (2, 12), 'neck': (6, 0), 'body': (0, 3), 'lift': 0.004}),
    (9, {**B.mirror(kick), 'tail': (2, -12), 'neck': (-4, 0), 'body': (0, -3), 'lift': 0.0}),
])
down = {'body': (85, 0), 'tail': (30, 0), 'neck': (10, 0), 'head': (-10, 0), 'lift': 0.1, 'leg.L': (-90, 0), 'leg.R': (-60, 0), 'foot.L': (40, 0), 'foot.R': (10, 0)}
A.animation('dabble', [
    (1, {**REST}), (8, down), (14, {**down, 'leg.L': (-60, 0), 'leg.R': (-90, 0), 'tail': (36, 8)}), (20, down),
    (26, {**down, 'leg.L': (-60, 0), 'leg.R': (-90, 0), 'tail': (36, -8)}), (32, down), (40, {**REST}),
], loop=False)
glide = {'leg.L': (-80, 0), 'leg.R': (-80, 0), 'foot.L': (60, 0), 'foot.R': (60, 0), 'neck': (25, 0), 'head': (-15, 0), 'body': (-6, 0), 'tail': (-6, 0)}
A.animation('fly', [
    (1, {**glide, **wings(55), 'lift': 0.0}),
    (4, {**glide, **wings(-35), 'lift': 0.02}),
])
A.animation('quack', [
    (1, {**REST}), (4, {**REST, 'neck': (-10, 0), 'head': (10, 0), 'bill': (-28, 0)}), (7, {**REST, 'neck': (6, 0), 'bill': (0, 0)}),
    (10, {**REST, 'neck': (-10, 0), 'head': (12, 0), 'bill': (-30, 0)}), (14, {**REST}),
], loop=False)
tuck = {**REST, 'neck': (30, 70), 'head': (-35, 0, 30), **wings(-56, -72)}
A.animation('preen', [
    (1, {**REST}), (10, tuck), (14, {**tuck, 'head': (-25, 10, 40)}), (18, tuck), (22, {**tuck, 'head': (-25, 10, 40)}), (30, tuck), (40, {**REST}),
], loop=False)
stretch = {**REST, 'neck': (-25, 0), 'head': (20, 0), 'body': (-14, 0), 'lift': 0.06}
A.animation('flap', [
    (1, {**REST}), (6, {**stretch, **wings(60)}), (9, {**stretch, **wings(-20)}),
    (12, {**stretch, **wings(60)}), (15, {**stretch, **wings(-20)}),
    (18, {**stretch, **wings(45)}), (24, {**REST}),
], loop=False)
step = {'leg.L': (25, 0), 'leg.R': (-25, 0), 'foot.L': (-10, 0), 'foot.R': (15, 0), 'body': (0, 8), 'neck': (8, 0), 'tail': (0, 10), 'lift': 0.1}
A.animation('waddle', [(1, step), (7, {**B.mirror(step), 'lift': 0.1})])
A.finish()

# ---------------------------------------------------------------- previews, export (drake, then hen)
previews = os.environ.get('PREVIEWS', '1') == '1'
eye, target = (0.75, -1.25, 0.6), (0, 0, 0.12)
shots = [('rest', None, 1), ('back', None, 1), ('dabble', 'dabble', 14), ('fly', 'fly', 1), ('flap', 'flap', 6), ('quack', 'quack', 4), ('preen', 'preen', 12)]
paths = []
if previews:
    for name, action, frame in shots:
        p = os.path.join(HERE, f'preview-drake-{name}.png')
        B.preview(rig, p, action, frame, (0.7, 1.15, 0.55) if name == 'back' else eye, target, 300, 50)
        paths.append(p)
size_drake = B.export(os.path.join(OUT, 'duck-drake.glb'))

# the hen: the same duck in speckled brown
dark, buff = (0.36, 0.24, 0.14), (0.74, 0.59, 0.41)
B.repaint(MATS['body'], B.feathers(120, dark, buff, 21))
B.repaint(MATS['chest'], B.feathers(120, dark, buff, 23))
B.repaint(MATS['belly'], B.feathers(120, (0.55, 0.42, 0.29), (0.76, 0.64, 0.48), 22, rim=0.2))
B.repaint(MATS['head'], B.mottled(64, (0.74, 0.62, 0.46), 24, 0.1))
B.repaint(MATS['crown'], colour=(0.3, 0.2, 0.12))
B.repaint(MATS['stripe'], colour=(0.25, 0.17, 0.1))
B.repaint(MATS['collar'], colour=(0.66, 0.52, 0.36))
B.repaint(MATS['wing'], B.feathers(120, (0.38, 0.27, 0.17), (0.62, 0.48, 0.33), 25))
B.repaint(MATS['wingtip'], colour=(0.3, 0.22, 0.15))
B.repaint(MATS['tail'], colour=(0.45, 0.33, 0.22))
B.repaint(MATS['rump'], B.feathers(120, dark, buff, 26))
# hens have no curl
import bmesh
_bm = bmesh.new()
_bm.from_mesh(duck.data)
_curl = list(MATS).index('curl')
bmesh.ops.delete(_bm, geom=[f for f in _bm.faces if f.material_index == _curl], context='FACES')
_bm.to_mesh(duck.data)
_bm.free()
B.repaint(MATS['tailfan'], B.feathers(60, (0.4, 0.28, 0.17), (0.72, 0.58, 0.41), 27, cell=15))
B.repaint(MATS['bill'], colour=(0.86, 0.55, 0.25))
B.repaint(MATS['billmark'], colour=(0.3, 0.2, 0.12))
if previews:
    for name, action, frame in (shots[0], shots[1], shots[3]):
        p = os.path.join(HERE, f'preview-hen-{name}.png')
        B.preview(rig, p, action, frame, (0.7, 1.15, 0.55) if name == 'back' else eye, target, 300, 50)
        paths.append(p)
    B.sheet(paths, os.path.join(HERE, 'preview-sheet.png'), columns=4)
size_hen = B.export(os.path.join(OUT, 'duck-hen.glb'))

import bpy
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'ducks.blend'))
print('DUCKS', {'drake': size_drake, 'hen': size_hen, 'triangles': sum(len(p.vertices) - 2 for p in duck.data.polygons), 'actions': [a.name for a in A.actions]})
