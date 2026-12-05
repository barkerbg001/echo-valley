# A small toolkit for building Echo Valley's creatures in Blender (3.1 or later) from Python: painted
# textures, chunky bevelled blocks and cones bound to a skeleton, animations written as poses, and
# glTF export. Used by art/ducks/build_ducks.py and art/goats/build_goats.py.
#
# Poses are given per bone as (pitch°, out°, twist°):
#   pitch: an upright bone (a leg, the spine) swings its tip forward (towards the front, -Y in
#          Blender, which comes out facing +Z, towards three.js's camera); a level bone (a head, a
#          tail, a wing) lifts its tip up.
#   out:   the tip swings out to the side, away from the middle (for bones on the middle line: to
#          the creature's left, +X).
#   twist: a turn about the bone itself.
# Which local axis does which is measured by nudging each bone, so it never depends on Blender's
# bone roll conventions.

import bpy
import bmesh
import math
import os
import numpy as np
from mathutils import Vector, Matrix


# ---------------------------------------------------------------- scene
def reset(fps=24):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = fps
    return bpy.context.scene


# ---------------------------------------------------------------- textures (numpy, sRGB)
def noise(size, scale, seed, octaves=4):
    """Smooth noise that wraps at the edges."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size] / size
    out = np.zeros((size, size))
    for octave in range(octaves):
        for _ in range(6):
            fx, fy = rng.integers(1, 3 + octave * 3, size=2) * rng.choice([-1, 1], size=2)
            out += np.cos(math.tau * (fx * x + fy * y) * scale + rng.random() * math.tau) / (1 + octave)
    out -= out.min()
    return out / max(1e-6, out.max())


def strands(img, base, seed, count, length=(5, 14), droop=0.7, light=(0.62, 1.32)):
    """Paint short hair strands, mostly hanging down."""
    size = img.shape[0]
    rng = np.random.default_rng(seed)
    base = np.array(base)
    for _ in range(count):
        x, y = rng.random() * size, rng.random() * size
        n = length[0] + rng.random() * (length[1] - length[0])
        angle = math.pi / 2 + (rng.random() - 0.5) * droop
        shade = light[0] + rng.random() * (light[1] - light[0])
        for t in np.linspace(0, n, int(n * 1.5)):
            px = int(x + math.cos(angle) * t) % size
            py = int(y + math.sin(angle) * t) % size
            img[py, px] = img[py, px] * 0.35 + base * shade * 0.65
    return img


def fur(size, base, seed, count=2400, length=(5, 14), mottle=0.3):
    img = np.ones((size, size, 3)) * np.array(base) * (1 - mottle / 2 + mottle * noise(size, 1, seed)[..., None])
    return np.clip(strands(img, base, seed + 1, count, length), 0, 1)


def mottled(size, base, seed, amount=0.25, scale=2):
    return np.clip(np.ones((size, size, 3)) * np.array(base) * (1 - amount / 2 + amount * noise(size, scale, seed)[..., None]), 0, 1)


def speckled(size, base, spot, seed, count=500, radius=(1, 3), amount=0.2):
    """Feathers with darker flecks (a hen's mottled brown)."""
    img = mottled(size, base, seed, amount)
    rng = np.random.default_rng(seed + 2)
    for _ in range(count):
        x, y = rng.random() * size, rng.random() * size
        r = radius[0] + rng.random() * (radius[1] - radius[0])
        for dx in range(-int(r), int(r) + 1):
            for dy in range(-int(r * 0.6), int(r * 0.6) + 1):
                if dx * dx + (dy / 0.6) ** 2 <= r * r:
                    img[int(y + dy) % size, int(x + dx) % size] = np.array(spot) * (0.85 + rng.random() * 0.3)
    return np.clip(img, 0, 1)


def wavy(size, base, line, seed, gap=3):
    """Fine wavy lines (a drake's grey 'vermiculated' flanks)."""
    img = mottled(size, base, seed, 0.12)
    y, x = np.mgrid[0:size, 0:size]
    wave = np.sin((y + np.sin(x / size * math.tau * 6) * 1.5) / gap * math.pi)
    img[wave > 0.6] = img[wave > 0.6] * 0.4 + np.array(line) * 0.6
    return np.clip(img, 0, 1)


def feathers(size, centre, edge, seed, cell=20, rim=0.22, jitter=0.07, wobble=0.18):
    """Overlapping rounded feathers in loose offset rows, like scales: each a dark feather with a pale
    rim round its lower end (a hen mallard's scalloped brown, or a subtle chest or wing pattern).
    Wraps at the edges when `size` is a multiple of `cell` (and of two rows)."""
    rng = np.random.default_rng(seed)
    centre, edge = np.array(centre), np.array(edge)
    rows, cols = size // cell, size // cell
    shade = 1 + (rng.random((rows, cols)) - 0.5) * 2 * jitter
    nudge = (rng.random((rows, cols, 2)) - 0.5) * 2 * wobble
    img = np.ones((size, size, 3)) * edge
    y, x = np.mgrid[0:size, 0:size].astype(float)
    # draw from the bottom row up: each row lies over the top of the one below, so every feather
    # shows its rounded lower end, as feathers do (row `rows` is row 0 again, a tile further down)
    for r in range(rows + 1, -2, -1):
        for c in range(-1, cols + 1):
            i, j = r % rows, c % cols
            cx = (c + (0.5 if r % 2 else 0.0) + 0.5 + nudge[i, j, 0]) * cell
            cy = (r + 0.5 + nudge[i, j, 1] * 0.5) * cell
            for ox in (-size, 0, size):
                dx = (x - cx - ox) / (cell * 0.64)
                dy = (y - cy) / (cell * 0.95)
                d = np.sqrt(dx * dx + dy * dy)
                mask = d < 1
                if not mask.any():
                    continue
                # the pale rim, only round the lower half; the feather a touch lighter towards its root
                lower = np.clip(dy * 2.5 + 0.5, 0, 1)
                t = (np.clip((d - (1 - rim)) / 0.08, 0, 1) * lower)[..., None]
                body = centre * (1.0 + np.clip(-dy, 0, 1)[..., None] * 0.22)
                colour = (body * (1 - t) + edge * t) * shade[i, j]
                img[mask] = colour[mask]
    return np.clip(img, 0, 1)


def sheen(size, a, b, seed):
    """A glossy blend of two colours (a drake's green head)."""
    t = noise(size, 1.5, seed)[..., None]
    return np.clip(np.array(a) * (1 - t) + np.array(b) * t, 0, 1)


def image(name, pixels):
    size = pixels.shape[0]
    img = bpy.data.images.new(name, size, size, alpha=False)
    rgba = np.ones((size, size, 4))
    rgba[..., :3] = pixels
    img.pixels.foreach_set(rgba[::-1].reshape(-1).astype(np.float32))
    img.pack()
    return img


def material(name, pixels=None, colour=(0.5, 0.5, 0.5), rough=0.9, smooth=False):
    """A material from painted pixels (a texture) or a plain colour. `smooth` filters the texture
    (soft feathers) instead of showing each pixel crisp (blocky fur)."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Specular'].default_value = 0.2
    if pixels is not None:
        tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = image(name, pixels)
        tex.interpolation = 'Linear' if smooth else 'Closest'
        mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        mat.diffuse_color = (*[float(c) ** 2.2 for c in pixels.reshape(-1, 3).mean(axis=0)], 1)
    else:
        linear = [c ** 2.2 for c in colour]
        bsdf.inputs['Base Color'].default_value = (*linear, 1)
        mat.diffuse_color = (*linear, 1)
    return mat


def repaint(mat, pixels=None, colour=None):
    """Give a material new pixels or a new colour (for another coat on the same model)."""
    bsdf = mat.node_tree.nodes['Principled BSDF']
    if pixels is not None:
        tex = next(n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE')
        tex.image = image(mat.name + '_b', pixels)
        mat.diffuse_color = (*[float(c) ** 2.2 for c in pixels.reshape(-1, 3).mean(axis=0)], 1)
    if colour is not None:
        linear = [c ** 2.2 for c in colour]
        bsdf.inputs['Base Color'].default_value = (*linear, 1)
        mat.diffuse_color = (*linear, 1)


# ---------------------------------------------------------------- skeleton
def skeleton(name, bones):
    """bones: [(name, head, tail, parent)]. Blender: Z up, the creature faces -Y, its left is +X."""
    scene = bpy.context.scene
    arm = bpy.data.armatures.new(name + 'Rig')
    rig = bpy.data.objects.new(name, arm)
    scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for bone_name, head, tail, parent in bones:
        bone = arm.edit_bones.new(bone_name)
        bone.head = head
        bone.tail = tail
        bone.roll = 0
        if parent:
            bone.parent = arm.edit_bones[parent]
            bone.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in rig.pose.bones:
        pb.rotation_mode = 'XYZ'
    return rig


# ---------------------------------------------------------------- mesh
class Body:
    """Chunky parts, each bound wholly to one bone, with box-projected UVs."""

    def __init__(self, rig, materials, tile=0.4):
        self.rig = rig
        self.materials = materials
        self.index = {key: i for i, key in enumerate(materials)}
        self.groups = {b.name: i for i, b in enumerate(rig.data.bones)}
        self.tile = tile
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        self.deform = self.bm.verts.layers.deform.new()

    def _finish(self, bone, mat):
        verts = [v for v in self.bm.verts if v.is_valid and not v[self.deform]]
        for v in verts:
            v[self.deform][self.groups[bone]] = 1.0
        for f in {f for v in verts for f in v.link_faces}:
            f.material_index = self.index[mat]
            n = f.normal
            axis = max(range(3), key=lambda i: abs(n[i]))
            a, b = [(1, 2), (0, 2), (0, 1)][axis]
            for loop in f.loops:
                co = loop.vert.co
                loop[self.uv].uv = (co[a] / self.tile, co[b] / self.tile)

    def block(self, centre, size, bone, mat, bevel=0.02, taper=1.0, rotate=None, taper_y=None):
        """A bevelled block of `size` (x, y, z) at `centre`; `taper` narrows its top."""
        result = bmesh.ops.create_cube(self.bm, size=1)
        for v in result['verts']:
            top = v.co.z > 0
            kx = taper if top else 1
            ky = (taper_y if taper_y is not None else taper) if top else 1
            v.co = Vector((v.co.x * size[0] * kx, v.co.y * size[1] * ky, v.co.z * size[2]))
            if rotate is not None:
                v.co = rotate @ v.co
            v.co += Vector(centre)
        if bevel:
            edges = list({e for v in result['verts'] for e in v.link_edges})
            bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=1, profile=0.5, affect='EDGES')
        self.bm.normal_update()
        self._finish(bone, mat)

    def cone(self, base, direction, length, radius, bone, mat, sides=5, tip=0.0):
        """A tapered cone from `base` along `direction` (a tuft, a horn segment, a beak)."""
        d = Vector(direction).normalized()
        result = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=sides, radius1=radius, radius2=tip, depth=length)
        rot = Vector((0, 0, 1)).rotation_difference(d).to_matrix()
        for v in result['verts']:
            v.co = rot @ v.co + Vector(base) + d * (length / 2)
        self.bm.normal_update()
        self._finish(bone, mat)

    def build(self, name):
        mesh = bpy.data.meshes.new(name + 'Mesh')
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self.materials.values():
            mesh.materials.append(mat)
        obj = bpy.data.objects.new(name + 'Body', mesh)
        bpy.context.scene.collection.objects.link(obj)
        for bone in self.rig.data.bones:
            obj.vertex_groups.new(name=bone.name)
        obj.parent = self.rig
        mod = obj.modifiers.new('Armature', 'ARMATURE')
        mod.object = self.rig
        for poly in mesh.polygons:
            poly.use_smooth = False
        return obj


# ---------------------------------------------------------------- animation
class Animator:
    def __init__(self, rig):
        self.rig = rig
        self.pose = rig.pose.bones
        self.axes = {pb.name: self._measure(pb.name) for pb in self.pose}
        self.actions = []

    def _measure(self, name):
        pb = self.pose[name]
        bone = self.rig.data.bones[name]
        rest = bone.tail_local.copy()
        d = bone.vector.normalized()
        moved = {}
        for label, e in (('x', (0.3, 0, 0)), ('z', (0, 0, 0.3))):
            for other in self.pose:
                other.rotation_euler = (0, 0, 0)
            pb.rotation_euler = e
            bpy.context.view_layer.update()
            moved[label] = pb.tail - rest
        pb.rotation_euler = (0, 0, 0)
        bpy.context.view_layer.update()
        side = 1 if bone.head_local.x > 0.02 else -1 if bone.head_local.x < -0.02 else 1
        upright = abs(d.z) > 0.6
        if upright:
            pitch_axis = 'x' if abs(moved['x'].y) >= abs(moved['z'].y) else 'z'
            pitch = (pitch_axis, 1 if moved[pitch_axis].y < 0 else -1)  # tip towards the front
        else:
            pitch_axis = 'x' if abs(moved['x'].z) >= abs(moved['z'].z) else 'z'
            pitch = (pitch_axis, 1 if moved[pitch_axis].z > 0 else -1)  # tip up
        out_axis = 'z' if pitch_axis == 'x' else 'x'
        out = (out_axis, 1 if moved[out_axis].x * side > 0 else -1)
        return pitch, out

    def set(self, spec):
        """spec: { bone: (pitch°, out°, twist°) or pitch° }, plus 'lift' (metres up) and 'shift' (metres forward)."""
        for pb in self.pose:
            pb.rotation_euler = (0, 0, 0)
            pb.location = (0, 0, 0)
        root = self.pose[0]
        for name, value in spec.items():
            if name in ('lift', 'shift'):
                continue
            if not isinstance(value, tuple):
                value = (value,)
            value = tuple(value) + (0,) * (3 - len(value))
            (pa, ps), (oa, os_) = self.axes[name]
            e = [0.0, math.radians(value[2]), 0.0]
            e[0 if pa == 'x' else 2] += math.radians(value[0]) * ps
            e[0 if oa == 'x' else 2] += math.radians(value[1]) * os_
            self.pose[name].rotation_euler = e
        # the root bone stands upright: its local Y is up, its local Z points backwards
        root.location = (0, spec.get('lift', 0.0), spec.get('shift', 0.0))

    def animation(self, name, frames, loop=True):
        """frames: [(frame, spec)]. A loop ends on its first pose."""
        action = bpy.data.actions.new(name)
        self.rig.animation_data_create()
        self.rig.animation_data.action = action
        if loop:
            frames = frames + [(frames[-1][0] + (frames[1][0] - frames[0][0]), frames[0][1])]
        for frame, spec in frames:
            self.set(spec)
            for pb in self.pose:
                pb.keyframe_insert('rotation_euler', frame=frame)
                pb.keyframe_insert('location', frame=frame)
        self.actions.append(action)
        return action

    def finish(self):
        """Each animation on its own NLA track, so each exports as its own clip."""
        self.rig.animation_data.action = None
        for action in self.actions:
            track = self.rig.animation_data.nla_tracks.new()
            track.name = action.name
            track.strips.new(action.name, int(action.frame_range[0]), action)
            track.mute = True
        self.set({})


def mirror(spec):
    """The same pose with left and right swapped."""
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


# ---------------------------------------------------------------- previews and export
def preview(rig, path, action=None, frame=1, eye=(2, -3, 1.5), target=(0, 0, 0.5), size=420, lens=50):
    scene = bpy.context.scene
    for o in [o for o in scene.objects if o.type in ('CAMERA', 'LIGHT')]:
        bpy.data.objects.remove(o)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    cam.location = eye
    cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens
    scene.camera = cam
    rig.animation_data.action = bpy.data.actions.get(action) if action else None
    scene.frame_set(frame)
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'TEXTURE'
    scene.display.shading.show_shadows = True
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    if not scene.world:
        scene.world = bpy.data.worlds.new('w')
    scene.world.color = (0.55, 0.65, 0.5)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    rig.animation_data.action = None
    for o in [o for o in scene.objects if o.type in ('CAMERA', 'LIGHT')]:
        bpy.data.objects.remove(o)


def export(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=False,
        export_apply=False,
        export_animations=True,
        export_skins=True,
        export_nla_strips=True,
        export_force_sampling=True,
        export_frame_range=False,
    )
    return os.path.getsize(path)


def sheet(paths, out, columns=4, crop=None):
    """Lay preview renders side by side in one image (Blender's own image API, no PIL needed)."""
    imgs = [bpy.data.images.load(p) for p in paths]
    w, h = imgs[0].size
    rows = math.ceil(len(imgs) / columns)
    canvas = np.ones((rows * h, columns * w, 4), dtype=np.float32)
    for i, img in enumerate(imgs):
        px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
        r, c = i // columns, i % columns
        canvas[(rows - 1 - r) * h:(rows - r) * h, c * w:(c + 1) * w] = px
    result = bpy.data.images.new('sheet', columns * w, rows * h, alpha=True)
    result.pixels.foreach_set(canvas.reshape(-1))
    result.filepath_raw = out
    result.file_format = 'PNG'
    result.save()
