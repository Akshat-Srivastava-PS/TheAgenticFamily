"""Procedural Blender builder for The Agentic Family mini-series.
Usage: blender -b --python build_episode.py -- episodes/ep01.json output/ep01_frames
Builds the living-room set + Viv/Bob/Mike from primitives, keyframes eased
animation from the episode JSON, renders a PNG sequence with Eevee."""
import bpy, json, math, os, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
EP_PATH, OUT_DIR = argv[0], argv[1]
ep = json.load(open(EP_PATH))
FPS = ep.get("fps", 12)
RES = ep.get("resolution", [1280, 720])
os.makedirs(OUT_DIR, exist_ok=True)

# ---------- clean scene ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
ENGINE = os.environ.get("RENDER_ENGINE", "eevee").lower()
if ENGINE == "cycles":
    # Efficient Cycles: adaptive sampling + OIDN denoise, clamped paths,
    # limited bounces, persistent data. Realism without runaway render time.
    scene.render.engine = "CYCLES"
    cy = scene.cycles
    cy.device = "CPU"
    cy.samples = int(os.environ.get("RENDER_SAMPLES", "128"))
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = float(os.environ.get("NOISE_THRESHOLD", "0.05"))
    cy.use_denoising = True
    cy.denoiser = "OPENIMAGEDENOISE"
    cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    cy.max_bounces = 6
    cy.diffuse_bounces = 3
    cy.glossy_bounces = 3
    cy.transmission_bounces = 2
    cy.volume_bounces = 0
    cy.transparent_max_bounces = 4
    cy.sample_clamp_indirect = 3.0
    cy.caustics_reflective = False
    cy.caustics_refractive = False
    cy.use_fast_gi = True
    cy.ao_bounces_render = 1
    scene.render.use_persistent_data = True
elif ENGINE == "workbench":
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.show_cavity = True
    scene.display.shading.show_shadows = True
else:
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.eevee.taa_render_samples = int(os.environ.get("RENDER_SAMPLES", "8"))
    scene.eevee.use_raytracing = False
    scene.eevee.shadow_ray_count = 1
    scene.eevee.shadow_step_count = 6
scene.render.resolution_x, scene.render.resolution_y = RES
scene.render.resolution_percentage = int(os.environ.get("RES_PERCENT", "100"))
scene.render.fps = FPS
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = 0.15
world = bpy.data.worlds.new("World"); scene.world = world
world.use_nodes = True
# HDRI-style ambience: warm gradient world (sky-ish top, warm bounce bottom)
wnt = world.node_tree
bg = wnt.nodes["Background"]
bg.inputs[1].default_value = 0.5
texcoord = wnt.nodes.new("ShaderNodeTexCoord")
grad = wnt.nodes.new("ShaderNodeTexGradient"); grad.gradient_type = "LINEAR"
ramp = wnt.nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].color = (0.98, 0.82, 0.62, 1)   # warm floor bounce
ramp.color_ramp.elements[1].color = (0.75, 0.85, 0.98, 1)   # soft daylight
wnt.links.new(texcoord.outputs["Generated"], grad.inputs["Vector"])
wnt.links.new(grad.outputs["Color"], ramp.inputs["Fac"])
wnt.links.new(ramp.outputs["Color"], bg.inputs["Color"])

# ---------- helpers ----------
MATS = {}
def mat(name, rgb, rough=0.85, emit=None, emit_strength=1.0):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = rough
    # Procedural micro-detail: noise-driven bump + roughness variation so
    # fabric/wood/skin catch light like real surfaces, not flat plastic.
    texcoord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 28.0 if "skin" in name else 14.0
    noise.inputs["Detail"].default_value = 4.0
    noise.inputs["Roughness"].default_value = 0.75
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.12 if "skin" in name else 0.22
    bump.inputs["Distance"].default_value = 0.012
    nt.links.new(texcoord.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    ramp = nt.nodes.new("ShaderNodeMapRange")
    ramp.inputs["From Min"].default_value = 0.0
    ramp.inputs["From Max"].default_value = 1.0
    ramp.inputs["To Min"].default_value = max(0.05, rough - 0.18)
    ramp.inputs["To Max"].default_value = min(1.0, rough + 0.12)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Value"])
    nt.links.new(ramp.outputs["Result"], bsdf.inputs["Roughness"])
    if "skin" in name:  # subsurface scattering for believable skin
        bsdf.inputs["Subsurface Weight"].default_value = 0.45
        bsdf.inputs["Subsurface Radius"].default_value = (0.9, 0.45, 0.3)
        bsdf.inputs["Subsurface Scale"].default_value = 0.02
        bsdf.inputs["Specular IOR Level"].default_value = 0.35
    if "hair" in name:
        bsdf.inputs["Specular IOR Level"].default_value = 0.6
        bsdf.inputs["Sheen Weight"].default_value = 0.4
    if emit:
        bsdf.inputs["Emission Color"].default_value = (*emit, 1)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    MATS[name] = m; return m

def finish(obj, material, bevel=0.0, smooth=True):
    if material: obj.data.materials.append(material)
    if smooth:
        for p in obj.data.polygons: p.use_smooth = True
    if bevel > 0:
        mod = obj.modifiers.new("bev", "BEVEL"); mod.width = bevel; mod.segments = 3
    return obj

def box(name, loc, scale, material, bevel=0.02, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.dimensions = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, material, bevel, smooth=False)

def sphere(name, loc, scale, material):
    bpy.ops.mesh.primitive_uv_sphere_add(location=loc, segments=32, ring_count=16)
    o = bpy.context.object; o.name = name; o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, material)

def cyl(name, loc, radius, depth, material, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(location=loc, radius=radius, depth=depth,
                                        vertices=24, rotation=rot)
    o = bpy.context.object; o.name = name
    return finish(o, material)

def cone(name, loc, r1, r2, depth, material):
    bpy.ops.mesh.primitive_cone_add(location=loc, radius1=r1, radius2=r2,
                                    depth=depth, vertices=32)
    o = bpy.context.object; o.name = name
    return finish(o, material)

def torus(name, loc, major, minor, material, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(location=loc, major_radius=major,
                                     minor_radius=minor, major_segments=24,
                                     minor_segments=10, rotation=rot)
    o = bpy.context.object; o.name = name
    return finish(o, material)

def empty(name, loc=(0, 0, 0), parent=None):
    o = bpy.data.objects.new(name, None); o.location = loc
    scene.collection.objects.link(o)
    if parent:
        from mathutils import Matrix
        o.parent = parent
        o.matrix_parent_inverse = Matrix.Identity(4)
    return o

def parent(obj, par):
    # parts are authored in parent-local coordinates: identity inverse
    from mathutils import Matrix
    obj.parent = par
    obj.matrix_parent_inverse = Matrix.Identity(4)

# palette
CREAM = mat("cream", (0.96, 0.90, 0.80))
WALL_SIDE = mat("wall_side", (0.93, 0.84, 0.72))
WALNUT = mat("walnut", (0.42, 0.28, 0.18), 0.7)
WOOD_L = mat("wood_l", (0.72, 0.52, 0.34), 0.75)
WOOD_D = mat("wood_d", (0.62, 0.43, 0.27), 0.75)
TEAL = mat("teal", (0.10, 0.48, 0.47), 0.9)
TEAL_D = mat("teal_d", (0.07, 0.38, 0.38), 0.9)
MUSTARD = mat("mustard", (0.90, 0.65, 0.20), 0.9)
CORAL = mat("coral", (0.94, 0.45, 0.35), 0.9)
TERRA = mat("terracotta", (0.78, 0.42, 0.28), 0.9)
SKIN = mat("skin", (0.96, 0.76, 0.60), 0.65)
SKIN_M = mat("skin_m", (0.93, 0.70, 0.53), 0.65)
HAIR = mat("hair", (0.07, 0.045, 0.035), 0.6)
WHITE = mat("white", (0.98, 0.97, 0.94), 0.8)
BLACK = mat("black", (0.08, 0.08, 0.09), 0.5)
GREEN = mat("green", (0.30, 0.55, 0.32), 0.9)
GLASS = mat("glass", (0.85, 0.92, 0.98), 0.2, emit=(0.75, 0.85, 0.95), emit_strength=0.35)
LAMP_GLOW = mat("lamp_glow", (1.0, 0.85, 0.55), 0.5, emit=(1.0, 0.78, 0.45), emit_strength=2.2)
BOOK_COLORS = [CORAL, TEAL, MUSTARD, TERRA, GREEN, mat("plum", (0.45, 0.30, 0.50), 0.9),
               mat("sky", (0.40, 0.62, 0.85), 0.9)]

# ---------- set: cozy living room ----------
# floor planks
for i in range(14):
    box(f"plank{i}", (-4.55 + i * 0.7, 0.6, -0.05), (0.68, 7.4, 0.1),
        WOOD_L if i % 2 else WOOD_D, bevel=0.005)
box("back_wall", (0, 2.6, 2.0), (10.4, 0.2, 4.4), CREAM, bevel=0.01)
box("left_wall", (-4.4, 0.4, 2.0), (0.2, 4.6, 4.4), WALL_SIDE, bevel=0.01)
box("baseboard", (0, 2.48, 0.09), (10.4, 0.06, 0.18), WHITE, bevel=0.01)
# rug
cyl("rug", (0, -0.2, 0.015), 1.9, 0.03, TERRA)
cyl("rug_inner", (0, -0.2, 0.032), 1.45, 0.012, mat("rug_cream", (0.94, 0.86, 0.72), 0.95))
# window (back wall, left) with daylight pane + curtains
box("win_frame", (-2.9, 2.47, 2.15), (1.7, 0.1, 2.0), WHITE, bevel=0.02)
box("win_glass", (-2.9, 2.50, 2.15), (1.5, 0.05, 1.8), GLASS, bevel=0.005)
box("win_mull_v", (-2.9, 2.44, 2.15), (0.06, 0.06, 1.8), WHITE, bevel=0.01)
box("win_mull_h", (-2.9, 2.44, 2.15), (1.5, 0.06, 0.06), WHITE, bevel=0.01)
for sx in (-1, 1):
    for j in range(3):
        cyl(f"curtain{sx}_{j}", (-2.9 + sx * (0.78 + j * 0.07), 2.38, 2.1),
            0.055, 2.15, TEAL_D)
cyl("curtain_rod", (-2.9, 2.36, 3.22), 0.03, 2.1, WALNUT, rot=(0, math.radians(90), 0))
# sofa (right-center back)
sofa = empty("sofa", (1.55, 1.85, 0))
for nm, loc, sc, m in [
    ("sofa_base", (0, 0, 0.42), (2.5, 0.95, 0.55), TEAL),
    ("sofa_back", (0, 0.42, 0.95), (2.5, 0.28, 0.85), TEAL),
    ("sofa_arm_l", (-1.28, 0, 0.72), (0.3, 0.95, 0.75), TEAL_D),
    ("sofa_arm_r", (1.28, 0, 0.72), (0.3, 0.95, 0.75), TEAL_D),
    ("cushion1", (-0.6, -0.05, 0.72), (1.05, 0.8, 0.22), TEAL_D),
    ("cushion2", (0.6, -0.05, 0.72), (1.05, 0.8, 0.22), TEAL_D),
    ("pillow1", (-0.95, 0.28, 0.95), (0.45, 0.18, 0.45), MUSTARD),
    ("pillow2", (0.95, 0.28, 0.95), (0.45, 0.18, 0.45), CORAL),
]:
    parent(box(nm, loc, sc, m, bevel=0.09), sofa)
# coffee table + book + mug
box("table_top", (0.35, 0.95, 0.42), (1.5, 0.7, 0.07), WALNUT, bevel=0.03)
for dx, dy in [(-0.65, -0.27), (0.65, -0.27), (-0.65, 0.27), (0.65, 0.27)]:
    cyl("table_leg", (0.35 + dx, 0.95 + dy, 0.2), 0.035, 0.4, WALNUT)
box("table_book", (0.05, 0.9, 0.49), (0.42, 0.3, 0.05), CORAL, bevel=0.015,
    rot=(0, 0, math.radians(18)))
cyl("mug", (0.75, 1.05, 0.52), 0.06, 0.12, MUSTARD)
# bookshelf (right wall area)
shelf = empty("shelf", (3.55, 2.25, 0))
parent(box("shelf_frame", (0, 0, 1.15), (1.15, 0.34, 2.3), WALNUT, bevel=0.02), shelf)
import random
random.seed(7)
for lvl in range(4):
    z = 0.32 + lvl * 0.55
    parent(box(f"shelf_board{lvl}", (0, -0.06, z), (1.02, 0.3, 0.045), WOOD_L, bevel=0.01), shelf)
    x = -0.44
    while x < 0.38:
        w = random.uniform(0.05, 0.09); h = random.uniform(0.3, 0.42)
        parent(box("book", (x + w / 2, -0.08, z + 0.025 + h / 2), (w, 0.2, h),
                   random.choice(BOOK_COLORS), bevel=0.008), shelf)
        x += w + 0.012
# floor lamp (left)
cyl("lamp_base", (-3.7, 1.5, 0.04), 0.22, 0.07, WALNUT)
cyl("lamp_pole", (-3.7, 1.5, 0.95), 0.03, 1.8, WALNUT)
cone("lamp_shade", (-3.7, 1.5, 1.98), 0.34, 0.24, 0.42, LAMP_GLOW)
# plant (right corner)
cyl("pot", (3.3, 0.9, 0.28), 0.3, 0.55, TERRA)
for i in range(7):
    a = i / 7 * math.tau
    sphere(f"leaf{i}", (3.3 + math.cos(a) * 0.28, 0.9 + math.sin(a) * 0.28,
                        0.95 + (i % 3) * 0.22), (0.16, 0.07, 0.34), GREEN)
sphere("plant_top", (3.3, 0.9, 1.35), (0.34, 0.34, 0.4), GREEN)
# picture frames (back wall center)
for i, (fx, fz, fw, fh, inner) in enumerate([
        (-0.7, 2.5, 0.85, 0.65, mat("art1", (0.55, 0.75, 0.80), 0.9)),
        (0.35, 2.62, 0.6, 0.8, mat("art2", (0.95, 0.80, 0.55), 0.9)),
        (1.25, 2.45, 0.7, 0.55, mat("art3", (0.85, 0.60, 0.55), 0.9))]):
    box(f"frame{i}", (fx, 2.47, fz), (fw, 0.06, fh), WALNUT, bevel=0.015)
    box(f"art{i}", (fx, 2.43, fz), (fw - 0.12, 0.03, fh - 0.12), inner, bevel=0.005)
sphere("art_sun", (-0.85, 2.40, 2.62), (0.13, 0.03, 0.13), MUSTARD)
# toy blocks near rug
for i, (bx, by, bm, rz) in enumerate([(-1.9, -0.9, CORAL, 15), (-1.62, -0.85, TEAL, -10),
                                      (-1.78, -0.88, MUSTARD, 30)]):
    box(f"block{i}", (bx, by, 0.11 + (0.22 if i == 2 else 0)), (0.22, 0.22, 0.22),
        bm, bevel=0.03, rot=(0, 0, math.radians(rz)))
# small side table + plant sprig left of sofa
cyl("side_table", (-0.35, 1.9, 0.55), 0.34, 0.06, WALNUT)
cyl("side_leg", (-0.35, 1.9, 0.27), 0.04, 0.54, WALNUT)
cyl("vase", (-0.35, 1.9, 0.72), 0.09, 0.28, TEAL)
sphere("sprig", (-0.35, 1.9, 1.0), (0.16, 0.16, 0.2), GREEN)

# ---------- lights ----------
def light(name, typ, loc, energy, color, rot=(0, 0, 0), angle=None):
    d = bpy.data.lights.new(name, typ); d.energy = energy; d.color = color
    if angle: d.angle = angle
    # Only sun + window area cast shadows; point-light shadow cube maps are
    # very expensive in software GL and barely visible in this set.
    d.use_shadow = typ in ("SUN", "AREA") and os.environ.get("NO_SHADOW") != "1"
    o = bpy.data.objects.new(name, d); o.location = loc; o.rotation_euler = rot
    scene.collection.objects.link(o); return o

evening = ep.get("mood") == "evening"
light("sun", "SUN", (-2.9, 1.0, 3.2), 2.2 if evening else 4.2, (1.0, 0.88, 0.72),
      rot=(math.radians(58), 0, math.radians(-28)), angle=0.35)
light("lamp_light", "POINT", (-3.7, 1.2, 1.95), 26 if evening else 10, (1.0, 0.8, 0.55))
light("fill", "POINT", (0.5, -3.5, 2.6), 14, (1.0, 0.94, 0.86))
light("rim", "POINT", (3.2, 2.2, 2.8), 8, (0.85, 0.9, 1.0))
# Big soft window area light: realistic interior daylight with soft shadows
win = light("window_area", "AREA", (-2.9, 2.2, 2.15), 55 if evening else 130,
            (1.0, 0.9, 0.76), rot=(math.radians(90), 0, math.radians(18)))
win.data.shape = "RECTANGLE"; win.data.size = 1.5; win.data.size_y = 1.8

# ---------- characters ----------
def make_character(name, height, body_mat, skin_mat, hair_style, accent_mat):
    root = empty(name)
    s = height / 1.7  # scale factor vs adult
    body = empty(name + "_body", (0, 0, 0), root)
    if name == "Viv":  # dress cone
        parent(cone(name + "_dress", (0, 0, 0.62 * s), 0.34 * s, 0.20 * s, 1.05 * s, body_mat), body)
        parent(sphere(name + "_torso", (0, 0, 1.18 * s), (0.235 * s, 0.19 * s, 0.30 * s), body_mat), body)
    elif name == "Mike":  # overalls: rounded body + shirt
        parent(sphere(name + "_overalls", (0, 0, 0.42 * s), (0.30 * s, 0.24 * s, 0.40 * s), body_mat), body)
        parent(sphere(name + "_shirt", (0, 0, 0.78 * s), (0.27 * s, 0.22 * s, 0.24 * s), accent_mat), body)
    else:  # Bob sweater + trousers
        parent(cyl(name + "_legs", (0, 0, 0.42 * s), 0.21 * s, 0.84 * s,
                   mat("trousers", (0.30, 0.34, 0.45), 0.9)), body)
        parent(sphere(name + "_torso", (0, 0, 1.12 * s), (0.30 * s, 0.235 * s, 0.42 * s), body_mat), body)
    # shoes
    for sx in (-1, 1):
        parent(sphere(name + "_shoe", (sx * 0.13 * s, -0.10 * s, 0.06 * s),
                      (0.10 * s, 0.17 * s, 0.07 * s), accent_mat if name != "Bob" else WALNUT), body)
    # head group
    head_z = 1.16 * s if name == "Mike" else 1.52 * s
    head = empty(name + "_head", (0, 0, head_z), body)
    parent(sphere(name + "_skull", (0, 0, 0.10 * s), (0.235 * s, 0.225 * s, 0.26 * s), skin_mat), head)
    for sx in (-1, 1):  # eyes + cheeks + ears
        parent(sphere(name + "_eye", (sx * 0.085 * s, -0.205 * s, 0.13 * s),
                      (0.028 * s,) * 3, BLACK), head)
        parent(sphere(name + "_cheek", (sx * 0.145 * s, -0.185 * s, 0.02 * s),
                      (0.05 * s, 0.03 * s, 0.035 * s), mat("blush", (0.95, 0.62, 0.55), 0.8)), head)
        parent(sphere(name + "_ear", (sx * 0.235 * s, 0, 0.08 * s),
                      (0.045 * s, 0.04 * s, 0.06 * s), skin_mat), head)
    parent(sphere(name + "_nose", (0, -0.23 * s, 0.05 * s), (0.035 * s,) * 3, skin_mat), head)
    parent(torus(name + "_smile", (0, -0.205 * s, -0.015 * s), 0.055 * s, 0.012 * s,
                 mat("lips", (0.65, 0.32, 0.28), 0.7), rot=(math.radians(90), 0, 0)), head)
    if hair_style == "bun":
        parent(sphere(name + "_hair", (0, 0.045 * s, 0.20 * s), (0.25 * s, 0.24 * s, 0.24 * s), HAIR), head)
        parent(sphere(name + "_bun", (0, 0.16 * s, 0.42 * s), (0.13 * s,) * 3, HAIR), head)
        parent(sphere(name + "_face", (0, -0.055 * s, 0.075 * s), (0.225 * s, 0.21 * s, 0.245 * s), skin_mat), head)
        for sx in (-1, 1):
            parent(sphere(name + "_eye2", (sx * 0.085 * s, -0.245 * s, 0.13 * s), (0.028 * s,) * 3, BLACK), head)
        parent(torus(name + "_smile2", (0, -0.245 * s, -0.015 * s), 0.055 * s, 0.012 * s,
                     mat("lips", (0.65, 0.32, 0.28), 0.7), rot=(math.radians(90), 0, 0)), head)
    elif hair_style == "glasses":
        parent(sphere(name + "_hair", (0, 0.03 * s, 0.24 * s), (0.245 * s, 0.235 * s, 0.20 * s), HAIR), head)
        parent(sphere(name + "_face", (0, -0.05 * s, 0.07 * s), (0.225 * s, 0.21 * s, 0.245 * s), skin_mat), head)
        for sx in (-1, 1):
            parent(sphere(name + "_eye2", (sx * 0.085 * s, -0.24 * s, 0.13 * s), (0.028 * s,) * 3, BLACK), head)
            parent(torus(name + "_glass", (sx * 0.095 * s, -0.255 * s, 0.12 * s), 0.088 * s,
                         0.014 * s, BLACK, rot=(math.radians(90), 0, 0)), head)
        parent(box(name + "_bridge", (0, -0.245 * s, 0.15 * s), (0.07 * s, 0.02 * s, 0.02 * s), BLACK, bevel=0.005), head)
        parent(torus(name + "_smile2", (0, -0.24 * s, -0.015 * s), 0.055 * s, 0.012 * s,
                     mat("lips", (0.65, 0.32, 0.28), 0.7), rot=(math.radians(90), 0, 0)), head)
    elif hair_style == "cap":
        parent(sphere(name + "_hair", (0, 0.02 * s, 0.22 * s), (0.25 * s, 0.24 * s, 0.21 * s), HAIR), head)
        parent(sphere(name + "_face", (0, -0.055 * s, 0.07 * s), (0.23 * s, 0.215 * s, 0.25 * s), skin_mat), head)
        for sx in (-1, 1):
            parent(sphere(name + "_eye2", (sx * 0.09 * s, -0.25 * s, 0.13 * s), (0.032 * s,) * 3, BLACK), head)
        parent(torus(name + "_smile2", (0, -0.25 * s, -0.01 * s), 0.06 * s, 0.013 * s,
                     mat("lips", (0.65, 0.32, 0.28), 0.7), rot=(math.radians(90), 0, 0)), head)
        parent(sphere(name + "_cap", (0, 0.01 * s, 0.30 * s), (0.26 * s, 0.25 * s, 0.16 * s), accent_mat), head)
        parent(cyl(name + "_brim", (0, -0.30 * s, 0.27 * s), 0.17 * s, 0.025 * s, accent_mat), head)
    # arms: shoulder pivots with capsule-ish limbs
    arms = {}
    for side, sx in (("L", -1), ("R", 1)):
        arm_z = 1.02 * s if name == "Mike" else 1.32 * s
        pivot = empty(f"{name}_arm{side}", (sx * 0.30 * s, 0, arm_z), body)
        parent(sphere(f"{name}_upper{side}", (sx * 0.07 * s, 0, -0.20 * s),
                      (0.085 * s, 0.085 * s, 0.24 * s), body_mat if name != "Mike" else accent_mat), pivot)
        parent(sphere(f"{name}_hand{side}", (sx * 0.10 * s, 0, -0.46 * s),
                      (0.075 * s,) * 3, skin_mat), pivot)
        pivot.rotation_euler = (0, sx * math.radians(14), 0)
        arms[side] = pivot
    return {"root": root, "body": body, "head": head, "arms": arms, "s": s, "height": height}

CHARS = {
    "Viv": make_character("Viv", 1.68, TEAL, SKIN, "bun", CORAL),
    "Bob": make_character("Bob", 1.78, MUSTARD, SKIN_M, "glasses", TEAL),
    "Mike": make_character("Mike", 0.92, CORAL, SKIN, "cap", TEAL),
}

# ---------- camera ----------
cam_data = bpy.data.cameras.new("Camera"); cam_data.lens = 42
cam_data.dof.use_dof = os.environ.get("NO_DOF") != "1"
cam_data.dof.aperture_fstop = 4.0  # gentle depth of field, subjects stay sharp
cam = bpy.data.objects.new("Camera", cam_data)
scene.collection.objects.link(cam); scene.camera = cam
target = empty("cam_target", (0, 0.3, 1.0))
cam_data.dof.focus_object = target
track = cam.constraints.new("TRACK_TO"); track.target = target
track.track_axis = "TRACK_NEGATIVE_Z"; track.up_axis = "UP_Y"

SHOTS = {  # camera loc, look target — rule-of-thirds-ish framings
    "wide":            ((0.4, -6.4, 1.9), (0.0, 0.4, 0.95)),
    "medium_bob":      ((2.6, -3.4, 1.7), (1.05, 0.2, 1.15)),
    "medium_viv_mike": ((-2.3, -3.6, 1.55), (-0.35, 0.0, 0.95)),
    "close_mike":      ((0.85, -2.5, 1.05), (0.05, -0.4, 0.72)),
    "close_viv":       ((-1.9, -2.6, 1.7), (-1.15, 0.1, 1.35)),
    "close_bob":       ((2.2, -2.6, 1.75), (1.2, 0.2, 1.4)),
}

# ---------- animation ----------
def key(obj, frame, loc=None, rot=None):
    if loc is not None:
        obj.location = loc; obj.keyframe_insert("location", frame=frame)
    if rot is not None:
        obj.rotation_euler = rot; obj.keyframe_insert("rotation_euler", frame=frame)

def ease_all():
    for ob in bpy.data.objects:
        if ob.animation_data and ob.animation_data.action:
            for fc in ob.animation_data.action.fcurves:
                for kp in fc.keyframe_points:
                    kp.interpolation = "BEZIER"
                    kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"

beats = ep["beats"]
total_frames = int(sum(b["duration"] for b in beats) * FPS)
scene.frame_start = int(os.environ.get("FRAME_START", "1"))
scene.frame_end = int(os.environ.get("FRAME_END", str(total_frames)))

# initial placement from first beat
first = beats[0]
for name, ch in CHARS.items():
    x, y = first["positions"][name]
    key(ch["root"], 1, loc=(x, y, 0), rot=(0, 0, 0))
    key(ch["body"], 1, loc=(0, 0, 0), rot=(0, 0, 0))
    key(ch["head"], 1, rot=(0, 0, 0))

frame = 1
for bi, beat in enumerate(beats):
    dur_f = int(beat["duration"] * FPS)
    f0, f1 = frame, frame + dur_f - 1
    speaker = beat["speaker"]
    # camera: cut at beat start, gentle drift across the beat
    cloc, ctgt = SHOTS.get(beat.get("camera", "wide"), SHOTS["wide"])
    drift = 0.16 if bi % 2 == 0 else -0.16
    key(cam, f0, loc=cloc)
    key(cam, f1, loc=(cloc[0] + drift, cloc[1] + 0.12, cloc[2] + 0.05))
    key(target, f0, loc=ctgt)
    key(target, f1, loc=(ctgt[0] + drift * 0.4, ctgt[1], ctgt[2]))
    for name, ch in CHARS.items():
        x, y = beat["positions"][name]
        action = beat.get("actions", {}).get(name, "idle")
        # walk/move to position during first 40% of beat, with bob
        key(ch["root"], f0, loc=(x, y, 0))
        mid = f0 + max(2, int(dur_f * 0.4))
        key(ch["root"], mid, loc=(x, y, 0))
        key(ch["root"], f1, loc=(x, y, 0))
        # face slightly toward center / speaker
        face = math.radians(-10) if x > 0.3 else (math.radians(10) if x < -0.3 else 0)
        key(ch["root"], f0, rot=(0, 0, face))
        key(ch["root"], f1, rot=(0, 0, face))
        # body idle sway + action poses
        lean = math.radians(7) if action == "lean_in" else 0
        key(ch["body"], f0, loc=(0, 0, 0), rot=(lean * 0.3, 0, 0))
        key(ch["body"], f0 + dur_f // 2, loc=(0, 0, 0.012), rot=(lean, 0, math.radians(1.5)))
        key(ch["body"], f1, loc=(0, 0, 0), rot=(lean * 0.5, 0, 0))
        if action == "bounce":
            for k in range(4):
                bf = f0 + int(dur_f * (k + 0.5) / 4)
                key(ch["body"], bf, loc=(0, 0, 0.09 * ch["s"]))
                key(ch["body"], min(bf + max(1, dur_f // 8), f1), loc=(0, 0, 0))
        # head: speaker bobs while talking; others look at speaker
        if name == speaker:
            steps = max(4, int(beat["duration"] * 2.5))
            for k in range(steps + 1):
                hf = f0 + int(dur_f * k / steps)
                nod = math.radians(3.5) * math.sin(k * math.pi)
                tilt = math.radians(2.5) * math.sin(k * math.pi / 2)
                key(ch["head"], hf, rot=(nod, 0, tilt))
        else:
            sx = beat["positions"][speaker][0]
            yaw = math.radians(16) if sx > x + 0.2 else (math.radians(-16) if sx < x - 0.2 else 0)
            key(ch["head"], f0, rot=(0, 0, yaw * 0.4))
            key(ch["head"], f0 + max(2, dur_f // 4), rot=(math.radians(2), 0, yaw))
            key(ch["head"], f1, rot=(0, 0, yaw * 0.8))
        # arms by action
        armL, armR = ch["arms"]["L"], ch["arms"]["R"]
        restL = (0, math.radians(-14), 0); restR = (0, math.radians(14), 0)
        if action == "wave":
            key(armR, f0, rot=restR)
            for k in range(5):
                wf = f0 + int(dur_f * (k + 1) / 6)
                key(armR, wf, rot=(0, math.radians(150 + (18 if k % 2 else -18)), 0))
            key(armR, f1, rot=restR); key(armL, f0, rot=restL); key(armL, f1, rot=restL)
        elif action == "point_up":
            key(armR, f0, rot=restR)
            key(armR, f0 + dur_f // 4, rot=(0, math.radians(165), 0))
            key(armR, f1 - max(2, dur_f // 6), rot=(0, math.radians(158), 0))
            key(armR, f1, rot=restR); key(armL, f0, rot=restL); key(armL, f1, rot=restL)
        elif action == "shrug":
            for arm, rest, sgn in ((armL, restL, -1), (armR, restR, 1)):
                key(arm, f0, rot=rest)
                key(arm, f0 + dur_f // 3, rot=(0, sgn * math.radians(72), 0))
                key(arm, f0 + 2 * dur_f // 3, rot=(0, sgn * math.radians(66), 0))
                key(arm, f1, rot=rest)
        elif action == "gesture" or name == speaker:
            for k in range(4):
                gf = f0 + int(dur_f * k / 3)
                key(armR, gf, rot=(math.radians(-38 if k % 2 else -14), math.radians(24), 0))
                key(armL, gf, rot=(math.radians(-14 if k % 2 else -34), math.radians(-24), 0))
            key(armR, f1, rot=restR); key(armL, f1, rot=restL)
        elif action == "lean_in":
            key(armL, f0, rot=restL); key(armR, f0, rot=restR)
            key(armL, f0 + dur_f // 2, rot=(math.radians(-42), math.radians(-30), 0))
            key(armR, f0 + dur_f // 2, rot=(math.radians(-42), math.radians(30), 0))
            key(armL, f1, rot=restL); key(armR, f1, rot=restR)
        else:
            key(armL, f0, rot=restL); key(armR, f0, rot=restR)
            key(armL, f0 + dur_f // 2, rot=(math.radians(-6), math.radians(-18), 0))
            key(armR, f0 + dur_f // 2, rot=(math.radians(-6), math.radians(18), 0))
            key(armL, f1, rot=restL); key(armR, f1, rot=restR)
    frame += dur_f

# Bake modifiers on static set geometry: bevel evaluation per frame is the
# dominant render cost on this VM; baked meshes render far faster.
def bake_static():
    dg = bpy.context.evaluated_depsgraph_get()
    for ob in list(bpy.data.objects):
        if ob.type != "MESH": continue
        if ob.name.split("_")[0] in ("Viv", "Bob", "Mike"): continue
        if not ob.modifiers: continue
        ev = ob.evaluated_get(dg)
        ob.data = bpy.data.meshes.new_from_object(ev, depsgraph=dg)
        ob.modifiers.clear()
bake_static()

ease_all()
# save blend for later tweaks
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, "..", "episode.blend"))
scene.render.filepath = os.path.join(OUT_DIR, "frame_")
preview = os.environ.get("PREVIEW_FRAME")
if preview:
    scene.frame_set(int(preview))
    scene.render.filepath = os.path.join(OUT_DIR, f"preview_{preview}.png")
    bpy.ops.render.render(write_still=True)
else:
    bpy.ops.render.render(animation=True)
print(f"RENDER_DONE frames={total_frames} fps={FPS} res={RES}")
