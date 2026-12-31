"""Render one real landscape sky (volumetric clouds, hills, shore lights) at a time of day.
Run: blender -b -P blender/sky.py -- <night|blue|sunrise|day|smoke|water> <out> [width] [samples]
1 unit = 1 km. The picture covers 120 degrees across and -2..58 degrees up, equirectangular.
"""
import bpy, sys, math, random
import numpy as np
from mathutils import noise, Vector

a = sys.argv[sys.argv.index("--") + 1:]
KEY, OUT = a[0], a[1]
W = int(a[2]) if len(a) > 2 else 1024
SPP = int(a[3]) if len(a) > 3 else 24
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
random.seed(11)


def link(o):
    sc.collection.objects.link(o)
    return o


def new_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes.clear()
    return m, m.node_tree, m.node_tree.nodes.new("ShaderNodeOutputMaterial")


def math_node(nt, op, x, y=None, clamp=False):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation, n.use_clamp = op, clamp
    for i, v in enumerate((x, y)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            nt.links.new(v, n.inputs[i])
    return n.outputs[0]


def setup(w, h, samples):
    sc.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    try:
        p.compute_device_type = "OPTIX"
        p.get_devices()
        for d in p.devices:
            d.use = d.type == "OPTIX"
        sc.cycles.device = "GPU"
    except Exception as e:
        print("CPU fallback", e)
    sc.cycles.samples, sc.cycles.use_denoising = samples, True
    sc.cycles.adaptive_threshold = .02
    sc.cycles.volume_bounces, sc.cycles.max_bounces = 5, 8
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.view_settings.view_transform = "AgX"
    sc.render.image_settings.file_format = "WEBP"
    sc.render.image_settings.quality = 90
    sc.render.filepath = OUT


if KEY == "water":
    # A tileable patch of real ocean spectrum, stored as slopes
    bpy.ops.mesh.primitive_plane_add()
    o = bpy.context.object
    m = o.modifiers.new("o", "OCEAN")
    m.geometry_mode, m.resolution, m.spatial_size = "GENERATE", 16, 24
    m.viewport_resolution = 16
    m.wave_scale, m.wind_velocity, m.wave_scale_min, m.choppiness, m.time = .35, 4.0, .02, .6, 3
    me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    n = int(round(math.sqrt(len(me.vertices))))
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    order = np.lexsort((np.round(np.arange(len(co)) % n), np.arange(len(co)) // n))
    z = co[order, 2].reshape(n, n)[: n - 1, : n - 1]
    k = n - 1
    dx = (np.roll(z, -1, 1) - np.roll(z, 1, 1))
    dy = (np.roll(z, -1, 0) - np.roll(z, 1, 0))
    s = 3 * max(dx.std(), dy.std())
    px = np.ones((k, k, 4))
    px[..., 0], px[..., 1] = np.clip(dx / s * .5 + .5, 0, 1), np.clip(dy / s * .5 + .5, 0, 1)
    px[..., 2] = (z - z.min()) / (z.max() - z.min())
    im = bpy.data.images.new("w", k, k)
    im.colorspace_settings.name = "Non-Color"
    im.pixels[:] = px.ravel()
    im.filepath_raw, im.file_format = OUT, "PNG"
    im.save()
    print("WATER", n, float(z.std()))
    sys.exit()

if KEY == "smoke":
    setup(W, W, SPP)
    sc.view_settings.view_transform = "Standard"
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = "RGBA"
    bpy.ops.mesh.primitive_cube_add(size=2.4)
    m, nt, out = new_mat("s")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    no = nt.nodes.new("ShaderNodeTexNoise")
    no.inputs["Scale"].default_value, no.inputs["Detail"].default_value, no.inputs["Distortion"].default_value = 1.7, 9, .5
    nt.links.new(tc.outputs["Object"], no.inputs["Vector"])
    ln = nt.nodes.new("ShaderNodeVectorMath")
    ln.operation = "LENGTH"
    nt.links.new(tc.outputs["Object"], ln.inputs[0])
    fall = math_node(nt, "SUBTRACT", 1.05, ln.outputs["Value"], True)
    d = math_node(nt, "ADD", math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", no.outputs[0], .56), 3.2), fall)
    d = math_node(nt, "MULTIPLY", math_node(nt, "MULTIPLY", d, fall, True), 5)
    v = nt.nodes.new("ShaderNodeVolumePrincipled")
    v.inputs["Color"].default_value = (.95, .95, .95, 1)
    nt.links.new(d, v.inputs["Density"])
    nt.links.new(v.outputs[0], out.inputs["Volume"])
    bpy.context.object.data.materials.append(m)
    s = bpy.data.lights.new("s", "SUN")
    s.energy = 5
    link(bpy.data.objects.new("s", s)).rotation_euler = (.7, -.5, 0)
    wd = bpy.data.worlds.new("w")
    sc.world = wd
    wd.use_nodes = True
    next(n for n in wd.node_tree.nodes if n.type == "BACKGROUND").inputs[1].default_value = 3
    c = link(bpy.data.objects.new("c", bpy.data.cameras.new("c")))
    c.data.type, c.data.ortho_scale, c.location = "ORTHO", 2.4, (0, 0, 5)
    sc.camera = c
    bpy.ops.render.render(write_still=True)
    sys.exit()

#            elevation, azimuth (deg right of view), world strength, exposure, tint, shore lights
T = {
    "night":   (38, 150, .0011, 2.7, (.50, .66, 1.15), 1.0),
    "blue":    (-4, 9, 1.0, 1.9, (1, 1, 1), .5),
    "sunrise": (3.2, 11, 1.0, -1.3, (1, 1, 1), .0),
    "day":     (42, 118, 1.0, -3.0, (.93, .98, 1.08), .0),
}[KEY]
elev, az, strength, exposure, tint, lights = T
setup(W, W // 2, SPP)
sc.view_settings.exposure = exposure
sc.view_settings.look = 'AgX - Medium High Contrast' if KEY != 'day' else 'AgX - Punchy'

# --- sky
w = bpy.data.worlds.new("w")
sc.world = w
w.use_nodes = True
nt = w.node_tree
bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
sky = nt.nodes.new("ShaderNodeTexSky")
types = [e.identifier for e in sky.bl_rna.properties["sky_type"].enum_items]
sky.sky_type = next(t for t in ("MULTIPLE_SCATTERING", "NISHITA", "SINGLE_SCATTERING") if t in types)
sky.sun_elevation, sky.sun_rotation = math.radians(elev), math.radians(az)
sky.sun_disc = KEY != "blue"
sky.sun_size = math.radians(.9 if KEY == "sunrise" else .6)
for k, v in {"aerosol_density": 1.3 if KEY == "sunrise" else .35, "dust_density": 1.0}.items():
    if hasattr(sky, k):
        setattr(sky, k, v)
print("SKY", sky.sky_type, types)
mul = nt.nodes.new("ShaderNodeVectorMath")
mul.operation = "MULTIPLY"
mul.inputs[1].default_value = tint
nt.links.new(sky.outputs[0], mul.inputs[0])
bg.inputs[1].default_value = strength
nt.links.new(mul.outputs[0], bg.inputs[0])
if KEY in ("night", "blue"):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    total = None
    for scale, size, power in ((95, .10, 1.0), (190, .13, .5)):
        vo = nt.nodes.new("ShaderNodeTexVoronoi")
        vo.inputs["Scale"].default_value = scale
        nt.links.new(tc.outputs["Generated"], vo.inputs["Vector"])
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(vo.outputs["Color"], sep.inputs[0])
        bright = math_node(nt, "POWER", sep.outputs[0], 9)
        disc = math_node(nt, "SUBTRACT", 1, math_node(nt, "DIVIDE", vo.outputs["Distance"], size), True)
        s = math_node(nt, "MULTIPLY", math_node(nt, "MULTIPLY", bright, disc), power)
        total = s if total is None else math_node(nt, "ADD", total, s)
    st = nt.nodes.new("ShaderNodeBackground")
    st.inputs[0].default_value = (.85, .92, 1, 1)
    nt.links.new(math_node(nt, "MULTIPLY", total, 2.6 if KEY == "night" else .12), st.inputs[1])
    add = nt.nodes.new("ShaderNodeAddShader")
    nt.links.new(bg.outputs[0], add.inputs[0])
    nt.links.new(st.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], next(n for n in nt.nodes if n.type == "OUTPUT_WORLD").inputs[0])

# --- clouds: a slab of cumulus from 1.5 km up
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 34, 2.35))
box = bpy.context.object
box.scale = (130, 84, 1.7)
m, nt, out = new_mat("cloud")
g = nt.nodes.new("ShaderNodeNewGeometry")
sep = nt.nodes.new("ShaderNodeSeparateXYZ")
nt.links.new(g.outputs["Position"], sep.inputs[0])


def cloud_noise(scale, detail, rough, w_):
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.noise_dimensions = "4D"
    n.inputs["W"].default_value = w_
    n.inputs["Scale"].default_value, n.inputs["Detail"].default_value, n.inputs["Roughness"].default_value = scale, detail, rough
    nt.links.new(g.outputs["Position"], n.inputs["Vector"])
    return n.outputs[0]


h = math_node(nt, "DIVIDE", math_node(nt, "SUBTRACT", sep.outputs[2], 1.5), 1.7)       # 0 base, 1 top
cover = cloud_noise(.13, 2, .5, 3.1)
shape = cloud_noise(.62, 11, .6, 1.7)
base = math_node(nt, "ADD", math_node(nt, "MULTIPLY", cover, 1.1), math_node(nt, "MULTIPLY", shape, .9))
thr = math_node(nt, "ADD", 1.035, math_node(nt, "MULTIPLY", h, .30))
foot = math_node(nt, "MULTIPLY", h, 9, True)
d = math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", base, thr), 20, True)
d = math_node(nt, "MULTIPLY", math_node(nt, "MULTIPLY", d, foot), 11)
v = nt.nodes.new("ShaderNodeVolumeScatter")
v.inputs["Color"].default_value = (.985, .985, .985, 1)
v.inputs["Anisotropy"].default_value = .45
nt.links.new(d, v.inputs["Density"])
nt.links.new(v.outputs[0], out.inputs["Volume"])
box.data.materials.append(m)

# --- hills across the water, fading into the air with distance
NX, NY = 420, 90
vs, fs = [], []
for j in range(NY):
    y = 7 + j * .34
    for i in range(NX):
        x = (i / (NX - 1) - .5) * (30 + y * 3.4)
        p = Vector((x * .16, y * .16, 4.2))
        ridge = 1 - abs(noise.fractal(p, 1, 2.1, 7) * 1.5)
        rise = min(1, max(0, (y - 7.2) / 14)) ** 1.1
        z = max(-.02, (ridge ** 2 * 2.5 + noise.fractal(p * 5, 1, 2, 5) * .16) * rise + .10 * min(1, (y - 7) * 2.2) * (1 + noise.noise(p * 14)) - .02)
        vs.append((x, y, z))
for j in range(NY - 1):
    for i in range(NX - 1):
        q = j * NX + i
        fs.append((q, q + 1, q + NX + 1, q + NX))
me = bpy.data.meshes.new("hills")
me.from_pydata(vs, [], fs)
me.polygons.foreach_set("use_smooth", [True] * len(fs))
hills = link(bpy.data.objects.new("hills", me))
m, nt, out = new_mat("hill")
df = nt.nodes.new("ShaderNodeBsdfDiffuse")
n = nt.nodes.new("ShaderNodeTexNoise")
n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = 3.0, 10
tg = nt.nodes.new("ShaderNodeNewGeometry")
nt.links.new(tg.outputs["Position"], n.inputs["Vector"])
cr = nt.nodes.new("ShaderNodeValToRGB")
cr.color_ramp.elements[0].position, cr.color_ramp.elements[0].color = .38, (.018, .035, .014, 1)
cr.color_ramp.elements[1].position, cr.color_ramp.elements[1].color = .68, (.085, .10, .045, 1)
nt.links.new(n.outputs[0], cr.inputs[0])
nt.links.new(cr.outputs[0], df.inputs[0])
bp = nt.nodes.new("ShaderNodeBump")
bp.inputs["Strength"].default_value, bp.inputs["Distance"].default_value = .8, .06
n2 = nt.nodes.new("ShaderNodeTexNoise")
n2.inputs["Scale"].default_value, n2.inputs["Detail"].default_value = 14, 8
nt.links.new(tg.outputs["Position"], n2.inputs["Vector"])
nt.links.new(n2.outputs[0], bp.inputs["Height"])
nt.links.new(bp.outputs[0], df.inputs["Normal"])
cd = nt.nodes.new("ShaderNodeCameraData")
haze = math_node(nt, "SUBTRACT", 1, math_node(nt, "POWER", 2.718, math_node(nt, "DIVIDE", cd.outputs["View Distance"], -26)))
mx = nt.nodes.new("ShaderNodeMixShader")
nt.links.new(haze, mx.inputs[0])
nt.links.new(df.outputs[0], mx.inputs[1])
nt.links.new(nt.nodes.new("ShaderNodeBsdfTransparent").outputs[0], mx.inputs[2])
nt.links.new(mx.outputs[0], out.inputs[0])
me.materials.append(m)

if lights:
    cols = [(1, .55, .2), (1, .7, .38), (1, .83, .6), (.75, .88, 1)]
    k = 2 ** -exposure
    for c in cols:
        vs, fs = [], []
        for _ in range(230):
            x = random.gauss(random.choice([-7, -2.5, 3.5, 9]), 1.9)
            y = 7.1 + abs(random.gauss(0, .55))
            s, z = random.uniform(.0028, .0062), .012 + (y - 7) * .05 + random.random() ** 3 * .07
            b = len(vs)
            vs += [(x - s, y, z - s), (x + s, y, z - s), (x + s, y, z + s), (x - s, y, z + s)]
            fs.append((b, b + 1, b + 2, b + 3))
        lm = bpy.data.meshes.new("l")
        lm.from_pydata(vs, [], fs)
        lo = link(bpy.data.objects.new("l", lm))
        lo.visible_shadow = lo.visible_diffuse = lo.visible_volume_scatter = False
        m, nt, out = new_mat("l")
        e = nt.nodes.new("ShaderNodeEmission")
        e.inputs[0].default_value, e.inputs[1].default_value = (*c, 1), 5 * k * lights
        nt.links.new(e.outputs[0], out.inputs[0])
        lm.materials.append(m)

cam = link(bpy.data.objects.new("c", bpy.data.cameras.new("c")))
cam.location, cam.rotation_euler = (0, 0, .012), (math.pi / 2, 0, 0)
cd = cam.data
cd.type = "PANO"
tgt = cd if hasattr(cd, "panorama_type") else cd.cycles
tgt.panorama_type = "EQUIRECTANGULAR"
tgt.longitude_min, tgt.longitude_max = math.radians(-60), math.radians(60)
tgt.latitude_min, tgt.latitude_max = math.radians(-2), math.radians(58)
cd.clip_end = 1000
sc.camera = cam
bpy.ops.render.render(write_still=True)
print("DONE", KEY)
