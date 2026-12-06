"""Prepare a KayKit Adventurers character (CC0, Kay Lousberg) for the arena client.

Run headless:  blender -b -P assets/blender/kaykit_prep.py -- <in.glb> <out.glb>

The source has 15 separate meshes (15 draw calls per figure) and 76 clips (3.6 MB). This joins
the meshes into one skinned mesh on the same armature, keeps the clips the client plays, and
exports a GLB the client can clone with SkeletonUtils (docs/SKYHOOK.md, blender-pipeline skill).
"""

import sys
from pathlib import Path

import bpy

args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
if len(args) < 2:
    raise SystemExit("usage: blender -b -P kaykit_prep.py -- <in.glb> <out.glb>")
SRC, OUT = Path(args[0]), Path(args[1])
KEEP = {"Idle", "Running_A", "Running_Strafe_Left", "Running_Strafe_Right", "Jump_Idle", "Jump_Land", "Death_A", "1H_Ranged_Aiming", "1H_Ranged_Shoot", "Hit_A", "Walking_Backwards"}


def main() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.gltf(filepath=str(SRC))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    arms = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
    if not meshes or not arms:
        raise SystemExit(f"{SRC}: meshes={len(meshes)} armatures={len(arms)}")
    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    body = bpy.context.active_object
    body.name = "Body"
    # Drop every action the client does not play; the exporter writes the rest from the NLA.
    for act in list(bpy.data.actions):
        if act.name not in KEEP:
            bpy.data.actions.remove(act)
    arm = arms[0]
    if arm.animation_data:
        for track in list(arm.animation_data.nla_tracks):
            if not track.strips or track.strips[0].action is None:
                arm.animation_data.nla_tracks.remove(track)
    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT),
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_skins=True,
        export_def_bones=True,
        export_image_format="AUTO",
        export_texcoords=True,
        export_normals=True,
    )
    print(f"wrote {OUT} tris={tris} clips={len(bpy.data.actions)} ({OUT.stat().st_size} bytes)")


main()
