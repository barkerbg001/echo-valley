# Builds Echo Valley's Bigfoot in Blender and exports public/creatures/bigfoot.glb.
#
# A chunky, low-poly, shaggy giant (about 2.6 m) in the game's blocky style: bevelled blocks for
# the body, fur tufts at the shoulders, elbows, calves and crown, a leathery face, chest, hands and
# big feet with toes, and a jaw that opens. Textures (fur, darker fur, skin, sole) are painted here
# with numpy and packed into the file. A skeleton drives it, with these animations:
#   idle, walk, run, notice, wave, scratch, sniff, yawn, chest_beat, peek, sit
#
# Run it in Blender (3.1 or later), from the Blender MCP or the command line:
#   blender --background --factory-startup --python art/bigfoot/build_bigfoot.py
# It also saves art/bigfoot/bigfoot.blend and a few preview renders next to this script.

import bpy
import bmesh
import math
import os
import random
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else r'C:\Users\barke_l6e0e8k\Documents\GitHub\echo-valley\art\bigfoot'
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
GLB = os.path.join(REPO, 'public', 'creatures', 'bigfoot.glb')
FPS = 24
random.seed(7)

# ---------------------------------------------------------------- a clean scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS


# ---------------------------------------------------------------- textures (numpy)
def tileable_noise(size, scale, seed):
    """Smooth noise that wraps at the edges: sum of a few random cosine waves."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size] / size
    out = np.zeros((size, size))
    for octave in range(4):
        for _ in range(6):
            fx, fy = rng.integers(1, 3 + octave * 3, size=2) * rng.choice([-1, 1], size=2)
            phase = rng.random() * math.tau
            out += np.cos(math.tau * (fx * x + fy * y) * scale + phase) / (1 + octave)
    out -= out.min()
    return out / out.max()


def fur_texture(size, base, seed, strands=2600):
    """Shaggy fur: a mottled base with thousands of short darker and lighter strands, mostly hanging down."""
    rng = np.random.default_rng(seed)
    img = np.ones((size, size, 3)) * np.array(base)
    mottle = tileable_noise(size, 1, seed)[..., None]
    img *= 0.82 + 0.3 * mottle
    for _ in range(strands):
        x, y = rng.random() * size, rng.random() * size
        length = 6 + rng.random() * 14
        angle = math.pi / 2 + (rng.random() - 0.5) * 0.7  # hanging down, a little this way and that
        shade = 0.62 + rng.random() * 0.7
        for t in np.linspace(0, length, int(length * 1.5)):
            px = int(x + math.cos(angle) * t) % size
            py = int(y + math.sin(angle) * t) % size
            img[py, px] = img[py, px] * 0.35 + np.array(base) * shade * 0.65
    return np.clip(img, 0, 1)


def skin_texture(size, base, seed):
    """Leathery skin: a soft mottle and fine creases."""
    noise = tileable_noise(size, 2, seed)[..., None]
    img = np.ones((size, size, 3)) * np.array(base) * (0.88 + 0.22 * noise)
    rng = np.random.default_rng(seed + 1)
    for _ in range(140):
        x, y = rng.random() * size, rng.random() * size
        length = 4 + rng.random() * 8
        for t in np.linspace(0, length, int(length * 2)):
            px = int(x + t) % size
            py = int(y + math.sin(t * 0.8) * 1.2) % size
            img[py, px] *= 0.9
    return np.clip(img, 0, 1)


def make_image(name, pixels):
    size = pixels.shape[0]
    image = bpy.data.images.new(name, size, size, alpha=False)
    rgba = np.ones((size, size, 4))
    rgba[..., :3] = pixels  # painted, and stored, as sRGB colour
    image.pixels.foreach_set(rgba[::-1].reshape(-1).astype(np.float32))
    image.pack()
    return image


def material(name, image=None, colour=(0.5, 0.5, 0.5), rough=0.9):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Specular'].default_value = 0.2
    if image:
        tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = image
        tex.interpolation = 'Closest'  # crisp, chunky texels, in keeping with the blocky look
        mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    else:
        bsdf.inputs['Base Color'].default_value = (*[c ** 2.2 for c in colour], 1)
        mat.diffuse_color = (*[c ** 2.2 for c in colour], 1)
    return mat


FUR_BROWN = (0.43, 0.29, 0.19)  # tuned to sit with the game's palette (it shows textures as painted)
MATS = {
    'fur': material('Fur', make_image('fur', fur_texture(128, FUR_BROWN, 1))),
    'dark': material('FurDark', make_image('fur_dark', fur_texture(128, (0.3, 0.2, 0.13), 2))),
    'skin': material('Skin', make_image('skin', skin_texture(64, (0.66, 0.49, 0.36), 3))),
    'sole': material('Sole', make_image('sole', skin_texture(64, (0.38, 0.27, 0.2), 4))),
    'eye': material('Eye', colour=(0.06, 0.04, 0.03), rough=0.25),
    'glint': material('Glint', colour=(0.95, 0.95, 0.9), rough=0.3),
    'mouth': material('Mouth', colour=(0.3, 0.12, 0.1)),
    'teeth': material('Teeth', colour=(0.93, 0.89, 0.8), rough=0.5),
    'nose': material('Nose', colour=(0.24, 0.16, 0.12), rough=0.5),
}
MAT_INDEX = {key: i for i, key in enumerate(MATS)}


# ---------------------------------------------------------------- the skeleton
# Blender: Z up, the character faces -Y (it comes out as +Z, facing the camera, in three.js),
# so his left side is +X.
BONES = [
    # name, head, tail, parent
    ('root', (0, 0, 0), (0, 0, 0.3), None),
    ('hips', (0, 0.02, 0.95), (0, 0.02, 1.22), 'root'),
    ('spine', (0, 0.03, 1.22), (0, 0.04, 1.6), 'hips'),
    ('chest', (0, 0.04, 1.6), (0, 0.02, 1.97), 'spine'),
    ('neck', (0, -0.02, 1.97), (0, -0.07, 2.12), 'chest'),
    ('head', (0, -0.07, 2.12), (0, -0.07, 2.62), 'neck'),
    ('jaw', (0, -0.14, 2.24), (0, -0.44, 2.17), 'head'),
]
for side, s in (('L', 1), ('R', -1)):
    BONES += [
        (f'upper_arm.{side}', (0.66 * s, 0.02, 1.9), (0.78 * s, 0.02, 1.38), 'chest'),
        (f'forearm.{side}', (0.78 * s, 0.02, 1.38), (0.82 * s, -0.04, 0.86), f'upper_arm.{side}'),
        (f'hand.{side}', (0.82 * s, -0.04, 0.86), (0.83 * s, -0.07, 0.6), f'forearm.{side}'),
        (f'thigh.{side}', (0.28 * s, 0.02, 0.95), (0.29 * s, 0.02, 0.52), 'hips'),
        (f'shin.{side}', (0.29 * s, 0.02, 0.52), (0.29 * s, 0.05, 0.13), f'thigh.{side}'),
        (f'foot.{side}', (0.29 * s, 0.05, 0.13), (0.29 * s, -0.42, 0.07), f'shin.{side}'),
    ]

arm_data = bpy.data.armatures.new('BigfootRig')
rig = bpy.data.objects.new('Bigfoot', arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
for name, head, tail, parent in BONES:
    bone = arm_data.edit_bones.new(name)
    bone.head = head
    bone.tail = tail
    bone.roll = 0
    if parent:
        bone.parent = arm_data.edit_bones[parent]
        bone.use_connect = False
bpy.ops.object.mode_set(mode='OBJECT')


# ---------------------------------------------------------------- the mesh: chunky parts, one per bone
bm = bmesh.new()
uv_layer = bm.loops.layers.uv.new('UVMap')
deform = bm.verts.layers.deform.new()
group_index = {name: i for i, (name, *_rest) in enumerate(BONES)}
TILE = 0.55  # metres of mesh per repeat of a texture


def finish(geom_verts, bone, mat):
    """Give new geometry its bone, its material and box-projected UVs."""
    verts = [v for v in geom_verts if isinstance(v, bmesh.types.BMVert) and v.is_valid]
    for v in verts:
        v[deform][group_index[bone]] = 1.0
    faces = {f for v in verts for f in v.link_faces}
    for f in faces:
        f.material_index = MAT_INDEX[mat]
        n = f.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        a, b = [(1, 2), (0, 2), (0, 1)][axis]
        for loop in f.loops:
            co = loop.vert.co
            loop[uv_layer].uv = (co[a] / TILE, co[b] / TILE)


def block(centre, size, bone, mat='fur', bevel=0.04, taper=1.0, rotate=None):
    """A bevelled block: `size` (x, y, z); `taper` narrows its top in x and y."""
    result = bmesh.ops.create_cube(bm, size=1)
    verts = result['verts']
    for v in verts:
        top = v.co.z > 0
        k = taper if top else 1
        v.co = Vector((v.co.x * size[0] * k, v.co.y * size[1] * k, v.co.z * size[2]))
        if rotate:
            v.co = rotate @ v.co
        v.co += Vector(centre)
    if bevel:
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=1, profile=0.5, affect='EDGES')
    bm.normal_update()
    # bevelling replaces the corners; everything not yet given a bone is this block
    finish([v for v in bm.verts if not v[deform]], bone, mat)


def tuft(base, direction, length, radius, bone, mat='fur', sides=5):
    """A tuft of fur: a little pointed cone sticking out."""
    d = Vector(direction).normalized()
    result = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=sides, radius1=radius, radius2=0.0, depth=length)
    rot = Vector((0, 0, 1)).rotation_difference(d).to_matrix()
    for v in result['verts']:
        v.co = rot @ v.co + Vector(base) + d * (length / 2)
    bm.normal_update()
    finish(result['verts'], bone, mat)


rx = lambda deg: Matrix.Rotation(math.radians(deg), 3, 'X')

# hips and belly, chest and a hunched back
block((0, 0.02, 1.08), (0.98, 0.74, 0.36), 'hips')
block((0, 0.04, 1.42), (1.08, 0.8, 0.44), 'spine')
block((0, 0.02, 1.78), (1.26, 0.84, 0.42), 'chest', taper=0.95)
block((0, 0.1, 1.98), (1.32, 0.66, 0.2), 'chest', 'dark')  # shoulders, hunched
block((0, -0.4, 1.66), (0.64, 0.08, 0.46), 'chest', 'skin', bevel=0.03)  # bare chest
block((0, -0.36, 1.28), (0.5, 0.06, 0.26), 'spine', 'skin', bevel=0.02)  # belly
for x in (-0.5, -0.17, 0.17, 0.5):
    tuft((x, 0.46, 1.6 + random.random() * 0.15), (x * 0.4, 1, -0.3), 0.26, 0.1, 'chest', 'dark')  # back
for s in (1, -1):
    tuft((0.62 * s, 0.05, 2.02), (s, 0.2, 0.6), 0.3, 0.13, 'chest', 'dark')  # shoulders

# the head: big, square, with a leathery face, heavy brow, eyes, a broad nose and an opening jaw
block((0, -0.06, 2.4), (0.66, 0.64, 0.56), 'head')
block((0, -0.38, 2.39), (0.48, 0.06, 0.3), 'head', 'skin', bevel=0.025)  # face
block((0, -0.41, 2.56), (0.56, 0.12, 0.09), 'head', 'dark', bevel=0.03)  # brow
for s in (1, -1):
    block((0.12 * s, -0.43, 2.45), (0.08, 0.03, 0.08), 'head', 'eye', bevel=0.01)
    block((0.14 * s, -0.447, 2.47), (0.018, 0.01, 0.018), 'head', 'glint', bevel=0)
    tuft((0.33 * s, -0.25, 2.32), (s, -0.3, -0.2), 0.18, 0.08, 'head', 'dark')  # cheeks
block((0, -0.46, 2.36), (0.17, 0.08, 0.12), 'head', 'nose', bevel=0.02)
block((0, -0.43, 2.27), (0.3, 0.04, 0.05), 'head', 'mouth', bevel=0)  # mouth, seen when the jaw drops
block((0, -0.38, 2.17), (0.42, 0.22, 0.12), 'jaw', 'skin', bevel=0.03)  # lower jaw
block((0, -0.47, 2.225), (0.26, 0.04, 0.03), 'jaw', 'teeth', bevel=0)
tuft((0, -0.06, 2.68), (0, 0.15, 1), 0.22, 0.14, 'head', 'dark')  # crown
tuft((0.12, 0.08, 2.65), (0.4, 0.4, 1), 0.18, 0.1, 'head', 'dark')
tuft((-0.12, 0.08, 2.65), (-0.4, 0.4, 1), 0.18, 0.1, 'head', 'dark')

# arms: long and heavy, with shaggy elbows and big hands
for side, s in (('L', 1), ('R', -1)):
    block((0.74 * s, 0.02, 1.64), (0.36, 0.38, 0.56), f'upper_arm.{side}')
    block((0.8 * s, -0.01, 1.12), (0.4, 0.42, 0.56), f'forearm.{side}', taper=0.9)
    tuft((0.84 * s, 0.18, 1.34), (s * 0.4, 1, -0.3), 0.24, 0.1, f'forearm.{side}', 'dark')  # elbow
    tuft((1.0 * s, 0.0, 1.16), (s, 0.1, -0.4), 0.2, 0.08, f'forearm.{side}', 'dark')
    block((0.83 * s, -0.06, 0.74), (0.3, 0.32, 0.26), f'hand.{side}', 'skin', bevel=0.04)
    for i, x in enumerate((-0.08, 0.0, 0.08)):
        block(((0.83 + x) * s if s > 0 else (-0.83 - x), -0.17, 0.58), (0.075, 0.09, 0.14), f'hand.{side}', 'skin', bevel=0.015)
    block((0.95 * s if s > 0 else -0.95, -0.1, 0.72), (0.07, 0.08, 0.13), f'hand.{side}', 'skin', bevel=0.015)  # thumb

# legs: short and stout, with shaggy calves and the famous big feet
for side, s in (('L', 1), ('R', -1)):
    block((0.28 * s, 0.02, 0.74), (0.44, 0.46, 0.48), f'thigh.{side}')
    block((0.29 * s, 0.03, 0.33), (0.4, 0.42, 0.42), f'shin.{side}', taper=0.92)
    tuft((0.29 * s, 0.25, 0.4), (s * 0.2, 1, -0.4), 0.2, 0.09, f'shin.{side}', 'dark')
    tuft((0.5 * s, 0.03, 0.34), (s, 0, -0.3), 0.16, 0.08, f'shin.{side}', 'dark')
    block((0.29 * s, -0.12, 0.07), (0.48, 0.86, 0.14), f'foot.{side}', 'sole', bevel=0.04)
    for i, x in enumerate((-0.16, -0.08, 0.0, 0.08, 0.16)):
        block(((0.29 + x) * s, -0.58, 0.06), (0.07, 0.09, 0.08 - abs(i - 2) * 0.008), f'foot.{side}', 'sole', bevel=0.012)

mesh = bpy.data.meshes.new('BigfootMesh')
bm.to_mesh(mesh)
bm.free()
for mat in MATS.values():
    mesh.materials.append(mat)
body = bpy.data.objects.new('BigfootBody', mesh)
scene.collection.objects.link(body)
for name, *_rest in BONES:
    body.vertex_groups.new(name=name)
body.parent = rig
modifier = body.modifiers.new('Armature', 'ARMATURE')
modifier.object = rig
for poly in mesh.polygons:
    poly.use_smooth = False  # flat shaded, like the rest of the game


# ---------------------------------------------------------------- animation helpers
pose = rig.pose.bones
for pb in pose:
    pb.rotation_mode = 'XYZ'


def axes(name):
    """For a bone: which local axis (and sign) swings it forward, and which swings it out to the side,
    found by nudging the bone and seeing which way its tip actually moves."""
    pb = pose[name]
    bone = arm_data.bones[name]
    rest = bone.tail_local.copy()
    moved = {}
    for label, e in (('x', (0.3, 0, 0)), ('z', (0, 0, 0.3))):
        for other in pose:
            other.rotation_euler = (0, 0, 0)
        pb.rotation_euler = e
        bpy.context.view_layer.update()
        moved[label] = pb.tail - rest  # armature space
    pb.rotation_euler = (0, 0, 0)
    bpy.context.view_layer.update()
    side = 1 if bone.head_local.x > 0.05 else -1 if bone.head_local.x < -0.05 else 1
    if name.startswith('foot'):
        forward = max((('x', moved['x'].z), ('z', moved['z'].z)), key=lambda a: abs(a[1]))  # toes lift
        forward = (forward[0], 1 if forward[1] > 0 else -1)
    elif name == 'jaw':
        forward = max((('x', moved['x'].z), ('z', moved['z'].z)), key=lambda a: abs(a[1]))  # opens downward
        forward = (forward[0], 1 if forward[1] < 0 else -1)
    else:
        f_axis = 'x' if abs(moved['x'].y) >= abs(moved['z'].y) else 'z'
        forward = (f_axis, 1 if moved[f_axis].y < 0 else -1)  # the tip goes towards -Y, his front
    o_axis = 'z' if forward[0] == 'x' else 'x'
    outward = (o_axis, 1 if moved[o_axis].x * side > 0 else -1)
    return forward, outward


AXES = {pb.name: axes(pb.name) for pb in pose}


def set_pose(spec):
    """spec: { bone: (forward°, outward°, twist°) }, plus 'lift': metres to raise the whole body."""
    for pb in pose:
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)
    for name, value in spec.items():
        if name == 'lift':
            pose['root'].location = (0, value, 0)  # the root points up: its Y is up
            continue
        f, o, *rest = value + (0,) * (3 - len(value)) if isinstance(value, tuple) else (value, 0, 0)
        twist = rest[0] if rest else 0
        (fa, fs), (oa, os_) = AXES[name]
        e = [0.0, math.radians(twist), 0.0]
        e[0 if fa == 'x' else 2] += math.radians(f) * fs
        e[0 if oa == 'x' else 2] += math.radians(o) * os_
        pose[name].rotation_euler = e


def key(frame):
    for pb in pose:
        pb.keyframe_insert('rotation_euler', frame=frame)
        pb.keyframe_insert('location', frame=frame)


ACTIONS = []


def animation(name, frames, loop=True):
    """frames: [(frame, spec)]; a looping one gets its first pose again at the end."""
    action = bpy.data.actions.new(name)
    rig.animation_data_create()
    rig.animation_data.action = action
    last = frames[-1][0]
    if loop and frames[0][0] != last:
        frames = frames + [(last + (frames[1][0] - frames[0][0]), frames[0][1])]
    for frame, spec in frames:
        set_pose(spec)
        key(frame)
    for fc in action.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = 'BEZIER'
            kp.easing = 'AUTO'
    ACTIONS.append(action)
    return action


def mirror(spec):
    """The same pose with left and right swapped (for the other foot of a walk)."""
    out = {}
    for name, value in spec.items():
        if name.endswith('.L'):
            out[name[:-2] + '.R'] = value
        elif name.endswith('.R'):
            out[name[:-2] + '.L'] = value
        elif isinstance(value, tuple) and len(value) > 1:
            out[name] = (value[0], -value[1]) + tuple(value[2:])
        else:
            out[name] = value
    return out


ARMS_DOWN = {'upper_arm.L': (0, 4), 'upper_arm.R': (0, 4), 'forearm.L': (12, 0), 'forearm.R': (12, 0)}

# idle: slow breathing, a look about, arms hanging heavy
animation('idle', [
    (1, {**ARMS_DOWN, 'chest': (2, 0), 'head': (0, 0, 0), 'lift': 0}),
    (24, {**ARMS_DOWN, 'chest': (-2, 0), 'spine': (-1, 0), 'head': (-3, 0, 14), 'upper_arm.L': (2, 6), 'upper_arm.R': (2, 6), 'lift': 0.02}),
    (48, {**ARMS_DOWN, 'chest': (2, 0), 'head': (2, 0, -12), 'lift': 0}),
    (72, {**ARMS_DOWN, 'chest': (-2, 0), 'spine': (-1, 0), 'head': (-2, 0, 0), 'lift': 0.02}),
])

# walk: a heavy, rolling stride, arms swinging, a sway from side to side
step = {'thigh.L': (28, 0), 'shin.L': (-8, 0), 'foot.L': (10, 0), 'thigh.R': (-22, 0), 'shin.R': (-30, 0), 'foot.R': (-10, 0),
        'upper_arm.L': (-24, 6), 'upper_arm.R': (24, 6), 'forearm.L': (8, 0), 'forearm.R': (30, 0),
        'hips': (0, 4, 5), 'spine': (6, -2), 'chest': (2, -2, -6), 'head': (-6, 0), 'lift': 0.0}
passing = {'thigh.L': (0, 0), 'shin.L': (-35, 0), 'thigh.R': (0, 0), 'shin.R': (-5, 0), 'upper_arm.L': (0, 6), 'upper_arm.R': (0, 6),
           'forearm.L': (15, 0), 'forearm.R': (15, 0), 'spine': (6, 0), 'head': (-6, 0), 'lift': 0.07}
animation('walk', [(1, step), (9, passing), (17, mirror(step)), (25, mirror(passing))])

# run: leaning in, big arm pumps, a lumbering bound
stride = {'thigh.L': (48, 0), 'shin.L': (-20, 0), 'foot.L': (15, 0), 'thigh.R': (-35, 0), 'shin.R': (-60, 0), 'foot.R': (-20, 0),
          'upper_arm.L': (-45, 10), 'upper_arm.R': (50, 10), 'forearm.L': (30, 0), 'forearm.R': (70, 0),
          'hips': (8, 5, 8), 'spine': (18, 0), 'chest': (10, 0, -10), 'head': (-22, 0), 'lift': 0.0}
bound = {'thigh.L': (10, 0), 'shin.L': (-70, 0), 'thigh.R': (5, 0), 'shin.R': (-30, 0), 'upper_arm.L': (0, 12), 'upper_arm.R': (0, 12),
         'forearm.L': (40, 0), 'forearm.R': (40, 0), 'hips': (8, 0), 'spine': (18, 0), 'chest': (10, 0), 'head': (-22, 0), 'lift': 0.16}
animation('run', [(1, stride), (6, bound), (11, mirror(stride)), (16, mirror(bound))])

# notice: he's heard something: still, head cocked, a hand half-raised
alert = {**ARMS_DOWN, 'spine': (5, 0), 'chest': (4, 0), 'neck': (6, 0), 'head': (-4, 14, 8), 'upper_arm.R': (30, 10), 'forearm.R': (40, 0), 'lift': 0}
animation('notice', [(1, {**ARMS_DOWN, 'lift': 0}), (8, alert), (30, {**alert, 'head': (-6, 18, 12)}), (48, alert)], loop=False)

# wave: a big, friendly wave: his right arm raised high beside his head, the forearm upright, the
# whole forearm and hand swinging from side to side over his head, a lean away from it and a tilt of the head
wave_up = {**ARMS_DOWN, 'upper_arm.R': (-15, 150), 'forearm.R': (0, 20), 'hand.R': (0, 0), 'chest': (0, 6), 'spine': (0, 3), 'head': (0, -4, -10), 'lift': 0.02}
wave_out = {**wave_up, 'upper_arm.R': (-15, 140), 'forearm.R': (0, -10), 'hand.R': (0, -25)}  # swung out, away from his head
wave_in = {**wave_up, 'upper_arm.R': (-15, 160), 'forearm.R': (0, 45), 'hand.R': (0, 25)}  # swung in, over his head
animation('wave', [(1, wave_out), (8, wave_in), (15, wave_out), (22, wave_in)])

# scratch: a good scratch at the back of his head
scratch = {**ARMS_DOWN, 'upper_arm.R': (30, 160), 'forearm.R': (0, 70), 'head': (10, -8, 10), 'chest': (0, -6), 'lift': 0}
rub = {**scratch, 'forearm.R': (-10, 84), 'hand.R': (0, 12)}
animation('scratch', [(1, scratch), (5, rub), (9, scratch), (13, rub), (17, scratch), (21, {**rub, 'head': (12, -10, 14)}), (25, scratch)])

# sniff: nose up, little twitches
up = {**ARMS_DOWN, 'neck': (-20, 0), 'head': (-14, 0), 'spine': (-4, 0), 'lift': 0.02}
animation('sniff', [(1, up), (5, {**up, 'head': (-20, 0)}), (8, up), (12, {**up, 'head': (-20, 0, 8)}), (16, up),
                    (22, {**up, 'head': (-18, 0, -10)}), (26, up), (36, {**up, 'head': (-12, 0)})])

# yawn: arms up in a great stretch, jaw wide
stretch = {'upper_arm.L': (10, 160), 'upper_arm.R': (10, 160), 'forearm.L': (20, 0), 'forearm.R': (20, 0), 'spine': (-12, 0), 'chest': (-8, 0),
           'neck': (-14, 0), 'head': (-10, 0), 'jaw': (32, 0), 'lift': 0.06}
animation('yawn', [(1, {**ARMS_DOWN, 'lift': 0}), (20, stretch), (34, {**stretch, 'jaw': (38, 0), 'upper_arm.L': (10, 170), 'upper_arm.R': (10, 170)}),
                   (54, {**ARMS_DOWN, 'jaw': (6, 0), 'lift': 0}), (62, {**ARMS_DOWN, 'lift': 0})], loop=False)

# chest_beat: fists drumming his chest, jaw open in a great "HOO"
beat_l = {'upper_arm.L': (15, -15), 'forearm.L': (50, -85), 'upper_arm.R': (10, -10), 'forearm.R': (50, -70), 'chest': (-8, 0),
          'neck': (-8, 0), 'head': (-12, 0), 'jaw': (26, 0), 'lift': 0.04}
animation('chest_beat', [(1, beat_l), (5, mirror(beat_l)), (9, beat_l), (13, mirror(beat_l)), (17, beat_l), (21, mirror(beat_l))])

# peek: shy: hands over his face, then a peek between his fingers
hide = {'upper_arm.L': (60, -20, 30), 'upper_arm.R': (60, -20, -30), 'forearm.L': (90, 0), 'forearm.R': (90, 0),
        'spine': (8, 0), 'chest': (6, 0), 'head': (10, 0), 'lift': 0}
peeking = {**hide, 'upper_arm.R': (35, 5, 0), 'forearm.R': (70, 0), 'head': (4, 8, 10)}
animation('peek', [(1, hide), (14, hide), (20, peeking), (34, peeking), (40, hide)])

# sit: down on the ground, legs out, hands on knees, rocking gently
sitting = {'thigh.L': (85, 8), 'thigh.R': (85, 8), 'shin.L': (-20, 0), 'shin.R': (-20, 0), 'foot.L': (20, 0), 'foot.R': (20, 0),
           'spine': (8, 0), 'chest': (4, 0), 'upper_arm.L': (35, 8), 'upper_arm.R': (35, 8), 'forearm.L': (30, 0), 'forearm.R': (30, 0),
           'head': (-4, 0), 'lift': -0.58}
animation('sit', [(1, sitting), (36, {**sitting, 'spine': (12, 0), 'head': (-8, 0, 6)}), (72, {**sitting, 'head': (-2, 0, -6)})])

# put every animation in its own NLA track, so each exports as its own clip
rig.animation_data.action = None
for action in ACTIONS:
    track = rig.animation_data.nla_tracks.new()
    track.name = action.name
    strip = track.strips.new(action.name, int(action.frame_range[0]), action)
    track.mute = True
set_pose({})


# ---------------------------------------------------------------- previews, save, export
def preview(name, action_name=None, frame=1, view=(3.2, -5.2, 2.6)):
    for o in [o for o in scene.objects if o.type in ('CAMERA', 'LIGHT')]:
        bpy.data.objects.remove(o)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    cam.location = view
    direction = Vector((0, 0, 1.35)) - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 40
    scene.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.rotation_euler = (math.radians(50), 0, math.radians(30))
    scene.collection.objects.link(sun)
    rig.animation_data.action = bpy.data.actions.get(action_name) if action_name else None
    scene.frame_set(frame)
    if not action_name:
        set_pose({})
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'TEXTURE'
    scene.display.shading.show_shadows = True
    scene.render.resolution_x = 520
    scene.render.resolution_y = 520
    scene.render.film_transparent = False
    world = bpy.data.worlds.new('w') if not scene.world else scene.world
    scene.world = world
    world.color = (0.55, 0.65, 0.5)
    scene.render.filepath = os.path.join(HERE, f'preview-{name}.png')
    bpy.ops.render.render(write_still=True)
    rig.animation_data.action = None


previews = os.environ.get('BIGFOOT_PREVIEWS', '1') == '1'
if previews:
    preview('rest')
    preview('walk', 'walk', 1)
    preview('wave', 'wave', 1, (0.5, -5.8, 2.4))
    preview('chest_beat', 'chest_beat', 3, (0.5, -5.8, 2.4))
    preview('sit', 'sit', 1)
    preview('scratch', 'scratch', 1, (0.5, -5.8, 2.4))
    preview('peek', 'peek', 1, (0.5, -5.8, 2.4))
    preview('run', 'run', 1)
for o in [o for o in scene.objects if o.type in ('CAMERA', 'LIGHT')]:
    bpy.data.objects.remove(o)
set_pose({})

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'bigfoot.blend'))
os.makedirs(os.path.dirname(GLB), exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(
    filepath=GLB,
    export_format='GLB',
    use_selection=False,
    export_apply=False,
    export_animations=True,
    export_skins=True,
    export_nla_strips=True,
    export_force_sampling=True,
    export_frame_range=False,
)
result = {
    'glb': GLB,
    'bytes': os.path.getsize(GLB),
    'vertices': len(mesh.vertices),
    'triangles': sum(len(p.vertices) - 2 for p in mesh.polygons),
    'actions': [a.name for a in ACTIONS],
}
print('BIGFOOT', result)
