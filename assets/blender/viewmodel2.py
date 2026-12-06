"""SKYHOOK viewmodel v2: a sourced rifle (Quaternius Modular Sci-Fi Guns, CC0) with the baked
gloved hands from viewmodel.py, one mesh, one baked material. Blender 5.2 LTS, headless:
  blender -b -P assets/blender/viewmodel2.py -- packages/client/public/models/viewmodel/rifle.glb [source.glb]

Frame: three.js camera space, muzzle toward -z, the rifle spanning z in [-0.75, 0.25] with its
barrel axis near y=0, so the client's placement and sockets (Muzzle, HookSocket, Eject) stay valid.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from skylib import Build, bake_pbr, clear_scene, export_glb, material, preview_render, smart_uv  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
OUT = Path(ARGS[0]) if ARGS else Path("rifle.glb")
SRC = Path(ARGS[1]) if len(ARGS) > 1 else Path(__file__).resolve().parents[2] / "scratch" / "dl_weapons" / "quaternius_modular-scifi-guns_Sniper_1.glb"
LENGTH = 1.0  # metres, muzzle to butt


def import_rifle(b: Build) -> None:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(SRC))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    # The source runs along +x. Turn it to +y (three.js -z), scale to LENGTH, then centre.
    lo = Vector((math.inf,) * 3)
    hi = Vector((-math.inf,) * 3)
    for o in meshes:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    scale = LENGTH / max(1e-6, hi.x - lo.x)
    rot = Matrix.Rotation(math.radians(90), 4, "Z")  # +x -> +y
    scl = Matrix.Scale(scale, 4)
    for o in meshes:
        o.matrix_world = rot @ scl @ o.matrix_world
    lo = Vector((math.inf,) * 3)
    hi = Vector((-math.inf,) * 3)
    for o in meshes:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    # Blender y = three.js -z: the muzzle (y max) sits at three z = -0.75.
    shift = Vector((-(lo.x + hi.x) / 2, 0.75 - hi.y, -(lo.z + hi.z) / 2))
    for o in meshes:
        o.matrix_world = Matrix.Translation(shift) @ o.matrix_world
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # Flat glTF colours become worn materials so the bake has grain.
    swapped: dict[str, bpy.types.Material] = {}
    for o in meshes:
        for slot in o.material_slots:
            src = slot.material
            if src is None:
                continue
            if src.name not in swapped:
                bsdf = src.node_tree.nodes.get("Principled BSDF") if src.node_tree else None
                rgb = tuple(bsdf.inputs["Base Color"].default_value)[:3] if bsdf else (0.5, 0.5, 0.5)
                # The source's light greys (0.6 albedo) blow out in the first-person frame; the
                # accent colours (orange) keep their saturation.
                if max(rgb) > 0.3 and max(rgb) - min(rgb) < 0.15:
                    rgb = tuple(c * 0.45 for c in rgb)
                metal = 0.7 if src.name.lower() in ("black", "grey", "metal", "dark") else 0.25
                swapped[src.name] = material(src.name + "W", rgb, roughness=0.45 if metal > 0.5 else 0.6, metallic=metal, wear=0.4)
            slot.material = swapped[src.name]
        o.name = f"rifle.{o.name}"
        b.parts.append(o)
    print(f"rifle source: {SRC.name} meshes={len(meshes)} scale={scale:.3f} y[{lo.y + shift.y:.2f},{hi.y + shift.y:.2f}] z[{lo.z + shift.z:.2f},{hi.z + shift.z:.2f}]")


def hands(b: Build) -> None:
    """Hands for the sourced sniper, offset from the poses authored for the first rifle. Measured on
    Sniper_1 in this frame (scratch probe, 5 cm slices): the receiver bottom is y -0.013, the
    pistol grip hangs to y -0.063 at z -0.08..0.02 behind the magazine (z -0.21..-0.13), the
    forestock bottom is y -0.005 along z -0.6..-0.25, and the body is only 4.6 cm wide."""
    r = math.radians
    RY, RZ = 0.075, -0.09  # right hand: the old grip was 15 cm tall at z 0.06; this one is 5 cm at z -0.03
    LY, LZ = 0.04, -0.03  # left hand: up to the thinner forestock, a touch forward
    # Dark matte gloves: a 0.17 albedo read as pale plaster this close to the camera under the
    # moon key (0.17 x 2.2 x exposure 1.3 lands at 0.49 linear before tone mapping).
    glove = material("Glove", (0.055, 0.06, 0.075), roughness=0.85, metallic=0.0, wear=0.35)
    cuff = material("Cuff", (0.05, 0.06, 0.09), roughness=0.8, metallic=0.05, wear=0.3)
    b.box("PalmR", (0.078, 0.085, 0.07), (0.0, -0.13 + RY, 0.085 + RZ), glove, bevel=0.012, segments=3)
    for i in range(4):
        b.box(f"FingerR{i}", (0.07, 0.017, 0.016), (0.0, -0.095 - i * 0.021 + RY, 0.028 + RZ), glove, bevel=0.005)
        b.box(f"FingerTipR{i}", (0.07, 0.017, 0.016), (0.0, -0.095 - i * 0.021 + RY, 0.015 + RZ), glove, bevel=0.005)
    b.box("ThumbR", (0.02, 0.05, 0.02), (-0.045, -0.095 + RY, 0.075 + RZ), glove, bevel=0.006)
    # Forearms run from the wrist toward the elbow, which in camera space sits right-low-behind
    # (right) and left-low-behind (left) of the grip. A box's long axis is local z; rot (a, b, 0)
    # turns it to (cos a sin b, -sin a, cos a cos b), so the right arm's (0.30, -0.36, 0.87) is
    # (21°, 19°) and the left arm's (-0.51, -0.32, 0.80) is (19°, -33°). Negative a tipped the
    # wrist end DOWN, which is why the first bake's forearm hung under the stock.
    b.box("WristR", (0.075, 0.075, 0.06), (0.0, -0.17 + RY, 0.13 + RZ), cuff, bevel=0.01, rot=(r(21), r(19), 0))
    b.box("ForearmR", (0.07, 0.07, 0.3), (0.05, -0.155, 0.19), glove, bevel=0.015, segments=3, rot=(r(21), r(19), 0))
    b.box("PalmL", (0.085, 0.045, 0.1), (-0.01, -0.07 + LY, -0.42 + LZ), glove, bevel=0.012, segments=3)
    for i in range(4):
        b.box(f"FingerL{i}", (0.016, 0.07, 0.018), (-0.046, -0.02 + LY, -0.455 + i * 0.022 + LZ), glove, bevel=0.005)
    b.box("ThumbL", (0.02, 0.02, 0.06), (0.04, -0.035 + LY, -0.39 + LZ), glove, bevel=0.006)
    b.box("WristL", (0.075, 0.06, 0.06), (-0.02, -0.1 + LY, -0.36 + LZ), cuff, bevel=0.01, rot=(r(19), r(-33), 0))
    b.box("ForearmL", (0.07, 0.07, 0.3), (-0.1, -0.115, -0.25), glove, bevel=0.015, segments=3, rot=(r(19), r(-33), 0))


def main() -> None:
    clear_scene()
    b = Build("rifle")
    import_rifle(b)
    hands(b)
    b.empty("Muzzle", (0, 0.05, -0.76))
    b.empty("HookSocket", (0, -0.035, -0.52))  # just under the forestock (bottom y -0.005)
    b.empty("Eject", (0.04, 0.02, -0.08))
    obj = b.join()
    smart_uv(obj, margin=0.01)
    # No baked normal map: the hands wrap the grip and forestock, so a hi-to-low bake wrote the
    # gun's back faces onto the palms (olive texels, normals pointing into the surface) and
    # three.js lit them white. The bevels are in the mesh; geometry normals carry them.
    bake_pbr(obj, size=2048, hi=None, ao_samples=96)
    export_glb(OUT, [obj, *b.empties])
    preview_render(obj, Path(__file__).resolve().parents[2] / "docs" / "research" / "assets" / "rifle2.png")
    print(f"rifle2: tris={sum(len(p.vertices) - 2 for p in obj.data.polygons)}")


if __name__ == "__main__":
    main()
