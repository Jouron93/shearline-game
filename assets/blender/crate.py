"""Build the loot crate: a bevelled 1.1 m box with a recessed lid seam that glows amber.

Run headless:  blender -b -P assets/blender/crate.py -- packages/client/public/models/crate.glb

The client instances this geometry for every container (two material slots: "Crate", "Seam").
Vault crates are the same mesh scaled 1.3× and tinted gold by the instance colour.
"""

import sys
from pathlib import Path

import bpy
from mathutils import Vector

OUT = Path(sys.argv[sys.argv.index("--") + 1]) if "--" in sys.argv else Path("crate.glb")


def material(name, rgb, emission=0.0, roughness=0.7, metallic=0.2):
    mat = bpy.data.materials.new(name)
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission > 0:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission
    return mat


def main() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    # Warm, light enough to read against the concrete at dusk; the seam glows so it reads at 40 m.
    crate = material("Crate", (0.62, 0.52, 0.40), roughness=0.8, metallic=0.05)
    seam = material("Seam", (1.0, 0.62, 0.12), emission=3.0, roughness=0.3, metallic=0.0)

    # Body: Blender is Z-up; the glTF exporter maps to three.js Y-up. Feet at z=0.
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0.5))
    body = bpy.context.active_object
    body.scale = Vector((1.1, 0.8, 1.0))
    bpy.ops.object.transform_apply(scale=True)
    bevel = body.modifiers.new("Bevel", "BEVEL")
    bevel.width = 0.06
    bevel.segments = 2
    bpy.ops.object.modifier_apply(modifier=bevel.name)
    # Lid seam: a thin band proud of the body just below the lid.
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0.72))
    band = bpy.context.active_object
    band.scale = Vector((1.14, 0.84, 0.05))
    bpy.ops.object.transform_apply(scale=True)
    # Two straps over the lid.
    straps = []
    for x in (-0.3, 0.3):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(x, 0, 1.0))
        s = bpy.context.active_object
        s.scale = Vector((0.08, 0.86, 0.05))
        bpy.ops.object.transform_apply(scale=True)
        straps.append(s)

    parts = [(body, 0), (band, 1)] + [(s, 1) for s in straps]
    for obj, idx in parts:
        obj.data.materials.append(crate)
        obj.data.materials.append(seam)
        for poly in obj.data.polygons:
            poly.material_index = idx
            poly.use_smooth = False
    bpy.ops.object.select_all(action="DESELECT")
    for obj, _ in parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    bpy.context.active_object.name = "Crate"

    OUT.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(OUT), export_format="GLB", export_apply=True, export_yup=True, export_animations=False, export_texcoords=False)
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")


main()
