"""Inflate 2 / 0 / 2 / 7 foil balloons with a cloth pressure sim and export a GLB.
Run: blender -b -P blender/balloons.py -- <font.ttf> <out.glb> <preview.png>
"""
import bpy, sys, math

font_path, out_glb, out_png = sys.argv[sys.argv.index("--") + 1:][:3]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
font = bpy.data.fonts.load(font_path)
FRAMES = 45
SPACING = 1.12


def activate(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def apply_all(o):
    activate(o)
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def balloon(char, name, x):
    cu = bpy.data.curves.new(name, "FONT")
    cu.body, cu.font, cu.size = char, font, 2.0
    cu.align_x = "CENTER"
    cu.extrude = 0.045
    cu.resolution_u = 24
    o = bpy.data.objects.new(name, cu)
    scene.collection.objects.link(o)
    activate(o)
    bpy.ops.object.convert(target="MESH")
    o = bpy.context.object
    r = o.modifiers.new("r", "REMESH")
    r.mode, r.voxel_size = "VOXEL", 0.021
    apply_all(o)
    bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")
    o.location = (0, 0, 0)

    c = o.modifiers.new("cloth", "CLOTH")
    s = c.settings
    s.quality = 10
    s.mass = 0.15
    s.tension_stiffness = s.compression_stiffness = 60
    s.shear_stiffness = 30
    s.bending_stiffness = 0.05
    s.use_pressure = True
    s.uniform_pressure_force = 9
    s.effector_weights.gravity = 0
    s.air_damping = 4
    c.collision_settings.use_collision = False
    c.point_cache.frame_end = FRAMES
    for f in range(1, FRAMES + 1):
        scene.frame_set(f)
    apply_all(o)

    sm = o.modifiers.new("s", "SMOOTH")
    sm.factor, sm.iterations = 0.5, 2
    d = o.modifiers.new("d", "DECIMATE")
    d.ratio = min(1, 14000 / (len(o.data.polygons) * 2))
    apply_all(o)
    bpy.ops.object.shade_smooth()
    bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")
    o.location = (x, 0, 0)
    o.name = name
    print("BALLOON", name, len(o.data.vertices), len(o.data.polygons), tuple(round(v, 2) for v in o.dimensions))
    return o


cols = [(1, .1, .3), (1, .5, .05), (.05, .7, .7), (.6, .45, 1)]
objs = []
for i, ch in enumerate("2027"):
    scene.frame_set(1)
    o = balloon(ch, f"b{i}", (i - 1.5) * SPACING)
    m = bpy.data.materials.new(f"m{i}")
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*cols[i], 1)
    b.inputs["Metallic"].default_value = 1
    b.inputs["Roughness"].default_value = 0.12
    o.data.materials.clear()
    o.data.materials.append(m)
    objs.append(o)

bpy.ops.object.select_all(action="DESELECT")
for o in objs:
    o.select_set(True)
# Text lies in XY facing +Z, which is already three.js' convention, so no axis swap.
bpy.ops.export_scene.gltf(filepath=out_glb, use_selection=True, export_yup=False,
                          export_materials="NONE", export_texcoords=False, export_apply=True)

# Preview render
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.location = (0, 0, 9)
scene.collection.objects.link(cam)
scene.camera = cam
for loc, e, sz in [((-4, 4, 5), 500, 3), ((5, 1, 4), 300, 2), ((0, -5, 3), 150, 4)]:
    l = bpy.data.lights.new("a", "AREA")
    l.energy, l.size = e, sz
    lo = bpy.data.objects.new("a", l)
    lo.location = loc
    scene.collection.objects.link(lo)
    from mathutils import Vector
    lo.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
w = bpy.data.worlds.new("w")
scene.world = w
w.use_nodes = True
bg = next((n for n in w.node_tree.nodes if n.type == "BACKGROUND"), None)
if bg:
    bg.inputs[0].default_value = (.12, .1, .3, 1)
scene.render.engine = "CYCLES"
scene.cycles.samples = 48
scene.render.resolution_x, scene.render.resolution_y = 1400, 700
scene.render.filepath = out_png
bpy.ops.render.render(write_still=True)
