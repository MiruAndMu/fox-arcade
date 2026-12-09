"""Build and render the Cow board and the Fox board for Fox Arcade's peg game.

Headless and reproducible (Blender 5.2 LTS):

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        -P peg/blender/build_boards.py -- [--samples 96] [--only cow|fox] [--draft]

Writes (repo-relative, see peg/CONTRACT.md):
  peg/img/<board>-board.webp            the board on its tabletop, no pegs (1080x1080)
  peg/img/<board>-peg-<colour>-NN.webp  one peg standing in hole NN, cut by the board
                                        where it sinks into the hole, with its own
                                        shadow (shadow catcher), cropped to its box
  peg/img/<board>-turn.webp             a 24-frame turntable strip of the full board
  peg/blender/<board>.blend             the scene, for hand tweaks
  peg/boards.json                       hole centres + sprite boxes, from the camera

Everything is procedural: no downloaded assets, no textures on disk.

This repo is public, so a saved .blend must carry no paths from the machine that
built it. save_blend() blanks them, saves, then reads the saved bytes back and
stops if a home, temp or repo path is still inside. To clean an existing .blend
without rebuilding anything:

    Blender -b --factory-startup peg/blender/cow.blend \
        -P peg/blender/build_boards.py -- --scrub
"""
import json
import math
import os
import sys

import bmesh
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

# ─── arguments ──────────────────────────────────────────────────────────────
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default
DRAFT = '--draft' in argv
SAMPLES = int(arg('--samples', 24 if DRAFT else 96))
ONLY = arg('--only')
SIZE = 1080
TURN_SIZE = 480
TURN_FRAMES = 24

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
IMG = os.path.join(REPO, 'peg', 'img')
os.makedirs(IMG, exist_ok=True)

# ─── geometry constants (metres) ────────────────────────────────────────────
SIDE = 0.30            # board triangle side
THICK = 0.025          # board thickness
CORNER_R = 0.022       # rounded corners
SPACING = 0.040        # hole lattice spacing
HOLE_R = 0.0056
HOLE_DEPTH = 0.019
PEG_SINK = 0.012       # how far a peg sits below the surface
SQ3 = math.sqrt(3)


def hole_xy():
    """Hole n (1..15) -> (row, x, y). Apex (hole 1) at +y, the back of the board."""
    h = 4 * SPACING * SQ3 / 2          # height of the hole triangle
    top = (2 / 3) * h                  # centroid at the origin
    out = []
    n = 0
    for r in range(1, 6):
        for k in range(1, r + 1):
            n += 1
            out.append((n, r, (k - (r + 1) / 2) * SPACING, top - (r - 1) * SPACING * SQ3 / 2))
    return out


HOLES = hole_xy()


# ─── scene helpers ──────────────────────────────────────────────────────────
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    try:
        sc.render.engine = 'CYCLES'
    except TypeError as err:
        raise SystemExit(f'Cycles unavailable: {err}')
    cp = bpy.context.preferences.addons['cycles'].preferences
    try:
        cp.compute_device_type = 'METAL'
        cp.get_devices()
        for d in cp.devices:
            d.use = d.type == 'METAL'
        sc.cycles.device = 'GPU'
    except Exception:
        sc.cycles.device = 'CPU'
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    except TypeError:
        pass
    sc.render.resolution_x = SIZE
    sc.render.resolution_y = SIZE
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'WEBP'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.quality = 88
    sc.view_settings.view_transform = 'AgX' if 'AgX' in [i.identifier for i in bpy.types.ColorManagedViewSettings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
    for look in ('AgX - Punchy', 'AgX - Medium High Contrast'):
        try:
            sc.view_settings.look = look
            break
        except TypeError:
            continue
    return sc


def node(nt, type_, **kw):
    n = nt.nodes.new(type_)
    for k, v in kw.items():
        setattr(n, k, v)
    return n


def principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')


def set_in(n, name, value):
    if name in n.inputs:
        n.inputs[name].default_value = value


def solid(name, rgb, rough=0.5, coat=0.0, spec=0.5):
    if name in ('burn', 'muzzle', 'fox_white', 'tail_orange', 'star_gold', 'daisy_white', 'daisy_gold'):
        coat, rough, spec = 0.0, max(rough, 0.7), 0.25      # inlays are matte, like burned/painted wood
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = principled(m)
    set_in(p, 'Base Color', (*rgb, 1))
    set_in(p, 'Roughness', rough)
    set_in(p, 'Coat Weight', coat)
    set_in(p, 'Coat Roughness', 0.25)
    set_in(p, 'Specular IOR Level', spec)
    return m


def wood(name, light, dark, scale=7.0, spots=None, spot_rgb=(0.035, 0.03, 0.028), distortion=2.2):
    """Procedural wood grain (wave + noise), optional cow spots (thresholded noise)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = principled(m)
    tc = node(nt, 'ShaderNodeTexCoord')
    mp = node(nt, 'ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (1.0, 6.0, 1.0)   # grain runs along x
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    wave = node(nt, 'ShaderNodeTexWave')
    wave.inputs['Scale'].default_value = scale
    wave.inputs['Distortion'].default_value = distortion
    wave.inputs['Detail'].default_value = 6.0
    wave.inputs['Detail Scale'].default_value = 1.6
    nt.links.new(mp.outputs['Vector'], wave.inputs['Vector'])
    ramp = node(nt, 'ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (*dark, 1)
    ramp.color_ramp.elements[1].color = (*light, 1)
    ramp.color_ramp.elements[0].position = 0.15
    ramp.color_ramp.elements[1].position = 0.85
    nt.links.new(wave.outputs['Fac'], ramp.inputs['Fac'])
    color_out = ramp.outputs['Color']
    rough_val = 0.45
    if spots:
        noise = node(nt, 'ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = spots
        noise.inputs['Detail'].default_value = 3.0
        noise.inputs['Roughness'].default_value = 0.55
        nt.links.new(tc.outputs['Object'], noise.inputs['Vector'])
        thr = node(nt, 'ShaderNodeValToRGB')
        thr.color_ramp.interpolation = 'EASE'
        thr.color_ramp.elements[0].position = 0.545
        thr.color_ramp.elements[1].position = 0.56
        nt.links.new(noise.outputs['Fac'], thr.inputs['Fac'])
        mix = node(nt, 'ShaderNodeMix')
        mix.data_type = 'RGBA'
        nt.links.new(thr.outputs['Color'], mix.inputs['Factor'])
        nt.links.new(color_out, mix.inputs[6])            # A
        mix.inputs[7].default_value = (*spot_rgb, 1)       # B
        color_out = mix.outputs[2]
    nt.links.new(color_out, p.inputs['Base Color'])
    set_in(p, 'Roughness', 0.55)
    set_in(p, 'Specular IOR Level', 0.35)
    set_in(p, 'Coat Weight', 0.12)
    set_in(p, 'Coat Roughness', 0.35)
    bump = node(nt, 'ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.04
    nt.links.new(wave.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], p.inputs['Normal'])
    return m


def mesh_obj(name, bm, mat=None, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if mat:
        ob.data.materials.append(mat)
    if smooth:
        for poly in ob.data.polygons:
            poly.use_smooth = True
    return ob


# ─── the board ──────────────────────────────────────────────────────────────
def build_board(mat):
    r_in = SIDE / (2 * SQ3)                         # inradius; centroid at origin
    corners = []
    for i in range(3):
        a = math.radians(90 + 120 * i)
        corners.append(Vector((math.cos(a), math.sin(a), 0)) * (2 * r_in))
    # rounded corners: replace each corner by an arc of radius CORNER_R
    pts = []
    for i in range(3):
        c = corners[i]
        centre = c * ((2 * r_in - 2 * CORNER_R) / (2 * r_in))   # arc centre pulled toward the centroid
        a0 = math.radians(90 + 120 * i - 60)
        for s in range(13):
            a = a0 + math.radians(120) * s / 12
            pts.append(centre + Vector((math.cos(a), math.sin(a), 0)) * CORNER_R)
    bm = bmesh.new()
    verts = [bm.verts.new((p.x, p.y, 0)) for p in pts]
    face = bm.faces.new(verts)
    ext = bmesh.ops.extrude_face_region(bm, geom=[face])
    top = [e for e in ext['geom'] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=top, vec=(0, 0, THICK))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    board = mesh_obj('Board', bm, mat)
    bev = board.modifiers.new('bevel', 'BEVEL')
    bev.width = 0.0035
    bev.segments = 4
    bev.limit_method = 'ANGLE'
    bpy.context.view_layer.objects.active = board
    bpy.ops.object.modifier_apply(modifier='bevel')
    # holes
    for n, r, x, y in HOLES:
        bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=HOLE_R, depth=HOLE_DEPTH * 2,
                                            location=(x, y, THICK))
        cut = bpy.context.active_object
        mod = board.modifiers.new(f'hole{n}', 'BOOLEAN')
        mod.operation = 'DIFFERENCE'
        mod.object = cut
        mod.solver = 'EXACT' if 'EXACT' in [i.identifier for i in bpy.types.BooleanModifier.bl_rna.properties['solver'].enum_items] else mod.solver
        bpy.context.view_layer.objects.active = board
        bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.data.objects.remove(cut, do_unlink=True)
    board.data.shade_smooth() if hasattr(board.data, 'shade_smooth') else None
    for poly in board.data.polygons:
        poly.use_smooth = False
    # auto-smooth-like: weighted normals keep the flat top crisp
    wn = board.modifiers.new('wn', 'WEIGHTED_NORMAL')
    wn.keep_sharp = True
    return board


# ─── a golf-tee peg ─────────────────────────────────────────────────────────
# Scaled so a standing peg's head lands in the gap between two holes of the row
# behind it, never on the hole two rows back (at full size a person tapping the head
# of peg 08 hit hole 02). Real peg-game tees are short like this.
TEE_SCALE = 0.78
TEE = [(0.0, 0.0), (0.0010, 0.0035), (0.0024, 0.011), (0.0029, 0.026), (0.0031, 0.040),
       (0.0042, 0.0455), (0.0062, 0.0495), (0.0071, 0.0518), (0.0068, 0.0532), (0.0050, 0.0530),
       (0.0, 0.0518)]
TEE = [(r * TEE_SCALE, z * TEE_SCALE) for r, z in TEE]
HEAD_Z = 0.0515 * TEE_SCALE      # centre of the cup, peg-local
HEAD_R = 0.0071 * TEE_SCALE


def build_peg(name, mat):
    bm = bmesh.new()
    prof = [bm.verts.new((r, 0, z)) for r, z in TEE]
    edges = [bm.edges.new((prof[i], prof[i + 1])) for i in range(len(prof) - 1)]
    bmesh.ops.spin(bm, geom=prof + edges, cent=(0, 0, 0), axis=(0, 0, 1),
                   angle=math.radians(360), steps=36, use_duplicate=False)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = mesh_obj(name, bm, mat, smooth=True)
    sub = ob.modifiers.new('sub', 'SUBSURF')
    sub.levels = sub.render_levels = 1
    return ob


def tipped_material(name, body, tip, split=None):
    """Body colour below `split` (object z), tip colour above: a fox's white tail tip."""
    if split is None:
        split = 0.0445 * TEE_SCALE      # just under the cup, at whatever size the tee is
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = principled(m)
    tc = node(nt, 'ShaderNodeTexCoord')
    sep = node(nt, 'ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Object'], sep.inputs[0])
    ramp = node(nt, 'ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = (split - 0.004) / 0.06
    ramp.color_ramp.elements[1].position = (split + 0.002) / 0.06
    ramp.color_ramp.elements[0].color = (*body, 1)
    ramp.color_ramp.elements[1].color = (*tip, 1)
    mth = node(nt, 'ShaderNodeMath', operation='DIVIDE')
    mth.inputs[1].default_value = 0.06
    nt.links.new(sep.outputs['Z'], mth.inputs[0])
    nt.links.new(mth.outputs[0], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], p.inputs['Base Color'])
    set_in(p, 'Roughness', 0.38)
    set_in(p, 'Coat Weight', 0.5)
    set_in(p, 'Coat Roughness', 0.2)
    return m


# ─── flat inlays: burned faces, stars, a tail swish ─────────────────────────
INLAY_Z = THICK + 0.00025


def disc(name, mat, x, y, rx, ry, rot=0.0, z=INLAY_Z, segs=40):
    bm = bmesh.new()
    vs = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        px, py = math.cos(a) * rx, math.sin(a) * ry
        c, s = math.cos(rot), math.sin(rot)
        vs.append(bm.verts.new((x + px * c - py * s, y + px * s + py * c, z)))
    bm.faces.new(vs)
    return mesh_obj(name, bm, mat)


def poly(name, mat, pts, z=INLAY_Z):
    bm = bmesh.new()
    bm.faces.new([bm.verts.new((x, y, z)) for x, y in pts])
    return mesh_obj(name, bm, mat)


def star(name, mat, x, y, r, z=INLAY_Z, rot=0.0):
    pts = []
    for i in range(10):
        rr = r if i % 2 == 0 else r * 0.45
        a = rot + math.pi / 2 + math.pi * i / 5
        pts.append((x + math.cos(a) * rr, y + math.sin(a) * rr))
    return poly(name, mat, pts, z)


def front_corners():
    """Emblem centres in the two front corners, between the corner hole and the
    rounded tip (hole 11/15 rims end ~0.098 from the centre; the tip is ~0.151)."""
    out = []
    for i in (1, 2):                      # 210° (front-left) and 330° (front-right)
        a = math.radians(90 + 120 * i)
        out.append(Vector((math.cos(a), math.sin(a))) * 0.121)
    return out


def cow_face(burn, pink, x, y, s=1.0):
    k = 0.001 * s
    disc('cow_head', burn, x, y, 9 * k, 10.5 * k)
    disc('cow_ear_l', burn, x - 10.5 * k, y + 6 * k, 5 * k, 2.6 * k, rot=math.radians(20))
    disc('cow_ear_r', burn, x + 10.5 * k, y + 6 * k, 5 * k, 2.6 * k, rot=math.radians(-20))
    for side in (-1, 1):                  # little curved horns
        poly(f'cow_horn_{side}', burn, [(x + side * 4 * k, y + 9 * k), (x + side * 7.5 * k, y + 14.5 * k),
                                         (x + side * 9.5 * k, y + 15 * k), (x + side * 6.5 * k, y + 8.5 * k)])
    disc('cow_muzzle', pink, x, y - 5.5 * k, 7 * k, 4.6 * k, z=INLAY_Z + 0.0001)
    disc('cow_nostril_l', burn, x - 2.6 * k, y - 5.5 * k, 1.1 * k, 1.4 * k, z=INLAY_Z + 0.0002)
    disc('cow_nostril_r', burn, x + 2.6 * k, y - 5.5 * k, 1.1 * k, 1.4 * k, z=INLAY_Z + 0.0002)
    cream = bpy.data.materials.get('peg_cream')
    disc('cow_eye_l', cream, x - 3.6 * k, y + 2.5 * k, 1.5 * k, 1.5 * k, z=INLAY_Z + 0.0001)
    disc('cow_eye_r', cream, x + 3.6 * k, y + 2.5 * k, 1.5 * k, 1.5 * k, z=INLAY_Z + 0.0001)


def fox_face(burn, white, x, y, s=1.0):
    k = 0.001 * s
    # head: a rounded downward triangle (the fox mask)
    poly('fox_head', burn, [(x - 11 * k, y + 5 * k), (x - 8 * k, y + 8 * k), (x + 8 * k, y + 8 * k),
                            (x + 11 * k, y + 5 * k), (x + 2 * k, y - 10 * k), (x - 2 * k, y - 10 * k)])
    poly('fox_ear_l', burn, [(x - 10 * k, y + 6 * k), (x - 9 * k, y + 17 * k), (x - 3 * k, y + 8 * k)])
    poly('fox_ear_r', burn, [(x + 10 * k, y + 6 * k), (x + 9 * k, y + 17 * k), (x + 3 * k, y + 8 * k)])
    poly('fox_cheek_l', white, [(x - 10.5 * k, y + 4.5 * k), (x - 1.2 * k, y - 8.5 * k), (x - 4 * k, y + 1 * k)],
         z=INLAY_Z + 0.0001)
    poly('fox_cheek_r', white, [(x + 10.5 * k, y + 4.5 * k), (x + 1.2 * k, y - 8.5 * k), (x + 4 * k, y + 1 * k)],
         z=INLAY_Z + 0.0001)
    disc('fox_nose', bpy.data.materials.get('ink'), x, y - 9 * k, 1.6 * k, 1.2 * k, z=INLAY_Z + 0.0002)


def tail_swish(orange, white, burn):
    """One smooth fox tail along the front margin: thin at the base, full in the
    middle, a white tip; a thin burned outline under it for contrast."""
    y_edge = -SIDE / (2 * SQ3)            # front edge line
    N = 48
    def centre(t):
        # a short, fat tail lying along the margin, its tip curling up and back
        return Vector((-0.050 + 0.100 * t - 0.022 * t ** 4, y_edge + 0.0140 + 0.0170 * t ** 3))
    def width(t):
        body = 0.0112 * math.sin(math.pi * min(1.0, 0.10 + 0.80 * t)) ** 0.7 + 0.0010
        fluff = 1.0 + 0.07 * math.sin(t * 46.0)          # a soft, furry edge
        return body * fluff
    def outline(t0, t1, grow=0.0):
        left, right = [], []
        for i in range(N + 1):
            t = t0 + (t1 - t0) * i / N
            c = centre(t)
            d = (centre(min(1, t + 0.01)) - centre(max(0, t - 0.01))).normalized()
            nrm = Vector((-d.y, d.x))
            w = width(t) + grow
            left.append(c + nrm * w)
            right.append(c - nrm * w)
        return [(p.x, p.y) for p in left + right[::-1]]
    poly('tail_burn', burn, outline(0.0, 1.0, grow=0.0009), z=INLAY_Z)
    poly('tail_body', orange, outline(0.0, 0.72), z=INLAY_Z + 0.0001)
    poly('tail_tip', white, outline(0.70, 1.0), z=INLAY_Z + 0.00015)


# ─── stage: tabletop, lights, camera ────────────────────────────────────────
def stage(felt_rgb):
    bpy.ops.mesh.primitive_plane_add(size=3, location=(0, 0, 0))
    ground = bpy.context.active_object
    ground.name = 'Tabletop'
    ground.data.materials.append(solid('felt', felt_rgb, rough=0.95, spec=0.2))
    world = bpy.data.worlds.new('World')
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.32, 0.30, 0.36, 1)
    bg.inputs['Strength'].default_value = 0.18
    key = bpy.data.lights.new('Key', 'AREA')
    key.energy = 9
    key.size = 0.35
    key.color = (1.0, 0.86, 0.70)
    kob = bpy.data.objects.new('Key', key)
    kob.location = (-0.32, -0.30, 0.48)
    kob.rotation_euler = (Vector((0, 0, 0.01)) - kob.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.collection.objects.link(kob)
    rim = bpy.data.lights.new('Rim', 'AREA')
    rim.energy = 3.5
    rim.size = 0.5
    rim.color = (0.75, 0.82, 1.0)
    rob = bpy.data.objects.new('Rim', rim)
    rob.location = (0.35, 0.40, 0.30)
    rob.rotation_euler = (Vector((0, 0, 0.0)) - rob.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.collection.objects.link(rob)
    cam = bpy.data.cameras.new('Cam')
    cam.lens = 44
    cob = bpy.data.objects.new('Cam', cam)
    cob.location = (0.0, -0.335, 0.335)
    cob.rotation_euler = (Vector((0, 0.004, 0.012)) - cob.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.collection.objects.link(cob)
    bpy.context.scene.camera = cob
    return ground, cob


def px(sc, cam, co):
    v = world_to_camera_view(sc, cam, Vector(co))
    return v.x * SIZE, (1 - v.y) * SIZE


def render_to(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


FEATHER = 8   # px


def clean_sprite(path):
    """Shadow-catcher sprites carry faint denoiser noise across the whole crop, which
    shows as a box over the board. Drop near-zero alpha and fade the crop's edges."""
    import numpy as np
    im = bpy.data.images.load(path, check_existing=False)
    w, h = im.size
    arr = np.empty(w * h * 4, dtype=np.float32)
    im.pixels.foreach_get(arr)
    a = arr.reshape(h, w, 4)
    alpha = a[..., 3]
    alpha[alpha < 0.04] = 0.0
    ramp_x = np.clip(np.minimum(np.arange(w), np.arange(w)[::-1]) / FEATHER, 0, 1)
    ramp_y = np.clip(np.minimum(np.arange(h), np.arange(h)[::-1]) / FEATHER, 0, 1)
    alpha *= ramp_y[:, None] * ramp_x[None, :]
    im.pixels.foreach_set(a.ravel())
    im.filepath_raw = path
    im.file_format = 'WEBP'
    im.save()
    bpy.data.images.remove(im)


# ─── a .blend that is safe to publish ───────────────────────────────────────
# Blender keeps these strings in fixed-size buffers and saves the whole buffer, so
# setting a short value leaves the tail of a longer old one in the file (a render
# output path, the file browser's home folder). Fill each buffer edge to edge first,
# then set the value it should keep.
def _overwrite(owner, prop, value):
    blank = '/' * (owner.bl_rna.properties[prop].length_max - 1)
    setattr(owner, prop, blank.encode() if isinstance(value, bytes) else blank)
    setattr(owner, prop, value)


def _blend_bytes(path):
    with open(path, 'rb') as f:
        raw = f.read()
    if raw[:4] == b'\x28\xb5\x2f\xfd':                  # zstd, what compress=True writes
        import io
        import zstandard
        with zstandard.ZstdDecompressor().stream_reader(io.BytesIO(raw), read_across_frames=True) as r:
            return r.read()
    if raw[:2] == b'\x1f\x8b':                          # gzip, older Blenders
        import gzip
        return gzip.decompress(raw)
    return raw


def _private_needles():
    import getpass
    import tempfile
    user = getpass.getuser()
    found = {os.path.expanduser('~'), REPO, os.path.realpath(REPO), tempfile.gettempdir(),
             os.environ.get('TMPDIR', '').rstrip('/'), '/private/', f'Users/{user}', f'home/{user}'}
    return sorted(n for n in found if len(n) > 1)


def save_blend(path):
    """Save the open file to path with no machine paths inside, and prove it."""
    for sc in bpy.data.scenes:
        _overwrite(sc.render, 'filepath', '//')
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                params = getattr(space, 'params', None) if space.type == 'FILE_BROWSER' else None
                if params is not None:
                    _overwrite(params, 'directory', b'')    # Blender fills it in when shown
                    _overwrite(params, 'filename', '')
    if bpy.data.filepath:
        bpy.ops.file.make_paths_relative()
    bpy.context.preferences.filepaths.save_version = 0      # no .blend1 beside it
    bpy.ops.wm.save_as_mainfile(filepath=path, compress=True, relative_remap=True)
    data = _blend_bytes(path)
    left = [n for n in _private_needles() if n.encode() in data]
    if left:
        raise SystemExit(f'{os.path.basename(path)} still holds machine paths {left}; do not commit it')
    print(f'[pegs] {os.path.basename(path)} saved, no machine paths inside')


# ─── one board, end to end ──────────────────────────────────────────────────
BOARDS = {
    'cow': dict(name='Cow board', felt=(0.045, 0.06, 0.085),
                pegs={'cream': (0.86, 0.80, 0.68), 'black': (0.035, 0.032, 0.03)}),
    'fox': dict(name='Fox board', felt=(0.05, 0.045, 0.085),
                pegs={'orange': None}),
}


def build(board_id):
    sc = reset()
    cfg = BOARDS[board_id]
    ink = solid('ink', (0.02, 0.015, 0.012), rough=0.6)
    solid('peg_cream', (0.86, 0.80, 0.68), rough=0.4, coat=0.4)
    if board_id == 'cow':
        bmat = wood('cow_wood', light=(0.84, 0.68, 0.46), dark=(0.66, 0.49, 0.31), spots=15.0,
                    spot_rgb=(0.012, 0.011, 0.010))
        burn = solid('burn', (0.07, 0.04, 0.025), rough=0.75)
        pink = solid('muzzle', (0.85, 0.52, 0.50), rough=0.6)
    else:
        bmat = wood('fox_wood', light=(0.66, 0.165, 0.035), dark=(0.54, 0.12, 0.028), scale=16.0, distortion=1.8)
        burn = solid('burn', (0.10, 0.035, 0.015), rough=0.75)
        white = solid('fox_white', (0.93, 0.90, 0.84), rough=0.5, coat=0.3)
        gold = solid('star_gold', (0.95, 0.72, 0.30), rough=0.35, coat=0.4)
        orange_inlay = solid('tail_orange', (0.60, 0.095, 0.010), rough=0.5, coat=0.3)
    board = build_board(bmat)
    fl, fr = front_corners()
    if board_id == 'cow':
        cow_face(burn, pink, fl.x, fl.y, s=1.3)
        # a meadow daisy on the other corner
        petal = solid('daisy_white', (0.93, 0.91, 0.85), rough=0.5, coat=0.2)
        for i in range(8):
            a = math.radians(45 * i + 10)
            disc(f'petal_{i}', petal, fr.x + math.cos(a) * 0.0055, fr.y + math.sin(a) * 0.0055,
                 0.0042, 0.0018, rot=a)
        disc('daisy_eye', solid('daisy_gold', (0.95, 0.70, 0.18), rough=0.45), fr.x, fr.y, 0.0028, 0.0028,
             z=INLAY_Z + 0.0001)
    else:
        fox_face(burn, white, fl.x, fl.y, s=1.3)
        star('kitsune_star', gold, fr.x, fr.y, 0.010, rot=math.radians(4))
        for i, (dx, dy, r) in enumerate([(-0.014, 0.012, 0.0032), (0.013, 0.015, 0.0025), (0.016, -0.008, 0.002)]):
            star(f'star_small_{i}', gold, fr.x + dx, fr.y + dy, r, rot=math.radians(9 * i))
        tail_swish(orange_inlay, white, burn)
    ground, cam = stage(cfg['felt'])

    # peg materials + one peg per colour (moved hole to hole)
    peg_objs = {}
    for colour, rgb in cfg['pegs'].items():
        if colour == 'orange':
            mat = tipped_material('peg_orange', body=(0.92, 0.36, 0.08), tip=(0.95, 0.93, 0.88))
        else:
            mat = bpy.data.materials.get('peg_cream') if colour == 'cream' else solid('peg_black', (0.012, 0.011, 0.010), rough=0.4, coat=0.25)
        peg_objs[colour] = build_peg(f'peg_{colour}', mat)

    bpy.context.view_layer.update()       # the camera's matrix must be current before projecting
    holes_out = []
    for n, r, x, y in HOLES:
        hx, hy = px(sc, cam, (x, y, THICK))
        zc = THICK - PEG_SINK + HEAD_Z
        cx, cy = px(sc, cam, (x, y, zc))
        rim = [px(sc, cam, (x + HEAD_R * math.cos(a), y + HEAD_R * math.sin(a), zc))
               for a in [i * math.pi / 8 for i in range(16)]]
        rx = max(abs(p[0] - cx) for p in rim)
        ry = max(abs(p[1] - cy) for p in rim)
        holes_out.append({'n': n, 'row': r, 'x': round(hx, 1), 'y': round(hy, 1),
                          'head': {'x': round(cx, 1), 'y': round(cy, 1), 'rx': round(rx, 1), 'ry': round(ry, 1)}})

    # 1) the board alone
    for ob in peg_objs.values():
        ob.hide_render = True
    sc.render.film_transparent = False
    sc.render.use_border = False
    render_to(os.path.join(IMG, f'{board_id}-board.webp'))
    if '--board-only' in argv:
        return None

    # 2) peg sprites: one peg visible, board as shadow catcher, tabletop hidden
    sc.render.film_transparent = True
    ground.hide_render = True
    board.is_shadow_catcher = True
    for ob in bpy.data.objects:
        if ob.type == 'MESH' and ob is not board and not ob.name.startswith('peg_') and ob is not ground:
            ob.is_shadow_catcher = True       # inlays catch shadows too
    sc.render.use_border = True
    sc.render.use_crop_to_border = True
    pegs_out = {}
    for colour, peg in peg_objs.items():
        for other in peg_objs.values():
            other.hide_render = other is not peg
        pegs_out[colour] = []
        for n, r, x, y in HOLES:
            peg.location = (x, y, THICK - PEG_SINK)
            bpy.context.view_layer.update()
            # sprite box: the peg's projected bounds, padded for its soft shadow
            corners = [peg.matrix_world @ Vector((cx, cy, cz)) for cx in (-0.008, 0.008)
                       for cy in (-0.008, 0.008) for cz in (0.0, 0.056 * TEE_SCALE)]
            pts = [px(sc, cam, c) for c in corners]
            pad_l, pad_r, pad_t, pad_b = 34, 34, 10, 40
            x0 = max(0, int(min(p[0] for p in pts)) - pad_l)
            x1 = min(SIZE, int(math.ceil(max(p[0] for p in pts))) + pad_r)
            y0 = max(0, int(min(p[1] for p in pts)) - pad_t)
            y1 = min(SIZE, int(math.ceil(max(p[1] for p in pts))) + pad_b)
            sc.render.border_min_x = x0 / SIZE
            sc.render.border_max_x = x1 / SIZE
            sc.render.border_min_y = 1 - y1 / SIZE
            sc.render.border_max_y = 1 - y0 / SIZE
            src = f'peg/img/{board_id}-peg-{colour}-{n:02d}.webp'
            render_to(os.path.join(REPO, src))
            clean_sprite(os.path.join(REPO, src))
            pegs_out[colour].append({'n': n, 'src': src, 'x': x0, 'y': y0, 'w': x1 - x0, 'h': y1 - y0})
    for ob in bpy.data.objects:
        if ob.type == 'MESH':
            ob.is_shadow_catcher = False
    sc.render.use_border = False
    sc.render.use_crop_to_border = False

    # 3) turntable: the full board (hole 1 empty), tabletop as shadow catcher
    pivot = bpy.data.objects.new('Pivot', None)
    bpy.context.collection.objects.link(pivot)
    for ob in list(bpy.data.objects):
        if ob.type == 'MESH' and ob is not ground and not ob.name.startswith('peg_'):
            ob.parent = pivot
    colours = list(peg_objs)
    copies = []
    for n, r, x, y in HOLES:
        if n == 1:
            continue
        src_peg = peg_objs[colours[(n + r) % len(colours)]]
        cp = src_peg.copy()
        cp.data = src_peg.data
        cp.location = (x, y, THICK - PEG_SINK)
        cp.hide_render = False
        bpy.context.collection.objects.link(cp)
        cp.parent = pivot
        copies.append(cp)
    for ob in peg_objs.values():
        ob.hide_render = True
    ground.hide_render = False
    ground.is_shadow_catcher = True
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = TURN_SIZE
    sc.cycles.samples = max(16, SAMPLES // 3)
    frames = []
    for f in range(TURN_FRAMES):
        pivot.rotation_euler = (0, 0, 2 * math.pi * f / TURN_FRAMES)
        bpy.context.view_layer.update()
        fp = os.path.join(IMG, f'_turn_{board_id}_{f:02d}.png')
        sc.render.image_settings.file_format = 'PNG'
        render_to(fp)
        frames.append(fp)
    sc.render.image_settings.file_format = 'WEBP'
    import numpy as np
    strip = bpy.data.images.new(f'{board_id}-turn', TURN_SIZE * TURN_FRAMES, TURN_SIZE, alpha=True)
    buf = np.zeros((TURN_SIZE, TURN_SIZE * TURN_FRAMES, 4), dtype=np.float32)
    for i, fp in enumerate(frames):
        im = bpy.data.images.load(fp)
        arr = np.empty(TURN_SIZE * TURN_SIZE * 4, dtype=np.float32)
        im.pixels.foreach_get(arr)
        buf[:, i * TURN_SIZE:(i + 1) * TURN_SIZE, :] = arr.reshape(TURN_SIZE, TURN_SIZE, 4)
        bpy.data.images.remove(im)
        os.remove(fp)
    strip.pixels.foreach_set(buf.ravel())
    strip.filepath_raw = os.path.join(IMG, f'{board_id}-turn.webp')
    strip.file_format = 'WEBP'
    strip.save()
    bpy.data.images.remove(strip)
    # back to the scene as built, then keep a .blend for hand tweaks
    pivot.rotation_euler = (0, 0, 0)
    sc.render.resolution_x = sc.render.resolution_y = SIZE
    sc.cycles.samples = SAMPLES
    save_blend(os.path.join(HERE, f'{board_id}.blend'))

    return {
        'name': cfg['name'],
        'image': f'peg/img/{board_id}-board.webp',
        'width': SIZE, 'height': SIZE,
        'holes': holes_out,
        'pegs': pegs_out,
        'turntable': {'src': f'peg/img/{board_id}-turn.webp', 'frames': TURN_FRAMES,
                      'frameWidth': TURN_SIZE, 'frameHeight': TURN_SIZE},
    }


def main():
    out_path = os.path.join(REPO, 'peg', 'boards.json')
    data = {'version': 1, 'boards': {}}
    if os.path.exists(out_path):
        try:
            data = json.load(open(out_path))
        except ValueError:
            pass
    for bid in (['cow', 'fox'] if not ONLY else [ONLY]):
        built = build(bid)
        if built is None:
            print(f'[pegs] {bid} board-only draft rendered')
            continue
        data['boards'][bid] = built
        with open(out_path, 'w') as f:
            json.dump(data, f, indent=1)
            f.write('\n')
        print(f'[pegs] {bid} done')


if '--scrub' in argv:
    if not bpy.data.filepath:
        raise SystemExit('--scrub cleans an open .blend: put the file before -P')
    save_blend(bpy.data.filepath)
else:
    main()
