"""Build the extraction pod: a two-seat capsule on four struts, hatch facing -Z (toward the ring).

Run headless:  blender -b -P assets/blender/pod.py -- packages/client/public/models/pod.glb

Four of these sit on the roof. Materials: "Hull" (dark steel), "Glass" (amber, emissive, the seat
lights that go dark when the pod is full), "Strut".
"""

import sys
from pathlib import Path

import bpy
from mathutils import Vector

OUT = Path(sys.argv[sys.argv.index("--") + 1]) if "--" in sys.argv else Path("pod.glb")


def clear_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)


def material(name, rgb, emission=0.0, roughness=0.6, metallic=0.4):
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
    clear_scene()
    hull = material("Hull", (0.18, 0.19, 0.22))
    glass = material("Glass", (1.0, 0.62, 0.12), emission=3.0, roughness=0.2, metallic=0.0)
    strut = material("Strut", (0.10, 0.10, 0.12), roughness=0.9, metallic=0.6)

    parts = []
    # Blender is Z-up and -Y is three.js forward (+Z); the exporter converts.
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=1.3, depth=2.6, location=(0, 0, 2.3), rotation=(1.5708, 0, 0))
    body = bpy.context.active_object
    body.name = "Body"
    parts.append((body, 0))
    bpy.ops.mesh.primitive_cone_add(vertices=10, radius1=1.3, radius2=0.5, depth=1.0, location=(0, -1.8, 2.3), rotation=(-1.5708, 0, 0))
    nose = bpy.context.active_object
    parts.append((nose, 0))
    for sx in (-0.55, 0.55):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx, 1.31, 2.6))
        win = bpy.context.active_object
        win.scale = Vector((0.7, 0.06, 0.9))
        bpy.ops.object.transform_apply(scale=True)
        parts.append((win, 1))
    for sx in (-0.9, 0.9):
        for sy in (-0.8, 0.8):
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx, sy, 0.5))
            leg = bpy.context.active_object
            leg.scale = Vector((0.16, 0.16, 1.0))
            bpy.ops.object.transform_apply(scale=True)
            parts.append((leg, 2))

    for obj, idx in parts:
        obj.data.materials.append(hull)
        obj.data.materials.append(glass)
        obj.data.materials.append(strut)
        for poly in obj.data.polygons:
            poly.material_index = idx
            poly.use_smooth = False
    bpy.ops.object.select_all(action="DESELECT")
    for obj, _ in parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts[0][0]
    bpy.ops.object.join()
    bpy.context.active_object.name = "Pod"

    OUT.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(OUT), export_format="GLB", export_apply=True, export_yup=True, export_animations=False, export_texcoords=False)
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")


main()
