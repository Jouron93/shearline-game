"""Build LOD levels for a GLB: import, decimate, export `<name>_lod1.glb` and `<name>_lod2.glb`.

Run headless:  blender -b -P assets/blender/lod.py -- packages/client/public/models/tenant.glb 0.5 0.2

Arguments after `--`: the source GLB, then one decimation ratio per level (fraction of triangles
kept). Materials, material slots and the Y-up convention survive the Decimate modifier, so the
client can swap levels without touching tints or the visor glow. Prints a line per level with the
triangle count, which the LOD skill's budget check reads.
"""

import sys
from pathlib import Path

import bpy

args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
if not args:
    raise SystemExit("usage: blender -b -P lod.py -- <model.glb> <ratio1> [ratio2 ...]")
SRC = Path(args[0])
RATIOS = [float(r) for r in args[1:]] or [0.5, 0.2]


def clear_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)


def triangles(obj) -> int:
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def main() -> None:
    for level, ratio in enumerate(RATIOS, start=1):
        clear_scene()
        bpy.ops.import_scene.gltf(filepath=str(SRC))
        meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        if not meshes:
            raise SystemExit(f"{SRC}: no mesh")
        bpy.ops.object.select_all(action="DESELECT")
        for obj in meshes:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        if len(meshes) > 1:
            bpy.ops.object.join()
        obj = bpy.context.active_object
        before = triangles(obj)
        # Planar decimation first keeps the blocky silhouette (flat faces merge); collapse does the rest.
        planar = obj.modifiers.new("Planar", "DECIMATE")
        planar.decimate_type = "DISSOLVE"
        planar.angle_limit = 0.08
        bpy.ops.object.modifier_apply(modifier=planar.name)
        collapse = obj.modifiers.new("Collapse", "DECIMATE")
        collapse.decimate_type = "COLLAPSE"
        collapse.ratio = ratio
        bpy.ops.object.modifier_apply(modifier=collapse.name)
        for poly in obj.data.polygons:
            poly.use_smooth = False
        after = triangles(obj)
        # Keep UVs: the baked props2 carry full texture sets (dropping TEXCOORD_0 left far props flat).
        out = SRC.with_name(f"{SRC.stem}_lod{level}.glb")
        bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_apply=True, export_yup=True, export_animations=False, export_texcoords=True)
        print(f"wrote {out} lod{level} ratio={ratio} tris {before}->{after} ({out.stat().st_size} bytes)")


main()
