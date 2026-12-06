"""SKYHOOK asset library for Blender 5.2 LTS (headless): bevelled primitives in three.js axes,
materials, joining, smart UVs, high-to-low baking (normal, AO, colour, roughness) into packed
PNGs, and glTF export with the textures embedded. Every script under assets/blender imports
this; nothing here opens a window. API facts come from scratch/blender/api_5_2_2.md (dumped
from the running Blender) and the 5.0-5.2 release notes (see .claude/skills/blender-pipeline).
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

# three.js (x, up, forward=z) -> Blender (x, -z, y); export_yup=True maps it back.
def to_blender(v) -> Vector:
    return Vector((v[0], -v[2], v[1]))


def clear_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.armatures, bpy.data.actions):
        for item in list(block):
            if item.users == 0:
                block.remove(item)


def gpu_cycles(samples: int = 64) -> None:
    """Cycles on the GPU (OptiX, then CUDA), denoised, for baking. Falls back to CPU silently."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False  # denoising bakes smears edges; samples do the work
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for kind in ("OPTIX", "CUDA"):
            prefs.compute_device_type = kind
            prefs.get_devices()
            found = False
            for d in prefs.devices:
                d.use = d.type == kind or d.type == "CPU"
                found = found or d.type == kind
            if found:
                scene.cycles.device = "GPU"
                return
    except Exception:  # noqa: BLE001 — no GPU prefs in this build
        pass
    scene.cycles.device = "CPU"


def material(name: str, rgb, roughness: float = 0.6, metallic: float = 0.0, emission: float = 0.0, wear: float = 0.0):
    """Principled material. `wear` > 0 adds a noise-driven roughness/colour variation so bakes
    are not flat (scratched paint, dusty metal)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission > 0:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission
    if wear > 0:
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 18.0
        noise.inputs["Detail"].default_value = 6.0
        noise.inputs["Roughness"].default_value = 0.7
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.35
        ramp.color_ramp.elements[1].position = 0.75
        mixc = nt.nodes.new("ShaderNodeMix")
        mixc.data_type = "RGBA"
        mixc.inputs["Factor"].default_value = wear
        mixc.inputs["A"].default_value = (*rgb, 1.0)
        dark = tuple(c * 0.55 for c in rgb)
        mixc.inputs["B"].default_value = (*dark, 1.0)
        nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
        nt.links.new(ramp.outputs["Color"], mixc.inputs["Factor"])
        nt.links.new(mixc.outputs["Result"], bsdf.inputs["Base Color"])
        mixr = nt.nodes.new("ShaderNodeMath")
        mixr.operation = "MULTIPLY_ADD"
        mixr.inputs[1].default_value = 0.35 * wear
        mixr.inputs[2].default_value = roughness - 0.15 * wear
        nt.links.new(ramp.outputs["Color"], mixr.inputs[0])
        nt.links.new(mixr.outputs["Value"], bsdf.inputs["Roughness"])
    return mat


class Build:
    """Collects parts for one asset. `box`/`cyl`/`cone` author in three.js metres."""

    def __init__(self, name: str):
        self.name = name
        self.parts: list[bpy.types.Object] = []
        self.empties: list[bpy.types.Object] = []

    def _finish(self, obj, mat, name, smooth=False):
        obj.name = f"{self.name}.{name}"
        obj.data.materials.append(mat)
        if smooth:
            for p in obj.data.polygons:
                p.use_smooth = True
        self.parts.append(obj)
        return obj

    def box(self, name, size, at, mat, bevel=0.01, segments=2, rot=(0.0, 0.0, 0.0)):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=to_blender(at))
        obj = bpy.context.active_object
        # Scale the mesh data, never `transform_apply(scale=True)`: in 5.2 that operator bakes
        # the location too, leaving the origin at the world origin so `rot` pivots around (0,0,0)
        # instead of the box's centre (every rotated forearm/pipe sat metres from where it was
        # authored; measured with scratch/blender probes 2026-10-08).
        obj.data.transform(Matrix.Diagonal((size[0], size[2], size[1], 1.0)))
        obj.rotation_euler = (rot[0], -rot[2], rot[1])
        if bevel > 0:
            mod = obj.modifiers.new("Bevel", "BEVEL")
            mod.width = min(bevel, min(size) * 0.4)
            mod.segments = segments
            mod.harden_normals = True
            bpy.ops.object.modifier_apply(modifier=mod.name)
        return self._finish(obj, mat, name)

    def cyl(self, name, radius, length, at, mat, axis="y", verts=24, rot=(0.0, 0.0, 0.0)):
        base = {"y": (0, 0, 0), "z": (math.radians(90), 0, 0), "x": (0, math.radians(90), 0)}[axis]
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=length, location=to_blender(at), rotation=base)
        obj = bpy.context.active_object
        obj.rotation_euler = (base[0] + rot[0], base[1] - rot[2], base[2] + rot[1])
        return self._finish(obj, mat, name, smooth=True)

    def cone(self, name, r1, r2, length, at, mat, verts=24):
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=length, location=to_blender(at))
        return self._finish(bpy.context.active_object, mat, name, smooth=True)

    def torus(self, name, major, minor, at, mat, axis="y"):
        rot = {"y": (0, 0, 0), "z": (math.radians(90), 0, 0), "x": (0, math.radians(90), 0)}[axis]
        bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, location=to_blender(at), rotation=rot, major_segments=32, minor_segments=12)
        return self._finish(bpy.context.active_object, mat, name, smooth=True)

    def cut(self, target, name, size, at, rot=(0.0, 0.0, 0.0)):
        """Boolean-subtract a box from `target` (vents, slots, grilles)."""
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=to_blender(at))
        tool = bpy.context.active_object
        tool.data.transform(Matrix.Diagonal((size[0], size[2], size[1], 1.0)))  # see box()
        tool.rotation_euler = (rot[0], -rot[2], rot[1])
        mod = target.modifiers.new(f"Cut.{name}", "BOOLEAN")
        mod.operation = "DIFFERENCE"
        mod.solver = "EXACT"
        mod.object = tool
        bpy.context.view_layer.objects.active = target
        bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.data.objects.remove(tool, do_unlink=True)
        # The boolean copies the tool's (empty) material slot onto the target; drop it so the
        # cut faces fall back to slot 0 and the bake never meets a None material.
        bpy.ops.object.select_all(action="DESELECT")
        target.select_set(True)
        for i in reversed(range(len(target.material_slots))):
            if target.material_slots[i].material is None:
                target.active_material_index = i
                bpy.ops.object.material_slot_remove()
        return target

    def empty(self, name, at):
        bpy.ops.object.empty_add(type="PLAIN_AXES", location=to_blender(at))
        obj = bpy.context.active_object
        obj.name = name
        obj.empty_display_size = 0.02
        self.empties.append(obj)
        return obj

    def join(self) -> bpy.types.Object:
        """One mesh, material slots kept. Rotations are applied first."""
        bpy.ops.object.select_all(action="DESELECT")
        for p in self.parts:
            p.select_set(True)
        bpy.context.view_layer.objects.active = self.parts[0]
        bpy.ops.object.transform_apply(rotation=True, scale=True)
        bpy.ops.object.join()
        obj = bpy.context.active_object
        obj.name = self.name
        self.parts = [obj]
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
        return obj


def smart_uv(obj, margin: float = 0.012) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def high_poly_copy(obj, bevel_width: float = 0.012, segments: int = 5) -> bpy.types.Object:
    """A rounded-edge twin to bake normals from: bevel on every edge over 30°, weighted normals."""
    hi = obj.copy()
    hi.data = obj.data.copy()
    hi.name = obj.name + ".high"
    bpy.context.collection.objects.link(hi)
    mod = hi.modifiers.new("HiBevel", "BEVEL")
    mod.width = bevel_width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(30)
    mod.harden_normals = True
    wn = hi.modifiers.new("WN", "WEIGHTED_NORMAL")
    wn.keep_sharp = True
    return hi


def _image(name: str, size: int, non_color: bool, fill=(0.0, 0.0, 0.0, 1.0)) -> bpy.types.Image:
    img = bpy.data.images.new(name, width=size, height=size, alpha=False, float_buffer=False)
    img.generated_color = fill  # what a missed bake ray leaves behind (the bake clears to this)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def _active_image_node(obj, img) -> list[bpy.types.Node]:
    nodes = []
    for slot in obj.material_slots:
        nt = slot.material.node_tree
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = img
        nt.nodes.active = n
        nodes.append((nt, n))
    return nodes


def _drop_nodes(pairs) -> None:
    for nt, n in pairs:
        nt.nodes.remove(n)


def bake_pbr(obj, size: int = 1024, hi: bpy.types.Object | None = None, cage_extrusion: float = 0.03, ao_samples: int = 64):
    """Bake colour, roughness, AO and (from `hi`) a tangent normal map into packed images, then
    replace every material slot with one baked PBR material the glTF exporter embeds."""
    scene = bpy.context.scene
    gpu_cycles(ao_samples)
    bake = scene.render.bake
    bake.margin = 12
    bake.margin_type = "EXTEND"
    bake.use_clear = True
    bpy.ops.object.select_all(action="DESELECT")
    if hi is not None:
        hi.select_set(True)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    color = _image(f"{obj.name}_color", size, non_color=False)
    rough = _image(f"{obj.name}_rough", size, non_color=True)
    ao = _image(f"{obj.name}_ao", size, non_color=True)
    # Flat where the hi-poly is out of reach: a black miss decodes to a normal pointing into the
    # surface, and faces that sit inside another part (a palm around a grip) bake the other
    # part's back faces. Assets whose parts interpenetrate pass hi=None and keep their geometry
    # normals; the bevels are in the low-poly mesh already.
    normal = _image(f"{obj.name}_normal", size, non_color=True, fill=(0.5, 0.5, 1.0, 1.0)) if hi is not None else None

    pairs = _active_image_node(obj, color)
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, use_selected_to_active=False, margin=12)
    _drop_nodes(pairs)
    pairs = _active_image_node(obj, rough)
    bpy.ops.object.bake(type="ROUGHNESS", use_selected_to_active=False, margin=12)
    _drop_nodes(pairs)
    # Metallic per slot, not one value for the whole mesh: Cycles has no metallic pass, so each
    # slot's (capped) metallic rides through Emission for one EMIT bake. Before this the gloved
    # hands on the rifle inherited the receiver's 0.55 and read as pale chrome under the sky.
    metal_img = _image(f"{obj.name}_metal", size, non_color=True)
    saved = []
    for slot in obj.material_slots:
        b = slot.material.node_tree.nodes.get("Principled BSDF") if slot.material and slot.material.node_tree else None
        if b is None:
            continue
        m = min(float(b.inputs["Metallic"].default_value), 0.55)  # fully metallic reads black under a navy sky in three.js
        saved.append((b, tuple(b.inputs["Emission Color"].default_value), float(b.inputs["Emission Strength"].default_value)))
        b.inputs["Emission Color"].default_value = (m, m, m, 1.0)
        b.inputs["Emission Strength"].default_value = 1.0
    pairs = _active_image_node(obj, metal_img)
    scene.cycles.samples = 4
    bpy.ops.object.bake(type="EMIT", use_selected_to_active=False, margin=12)
    _drop_nodes(pairs)
    for b, rgba, strength in saved:
        b.inputs["Emission Color"].default_value = rgba
        b.inputs["Emission Strength"].default_value = strength
    pairs = _active_image_node(obj, ao)
    scene.cycles.samples = ao_samples
    bpy.ops.object.bake(type="AO", use_selected_to_active=False, margin=12)
    _drop_nodes(pairs)
    if hi is not None and normal is not None:
        pairs = _active_image_node(obj, normal)
        scene.cycles.samples = 16
        bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT", use_selected_to_active=True, use_cage=False, cage_extrusion=cage_extrusion, max_ray_distance=cage_extrusion * 4, margin=12)
        _drop_nodes(pairs)
        bpy.data.objects.remove(hi, do_unlink=True)
    for img in (color, rough, metal_img, ao, normal):
        if img is not None:
            img.pack()

    # Emission survives as a flat colour per original slot: keep the strongest emitter's colour.
    emit_rgb, emit_strength = None, 0.0
    for slot in obj.material_slots:
        b = slot.material.node_tree.nodes.get("Principled BSDF")
        if b and b.inputs["Emission Strength"].default_value > emit_strength:
            emit_strength = b.inputs["Emission Strength"].default_value
            emit_rgb = tuple(b.inputs["Emission Color"].default_value)[:3]
    baked = bpy.data.materials.new(f"{obj.name}_baked")
    nt = baked.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tm = nt.nodes.new("ShaderNodeTexImage")
    tm.image = metal_img
    nt.links.new(tm.outputs["Color"], bsdf.inputs["Metallic"])  # the glTF exporter packs it into the B channel beside roughness
    tc = nt.nodes.new("ShaderNodeTexImage")
    tc.image = color
    ta = nt.nodes.new("ShaderNodeTexImage")
    ta.image = ao
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 0.85
    nt.links.new(tc.outputs["Color"], mul.inputs["A"])
    nt.links.new(ta.outputs["Color"], mul.inputs["B"])
    nt.links.new(mul.outputs["Result"], bsdf.inputs["Base Color"])
    tr = nt.nodes.new("ShaderNodeTexImage")
    tr.image = rough
    nt.links.new(tr.outputs["Color"], bsdf.inputs["Roughness"])
    if normal is not None:
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = normal
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.space = "TANGENT"
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    obj.data.materials.clear()
    obj.data.materials.append(baked)
    return baked


def preview_render(obj, path: Path, size: int = 768) -> None:
    """An EEVEE turntable-style still of the baked asset: three-quarter view, a key, a fill and
    a dark ground, so the bake can be judged without the game."""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    lo, hi = obj.bound_box[0], obj.bound_box[6]
    centre = Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2))
    radius = max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = centre + Vector((radius * 1.6, -radius * 1.9, radius * 1.1))
    direction = centre - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam_data.lens = 45
    scene.camera = cam
    key = bpy.data.objects.new("Key", bpy.data.lights.new("Key", "SUN"))
    key.data.energy = 3.0
    key.rotation_euler = (math.radians(55), 0, math.radians(35))
    fill = bpy.data.objects.new("Fill", bpy.data.lights.new("Fill", "AREA"))
    fill.data.energy = 400
    fill.data.size = radius * 3
    fill.location = centre + Vector((-radius * 2, radius * 2, radius * 1.5))
    fill.rotation_euler = (math.radians(50), 0, math.radians(-135))
    bpy.context.collection.objects.link(key)
    bpy.context.collection.objects.link(fill)
    world = bpy.data.worlds.new("PreviewWorld") if scene.world is None else scene.world
    scene.world = world
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.08, 0.09, 0.11, 1.0)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.6
    path.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    for o in (cam, key, fill):
        bpy.data.objects.remove(o, do_unlink=True)
    print(f"preview {path}")


def export_glb(path: Path, objects, textures: bool = True) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
        export_image_format="WEBP" if textures else "NONE",
        export_image_quality=82,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_animations=False,
        export_skins=False,
        export_extras=False,
    )
    print(f"wrote {path} ({path.stat().st_size} bytes)")
