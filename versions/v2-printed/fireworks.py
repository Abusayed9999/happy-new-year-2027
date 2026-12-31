"""Model six paper fireworks and a match, render each as a cut-out with its own shadow.
Run: blender -b -P blender/fireworks.py -- <labelDir> <outDir> [samples]
Every item is shot by the same camera at the same scale, so they sit together on the page.
"""
import bpy, sys, math, json, random
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

args = sys.argv[sys.argv.index("--") + 1:]
LAB, OUT = args[0], args[1]
SAMPLES = int(args[2]) if len(args) > 2 else 96
PPU = 330            # pixels per Blender unit
HEIGHT = 2.75        # units of picture height
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def mat(name, color=(1, 1, 1), img=None, rough=.62, bump=.12):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Roughness"].default_value = rough
    b.inputs["Base Color"].default_value = (*color, 1)
    if img:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(f"{LAB}/{img}.png")
        nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 26
    n.inputs["Detail"].default_value = 6
    bp = nt.nodes.new("ShaderNodeBump")
    bp.inputs["Strength"].default_value = bump
    bp.inputs["Distance"].default_value = .03
    nt.links.new(n.outputs[0], bp.inputs["Height"])
    nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


def lin(h):
    f = lambda c: c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    return tuple(f(int(h[i:i + 2], 16) / 255) for i in (1, 3, 5))


KRAFT, WOOD = mat("kraft", lin("#c4955a"), bump=.3), mat("wood", lin("#dcb47c"), bump=.35)
RED, BLUE, YEL = mat("red", lin("#ee3124")), mat("blue", lin("#1b3fae")), mat("yel", lin("#ffcb05"))
TWINE, CLAY = mat("twine", lin("#efe3c8"), bump=.5), mat("clay", lin("#8d8478"), bump=.5)
HEAD = mat("head", lin("#c4201a"), rough=.8, bump=.6)


def link(o):
    sc.collection.objects.link(o)
    return o


def lathe(prof, m, seg=96, wob=.0):
    """prof: [(radius, z, v)]. u = .5 faces the camera (-Y)."""
    vs, fs, uv = [], [], []
    for r, z, v in prof:
        for i in range(seg + 1):
            a = i / seg * 2 * math.pi
            k = 1 + wob * math.sin(a * 3 + z * 4)
            vs.append((-math.sin(a) * r * k, math.cos(a) * r * k, z))
            uv.append((i / seg, v))
    n = seg + 1
    for j in range(len(prof) - 1):
        for i in range(seg):
            fs.append((j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i))
    me = bpy.data.meshes.new("l")
    me.from_pydata(vs, [], fs)
    lay = me.uv_layers.new()
    for l in me.loops:
        lay.data[l.index].uv = uv[l.vertex_index]
    me.polygons.foreach_set("use_smooth", [True] * len(fs))
    o = link(bpy.data.objects.new("l", me))
    o.data.materials.append(m)
    s = o.modifiers.new("e", "EDGE_SPLIT")
    s.split_angle = math.radians(35)
    return o


def tube(pts, r, m, cyc=False):
    cu = bpy.data.curves.new("t", "CURVE")
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution, cu.use_fill_caps = "3D", r, 6, True
    sp = cu.splines.new("POLY")
    sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts):
        p.co = (*q, 1)
    sp.use_cyclic_u, sp.use_smooth = cyc, True
    o = link(bpy.data.objects.new("t", cu))
    cu.materials.append(m)
    return o


def box(size, loc, m, bev=.01):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, scale=True)
    b = o.modifiers.new("b", "BEVEL")
    b.width, b.segments = bev, 3
    o.data.materials.append(m)
    return o


def ring(r, z, m=TWINE, th=.014, n=3):
    for i in range(n):
        tube([(math.cos(a / 48 * 6.2832) * (r + th * .6), math.sin(a / 48 * 6.2832) * (r + th * .6), z + (i - n / 2) * th * 1.9) for a in range(48)], th, m, True)


def rocket():
    z = .98
    stick = box((.055, .055, 1.85), (0, .2, .94), WOOD, .006)
    r, h = .235, 1.0
    lathe([(0, z, 0), (r * .8, z, 0), (r, z, 0), (r, z + h, 1), (0, z + h, 1)], mat("rk", img="rocket"))
    lathe([(0, z + h - .02, 0), (r + .055, z + h - .02, 0), (0, z + h + .4, 1)], RED)
    ring(r, z + .08); ring(r, z + h - .1)
    lathe([(.0, z - .01, 0), (r * .6, z - .012, 0), (r * .6, z - .05, 1), (0, z - .05, 1)], CLAY)
    # a lump of clay to stand it in
    lathe([(.26, 0, 0), (.25, .06, .4), (.17, .13, .7), (.06, .16, 1), (0, .16, 1)], CLAY, wob=.07).location = (0, .2, 0)
    return (0.02, -.05, z - .05)


def cone():
    h, r = 1.35, .52
    lathe([(0, .05, 0), (r, .05, 0), (r * .5, .05 + h * .5, .5), (.05, h, 1), (0, h, 1)], mat("cn", img="cone"))
    lathe([(0, 0, 0), (r + .1, 0, 0), (r + .1, .05, 1), (0, .05, 1)], RED)
    return (0, 0, h)


def candle():
    h, r = 1.95, .2
    lathe([(0, 0, 0), (r, 0, 0), (r, h, 1), (r - .035, h, 1), (r - .035, h - .06, 1), (0, h - .06, 1)], mat("cd", img="candle"))
    ring(r, h - .16); ring(r, .16)
    lathe([(r + .16, 0, 0), (r + .13, .06, .5), (r, .12, 1)], CLAY, wob=.06)
    return (0, 0, h - .05)


def pack():
    w, h, d = 1.2, .86, .42
    b = box((w, d, h), (0, 0, h / 2), GRN, .02)
    # printed face, a sheet pasted on the front
    me = bpy.data.meshes.new("f")
    y = -d / 2 - .004
    me.from_pydata([(-w / 2 + .012, y, .012), (w / 2 - .012, y, .012), (w / 2 - .012, y, h - .012), (-w / 2 + .012, y, h - .012)], [], [(0, 1, 2, 3)])
    lay = me.uv_layers.new()
    for i, c in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        lay.data[i].uv = c
    link(bpy.data.objects.new("f", me)).data.materials.append(mat("pk", img="pack"))
    for i in range(9):
        for j in range(2):
            x, yy = -w / 2 + .085 + i * .129, -.09 + j * .17
            t = lathe([(.054, 0, 0), (.054, .22, 1), (.03, .225, 1), (0, .2, 1)], RED, 24)
            t.location, t.rotation_euler = (x, yy, h - .04), (random.uniform(-.06, .06), random.uniform(-.08, .08), 0)
            tube([(x, yy, h + .16), (x + .01, yy - .02, h + .26), (x + .05, -.02, h + .3)], .009, TWINE)
    tube([(-w / 2 + .05 + i * .02, -.02 + .02 * math.sin(i * 1.3), h + .3 + .015 * math.cos(i * 1.3)) for i in range(int((w - .02) / .02))], .02, TWINE)
    return (w / 2 - .06, -.02, h + .3)


def wheel():
    cz = 1.25
    box((.13, .1, 1.72), (0, .2, .86), WOOD, .008)
    box((.62, .3, .09), (0, .2, .045), WOOD, .008)
    pts = []
    for i in range(420):
        a = i / 420 * 2 * math.pi * 3
        rr = .37 + .115 * i / 140
        pts.append((math.cos(a) * rr, 0, cz + math.sin(a) * rr))
    n = 420 // 21
    for k in range(21):
        tube(pts[k * n:(k + 1) * n + 1], .055, [RED, YEL, BLUE][k % 3])
    o = lathe([(.33, 0, 0), (0, 0, 0)], KRAFT)
    me = o.data
    lay = me.uv_layers[0]
    for l in me.loops:
        v = me.vertices[l.vertex_index].co
        lay.data[l.index].uv = (.5 + v.x / .66, .5 + v.y / .66)
    me.materials.clear()
    me.materials.append(mat("wh", img="wheel"))
    o.rotation_euler, o.location = (math.pi / 2, 0, 0), (0, -.05, cz)
    lathe([(.0, 0, 0), (.04, 0, 0), (.045, .02, 1), (0, .035, 1)], CLAY, 24).matrix_world = o.matrix_world
    e = pts[-1]
    return (e[0], e[1] - .02, e[2])


def shell():
    r, cz = .62, .66
    N = 40
    lathe([(r * math.sin(i / N * math.pi), cz - r * math.cos(i / N * math.pi), i / N) for i in range(N + 1)], mat("sh", img="shell", bump=.25))
    tube([(math.cos(a / 24 * 6.2832) * .1, math.sin(a / 24 * 6.2832) * .03, cz + r + .1 + math.sin(a / 24 * 6.2832) * .1) for a in range(24)], .022, TWINE, True)
    lathe([(.27, 0, 0), (.24, .1, 1), (.2, .1, 1)], KRAFT)
    return (0, 0, cz + r + .18)


def match():
    box((.05, .05, 1.5), (0, 0, .75), WOOD, .006)
    N = 14
    lathe([(.055 * math.sin(i / N * math.pi) ** .8, 1.5 - .1 * math.cos(i / N * math.pi), i / N) for i in range(N + 1)], HEAD, 32)
    return (0, 0, 1.6)


GRN = mat("grn", lin("#00915a"))

# Hard afternoon sun from the upper left, so shadows are crisp like the print
sun = bpy.data.lights.new("s", "SUN")
sun.energy, sun.angle = 3.1, math.radians(1.2)
so = link(bpy.data.objects.new("s", sun))
so.rotation_euler = Vector((.24, .42, -1.1)).to_track_quat("-Z", "Y").to_euler()
w = bpy.data.worlds.new("w")
sc.world = w
w.use_nodes = True
bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs[0].default_value, bg.inputs[1].default_value = (1, .97, .95, 1), .75

cam = link(bpy.data.objects.new("c", bpy.data.cameras.new("c")))
cam.data.type = "ORTHO"
sc.camera = cam
tilt = math.radians(9)
target = Vector((0, 0, HEIGHT / 2 - .22))
cam.location = target + Vector((0, -math.cos(tilt), math.sin(tilt))) * 10
cam.rotation_euler = (math.pi / 2 - tilt, 0, 0)

bpy.ops.mesh.primitive_plane_add(size=20)
floor = bpy.context.object
floor.is_shadow_catcher = True
keep = set(sc.objects)

sc.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    sc.cycles.device = "GPU"
except Exception as e:
    print("GPU unavailable, using CPU:", e)
sc.cycles.samples, sc.cycles.use_denoising = SAMPLES, True
sc.render.use_persistent_data = True
sc.render.film_transparent = True
sc.view_settings.view_transform = "Standard"
sc.render.image_settings.file_format = "WEBP"
sc.render.image_settings.color_mode = "RGBA"
sc.render.image_settings.quality = 88

meta = {}
for name, fn, wid in [("rocket", rocket, 1.0), ("wheel", wheel, 1.7), ("cone", cone, 1.5), ("candle", candle, 1.0), ("pack", pack, 1.65), ("shell", shell, 1.65), ("match", match, .5)]:
    floor.hide_render = name == "match"
    tip = Vector(fn())
    sc.render.resolution_x, sc.render.resolution_y = int(wid * PPU), int(HEIGHT * PPU)
    cam.data.ortho_scale = max(wid, HEIGHT)
    bpy.context.view_layer.update()
    p = world_to_camera_view(sc, cam, tip)
    meta[name] = {"w": wid, "fx": round(p.x, 4), "fy": round(1 - p.y, 4)}
    sc.render.filepath = f"{OUT}/{name}.webp"
    bpy.ops.render.render(write_still=True)
    for o in [o for o in sc.objects if o not in keep]:
        bpy.data.objects.remove(o)
json.dump({"height": HEIGHT, "items": meta}, open(f"{OUT}/fireworks.json", "w"), indent=1)
print("META", json.dumps(meta))
