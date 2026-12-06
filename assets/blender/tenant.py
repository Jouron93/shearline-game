"""Build the Tenant: SHEARLINE's player figure, rigged and animated, from primitives.

Run headless:  blender -b -P assets/blender/tenant.py -- packages/client/public/models/tenant.glb

The figure is 1.85 m tall with its feet at the origin and faces +Z (three.js forward for yaw 0),
so the client can drop it where the capsule stood. Materials: "Suit" (the undersuit, tinted per
player at load), "Visor" (emissive amber: visor band, chest stripe, pack cells), "Trim" (dark
armour plates, boots, joints). One skinned mesh, three material slots, an eleven-bone armature
with Idle and Walk actions. Proportions are a 7-head adult with armour over the chest, shoulders,
forearms and shins; joints and knees are separate parts so the walk bends.
"""

import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

OUT = Path(sys.argv[sys.argv.index("--") + 1]) if "--" in sys.argv else Path("tenant.glb")


def clear_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.armatures, bpy.data.actions):
        for item in list(block):
            if item.users == 0:
                block.remove(item)


def material(name: str, rgb: tuple[float, float, float], emission: float = 0.0, roughness: float = 0.75, metallic: float = 0.1):
    mat = bpy.data.materials.new(name)
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission > 0:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission
    return mat


def to_blender(v: Vector) -> Vector:
    """three.js (x, up, forward) -> Blender (x, -forward, up); the glTF exporter maps it back."""
    return Vector((v.x, -v.z, v.y))


def box(name: str, size: Vector, at: Vector, mat_index: int, bevel: float = 0.03, segments: int = 1, smooth: bool = False):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=to_blender(at))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = Vector((size.x, size.z, size.y))
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = min(bevel, min(size) * 0.45)
        mod.segments = segments
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj["mat_index"] = mat_index
    obj["smooth"] = smooth
    return obj


SUIT, VISOR, TRIM = 0, 1, 2

# Part -> bone. Joints belong to the lower limb so knees and elbows bend with the shin/forearm.
BONE_OF = {
    "Helmet": "Head", "Visor": "Head", "Neck": "Head", "Jaw": "Head",
    "Chest": "Torso", "Stripe": "Torso", "ShoulderL": "Torso", "ShoulderR": "Torso", "Pack": "Torso",
    "CellL": "Torso", "CellR": "Torso", "Abdomen": "Torso",
    "Belt": "Hips", "Holster": "Hips", "Saw": "Hips",
    "UpperArmL": "ArmL", "UpperArmR": "ArmR",
    "ElbowL": "ForeL", "ForeArmL": "ForeL", "HandL": "ForeL",
    "ElbowR": "ForeR", "ForeArmR": "ForeR", "HandR": "ForeR",
    "ThighL": "LegL", "ThighR": "LegR",
    "KneeL": "ShinL", "ShinL": "ShinL", "BootL": "ShinL",
    "KneeR": "ShinR", "ShinR": "ShinR", "BootR": "ShinR",
}

# Bone: head, tail (three.js coordinates, metres) and parent. Heads sit at the joints.
BONES = {
    "Hips": ((0.0, 0.86, 0.0), (0.0, 0.98, 0.0), None),
    "Torso": ((0.0, 0.98, 0.0), (0.0, 1.46, 0.0), "Hips"),
    "Head": ((0.0, 1.46, 0.0), (0.0, 1.86, 0.0), "Torso"),
    "ArmL": ((-0.34, 1.40, 0.0), (-0.34, 1.06, 0.0), "Torso"),
    "ForeL": ((-0.34, 1.06, 0.0), (-0.34, 0.72, 0.03), "ArmL"),
    "ArmR": ((0.34, 1.40, 0.0), (0.34, 1.06, 0.0), "Torso"),
    "ForeR": ((0.34, 1.06, 0.0), (0.34, 0.72, 0.03), "ArmR"),
    "LegL": ((-0.12, 0.86, 0.0), (-0.12, 0.50, 0.0), "Hips"),
    "ShinL": ((-0.12, 0.50, 0.0), (-0.12, 0.0, 0.0), "LegL"),
    "LegR": ((0.12, 0.86, 0.0), (0.12, 0.50, 0.0), "Hips"),
    "ShinR": ((0.12, 0.50, 0.0), (0.12, 0.0, 0.0), "LegR"),
}


def build() -> bpy.types.Object:
    suit = material("Suit", (0.82, 0.78, 0.70), roughness=0.7)
    visor = material("Visor", (1.0, 0.60, 0.14), emission=3.0, roughness=0.3)
    trim = material("Trim", (0.10, 0.10, 0.12), roughness=0.55, metallic=0.35)

    V = Vector
    parts = []
    # Head: a rounded helmet, a wrapped visor band, a jaw guard, a short neck.
    parts.append(box("Helmet", V((0.30, 0.30, 0.32)), V((0.0, 1.66, 0.0)), TRIM, bevel=0.09, segments=3, smooth=True))
    parts.append(box("Visor", V((0.25, 0.09, 0.08)), V((0.0, 1.68, 0.14)), VISOR, bevel=0.025, segments=2, smooth=True))
    parts.append(box("Jaw", V((0.22, 0.08, 0.12)), V((0.0, 1.55, 0.09)), TRIM, bevel=0.03, segments=2, smooth=True))
    parts.append(box("Neck", V((0.13, 0.08, 0.13)), V((0.0, 1.47, 0.0)), SUIT, bevel=0.02))
    # Torso: chest plate over the suit, a light stripe, pauldrons, abdomen, belt.
    parts.append(box("Chest", V((0.46, 0.34, 0.30)), V((0.0, 1.28, 0.02)), TRIM, bevel=0.05, segments=2, smooth=True))
    parts.append(box("Stripe", V((0.18, 0.025, 0.02)), V((0.0, 1.37, 0.175)), VISOR, bevel=0.0))
    parts.append(box("ShoulderL", V((0.19, 0.14, 0.23)), V((-0.33, 1.40, 0.0)), TRIM, bevel=0.05, segments=2, smooth=True))
    parts.append(box("ShoulderR", V((0.19, 0.14, 0.23)), V((0.33, 1.40, 0.0)), TRIM, bevel=0.05, segments=2, smooth=True))
    parts.append(box("Abdomen", V((0.34, 0.20, 0.24)), V((0.0, 1.02, 0.0)), SUIT, bevel=0.03))
    parts.append(box("Belt", V((0.40, 0.12, 0.28)), V((0.0, 0.90, 0.0)), TRIM, bevel=0.03))
    # Pack with two glowing cells.
    parts.append(box("Pack", V((0.36, 0.36, 0.14)), V((0.0, 1.24, -0.22)), TRIM, bevel=0.03, segments=2))
    parts.append(box("CellL", V((0.06, 0.16, 0.03)), V((-0.10, 1.24, -0.30)), VISOR, bevel=0.0))
    parts.append(box("CellR", V((0.06, 0.16, 0.03)), V((0.10, 1.24, -0.30)), VISOR, bevel=0.0))
    # Arms: suit upper arm, rubber elbow, armoured forearm, hand.
    for side, sx in (("L", -1.0), ("R", 1.0)):
        parts.append(box(f"UpperArm{side}", V((0.12, 0.30, 0.13)), V((sx * 0.34, 1.23, 0.0)), SUIT, bevel=0.03))
        parts.append(box(f"Elbow{side}", V((0.11, 0.08, 0.11)), V((sx * 0.34, 1.06, 0.0)), TRIM, bevel=0.02))
        parts.append(box(f"ForeArm{side}", V((0.12, 0.26, 0.13)), V((sx * 0.34, 0.90, 0.02)), TRIM, bevel=0.03, segments=2))
        parts.append(box(f"Hand{side}", V((0.09, 0.10, 0.09)), V((sx * 0.34, 0.74, 0.03)), SUIT, bevel=0.02))
    # Legs: suit thigh, knee plate, armoured shin, boot.
    for side, sx in (("L", -1.0), ("R", 1.0)):
        parts.append(box(f"Thigh{side}", V((0.16, 0.34, 0.18)), V((sx * 0.12, 0.70, 0.0)), SUIT, bevel=0.03))
        parts.append(box(f"Knee{side}", V((0.15, 0.10, 0.16)), V((sx * 0.12, 0.51, 0.03)), TRIM, bevel=0.03, segments=2))
        parts.append(box(f"Shin{side}", V((0.14, 0.30, 0.16)), V((sx * 0.12, 0.33, 0.0)), TRIM, bevel=0.03, segments=2))
        parts.append(box(f"Boot{side}", V((0.15, 0.12, 0.25)), V((sx * 0.12, 0.06, 0.03)), TRIM, bevel=0.03))
    # The saw on the right hip: the verb, visible from across the tower.
    parts.append(box("Holster", V((0.05, 0.22, 0.10)), V((0.26, 0.86, 0.06)), TRIM, bevel=0.0))
    parts.append(box("Saw", V((0.03, 0.30, 0.13)), V((0.29, 0.84, 0.06)), SUIT, bevel=0.0))

    # One vertex group per part, named after the bone that will carry it. Groups survive the
    # join, so the armature modifier finds them on the single figure mesh.
    for obj in parts:
        vg = obj.vertex_groups.new(name=BONE_OF[obj.name])
        vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
    # Assign materials per part, then join.
    for obj in parts:
        obj.data.materials.append(suit)
        obj.data.materials.append(visor)
        obj.data.materials.append(trim)
        smooth = bool(obj["smooth"])
        for poly in obj.data.polygons:
            poly.material_index = int(obj["mat_index"])
            poly.use_smooth = smooth
    bpy.ops.object.select_all(action="DESELECT")
    for obj in parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    figure = bpy.context.active_object
    figure.name = "Tenant"
    for key in list(figure.keys()):
        del figure[key]
    return figure


def rig(figure: bpy.types.Object) -> bpy.types.Object:
    """The armature; the figure's vertex groups bind each part to one bone."""
    data = bpy.data.armatures.new("TenantRig")
    arm = bpy.data.objects.new("Armature", data)
    bpy.context.collection.objects.link(arm)
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    made = {}
    for name, (head, tail, parent) in BONES.items():
        b = data.edit_bones.new(name)
        b.head = to_blender(Vector(head))
        b.tail = to_blender(Vector(tail))
        b.use_connect = False
        if parent:
            b.parent = made[parent]
        made[name] = b
    bpy.ops.object.mode_set(mode="OBJECT")
    figure.parent = arm
    mod = figure.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    return arm


def animate(arm: bpy.types.Object) -> None:
    """Idle (3 s breath) and Walk (1 s, two strides, knees and elbows bend) as Actions on NLA tracks."""
    scene = bpy.context.scene
    scene.render.fps = 24
    arm.animation_data_create()
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"

    def action(name: str, frames: range, pose):
        act = bpy.data.actions.new(name)
        arm.animation_data.action = act
        for f in frames:
            scene.frame_set(f)
            rots, locs = pose(f)
            for bone, rot in rots.items():
                pb = arm.pose.bones[bone]
                pb.rotation_euler = rot
                pb.keyframe_insert("rotation_euler", frame=f)
            for bone, loc in locs.items():
                pb = arm.pose.bones[bone]
                pb.location = loc
                pb.keyframe_insert("location", frame=f)
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, int(act.frame_range[0]), act)
        arm.animation_data.action = None

    r = math.radians

    def walk(f: int):
        ph = 2 * math.pi * f / 24
        s = math.sin(ph)
        # Thighs swing ±32°; the knee bends as the leg swings forward and straightens at contact.
        knee_l = -r(50) * max(0.0, math.sin(ph + 0.9))
        knee_r = -r(50) * max(0.0, math.sin(ph + math.pi + 0.9))
        arm_swing = r(22) * s
        rots = {
            "LegL": (r(32) * s, 0.0, 0.0), "LegR": (-r(32) * s, 0.0, 0.0),
            "ShinL": (knee_l, 0.0, 0.0), "ShinR": (knee_r, 0.0, 0.0),
            "ArmL": (-arm_swing, 0.0, 0.0), "ArmR": (arm_swing, 0.0, 0.0),
            "ForeL": (-r(25) - r(15) * max(0.0, -s), 0.0, 0.0), "ForeR": (-r(25) - r(15) * max(0.0, s), 0.0, 0.0),
            "Torso": (r(5), 0.0, r(3) * s), "Head": (r(-4), 0.0, 0.0),
            "Hips": (0.0, r(4) * s, 0.0),
        }
        # The hips dip at each foot contact: twice per cycle, 3 cm, along the bone (up).
        locs = {"Hips": (0.0, -0.03 * (0.5 - 0.5 * math.cos(2 * ph)), 0.0)}
        return rots, locs

    def idle(f: int):
        ph = 2 * math.pi * f / 72
        breath = r(2) * math.sin(ph)
        rots = {
            "Torso": (breath, 0.0, 0.0), "Head": (-breath * 0.5, 0.0, r(3) * math.sin(ph * 0.5)),
            "ArmL": (breath * 0.6, 0.0, r(4)), "ArmR": (breath * 0.6, 0.0, r(-4)),
            "ForeL": (-r(18), 0.0, 0.0), "ForeR": (-r(18), 0.0, 0.0),
            "LegL": (0.0, 0.0, r(2)), "LegR": (0.0, 0.0, r(-2)), "ShinL": (0.0, 0.0, 0.0), "ShinR": (0.0, 0.0, 0.0),
            "Hips": (0.0, 0.0, 0.0),
        }
        return rots, {"Hips": (0.0, 0.0, 0.0)}

    action("Walk", range(0, 25, 3), walk)
    action("Idle", range(0, 73, 12), idle)
    scene.frame_set(0)


def main() -> None:
    clear_scene()
    figure = build()
    arm = rig(figure)
    animate(arm)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT),
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_skins=True,
        export_def_bones=True,
        export_normals=True,
        export_texcoords=False,
    )
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")


main()
