"""SKYHOOK first-person viewmodel: a hook rifle with gloved hands, built from bevelled primitives
and baked (colour, roughness, AO, normal) through skylib on Blender 5.2 LTS.
Run headless:  blender -b -P assets/blender/viewmodel.py -- packages/client/public/models/viewmodel/rifle.glb

Authored in three.js camera space: x right, y up, the muzzle toward -z, real scale (0.95 m long),
grip at the origin so the client places the group once. Empties: Muzzle (flash, tracers),
HookSocket (the rope leaves here), Eject (brass). One baked material; the rifle and the hands are
one mesh (one draw call).
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from skylib import Build, bake_pbr, clear_scene, export_glb, high_poly_copy, material, preview_render, smart_uv  # noqa: E402

OUT = Path(sys.argv[sys.argv.index("--") + 1]) if "--" in sys.argv else Path("rifle.glb")


def build() -> Build:
    gun = material("Gunmetal", (0.16, 0.17, 0.2), roughness=0.38, metallic=0.75, wear=0.4)
    poly = material("Polymer", (0.09, 0.09, 0.1), roughness=0.72, metallic=0.05, wear=0.3)
    glow = material("Glow", (1.0, 0.55, 0.2), emission=3.0, roughness=0.4)
    lens = material("Lens", (0.2, 0.9, 1.0), emission=4.0, roughness=0.2)
    glove = material("Glove", (0.17, 0.18, 0.21), roughness=0.75, metallic=0.0, wear=0.35)
    cuff = material("Cuff", (0.13, 0.15, 0.2), roughness=0.7, metallic=0.05, wear=0.3)
    b = Build("rifle")
    r = math.radians

    # Receiver and upper.
    b.box("Receiver", (0.075, 0.11, 0.42), (0, 0.0, -0.05), gun, bevel=0.008)
    b.box("Rail", (0.03, 0.018, 0.4), (0, 0.064, -0.12), gun, bevel=0.003)
    for i in range(12):
        b.box(f"Tooth{i}", (0.032, 0.006, 0.012), (0, 0.075, 0.04 - i * 0.03), gun, bevel=0.001, segments=1)
    b.box("EjectPort", (0.004, 0.03, 0.07), (0.0395, 0.015, -0.02), poly, bevel=0.001, segments=1)
    b.box("ChargingHandle", (0.05, 0.015, 0.03), (0.0, 0.05, 0.17), gun, bevel=0.003)
    b.box("Selector", (0.012, 0.03, 0.012), (-0.042, -0.01, 0.1), gun, bevel=0.002)

    # Handguard with vent cuts, barrel, gas block, muzzle brake.
    hg = b.box("Handguard", (0.068, 0.078, 0.34), (0, -0.004, -0.44), poly, bevel=0.006)
    for i in range(6):
        z = -0.32 - i * 0.045
        b.cut(hg, f"ventL{i}", (0.02, 0.03, 0.028), (-0.034, 0.0, z))
        b.cut(hg, f"ventR{i}", (0.02, 0.03, 0.028), (0.034, 0.0, z))
        b.cut(hg, f"ventT{i}", (0.03, 0.02, 0.028), (0.0, 0.039, z))
    b.cyl("Barrel", 0.013, 0.34, (0, 0.016, -0.76), gun, axis="z")
    b.cyl("BarrelInner", 0.008, 0.02, (0, 0.016, -0.925), poly, axis="z")
    mb = b.box("MuzzleBrake", (0.034, 0.034, 0.07), (0, 0.016, -0.9), gun, bevel=0.004)
    for i in range(3):
        b.cut(mb, f"brake{i}", (0.05, 0.008, 0.008), (0, 0.03, -0.88 - i * 0.018))
    b.box("GasBlock", (0.03, 0.04, 0.05), (0, 0.045, -0.66), gun, bevel=0.003)
    b.box("FrontSight", (0.008, 0.035, 0.01), (0, 0.085, -0.66), gun, bevel=0.001, segments=1)

    # Optic: red dot on the rail.
    b.box("OpticBase", (0.034, 0.02, 0.08), (0, 0.084, -0.16), gun, bevel=0.003)
    b.box("OpticHood", (0.036, 0.046, 0.05), (0, 0.117, -0.175), gun, bevel=0.004)
    b.box("OpticLens", (0.026, 0.032, 0.004), (0, 0.118, -0.148), lens, bevel=0.001, segments=1)
    b.box("OpticGlass", (0.026, 0.032, 0.003), (0, 0.118, -0.2), poly, bevel=0.001, segments=1)

    # Magazine, well, grip, trigger guard, stock.
    b.box("MagWell", (0.062, 0.05, 0.1), (0, -0.075, -0.14), gun, bevel=0.004)
    b.box("Magazine", (0.04, 0.2, 0.09), (0.0, -0.2, -0.125), poly, bevel=0.005, rot=(r(-8), 0, 0))
    b.box("MagBase", (0.046, 0.016, 0.1), (0.0, -0.3, -0.11), gun, bevel=0.003)
    b.box("Grip", (0.038, 0.15, 0.06), (0.0, -0.125, 0.06), poly, bevel=0.006, rot=(r(-18), 0, 0))
    b.box("TriggerGuard", (0.03, 0.006, 0.09), (0, -0.075, -0.03), gun, bevel=0.001, segments=1)
    b.box("Trigger", (0.008, 0.035, 0.008), (0, -0.065, -0.02), gun, bevel=0.001, segments=1)
    b.box("StockTube", (0.04, 0.045, 0.2), (0, 0.0, 0.27), gun, bevel=0.004)
    b.box("Stock", (0.05, 0.1, 0.16), (0, -0.015, 0.36), poly, bevel=0.008)
    b.box("ButtPad", (0.054, 0.112, 0.025), (0, -0.015, 0.45), gun, bevel=0.004)
    b.box("CheekRest", (0.052, 0.02, 0.14), (0, 0.045, 0.34), poly, bevel=0.004)

    # The hook launcher under the handguard, with an orange ring and the rope socket.
    b.cyl("Launcher", 0.024, 0.2, (0, -0.062, -0.5), gun, axis="z")
    b.cyl("LauncherRing", 0.027, 0.012, (0, -0.062, -0.57), glow, axis="z")
    b.cyl("LauncherMouth", 0.018, 0.03, (0, -0.062, -0.605), poly, axis="z")
    b.box("LauncherMount", (0.03, 0.03, 0.06), (0, -0.038, -0.46), gun, bevel=0.003)
    b.box("AccentStrip", (0.004, 0.016, 0.22), (0.0395, 0.0, -0.05), glow, bevel=0.001, segments=1)
    b.box("AccentStripL", (0.004, 0.016, 0.22), (-0.0395, 0.0, -0.05), glow, bevel=0.001, segments=1)

    # Right hand on the grip, left hand under the handguard, forearms back toward the camera.
    b.box("PalmR", (0.078, 0.085, 0.07), (0.0, -0.13, 0.085), glove, bevel=0.012, segments=3)
    for i in range(4):
        b.box(f"FingerR{i}", (0.07, 0.017, 0.016), (0.0, -0.095 - i * 0.021, 0.028), glove, bevel=0.005)
        b.box(f"FingerTipR{i}", (0.07, 0.017, 0.016), (0.0, -0.095 - i * 0.021, 0.015), glove, bevel=0.005)
    b.box("ThumbR", (0.02, 0.05, 0.02), (-0.045, -0.095, 0.075), glove, bevel=0.006)
    b.box("WristR", (0.075, 0.075, 0.06), (0.0, -0.17, 0.13), cuff, bevel=0.01, rot=(r(-30), 0, 0))
    b.box("ForearmR", (0.07, 0.07, 0.3), (0.05, -0.27, 0.28), glove, bevel=0.015, segments=3, rot=(r(-35), r(-12), 0))
    b.box("PalmL", (0.085, 0.045, 0.1), (-0.01, -0.07, -0.42), glove, bevel=0.012, segments=3)
    for i in range(4):
        b.box(f"FingerL{i}", (0.016, 0.07, 0.018), (-0.046, -0.02, -0.455 + i * 0.022), glove, bevel=0.005)
    b.box("ThumbL", (0.02, 0.02, 0.06), (0.04, -0.035, -0.39), glove, bevel=0.006)
    b.box("WristL", (0.075, 0.06, 0.06), (-0.02, -0.1, -0.36), cuff, bevel=0.01, rot=(r(25), 0, 0))
    b.box("ForearmL", (0.07, 0.07, 0.3), (-0.03, -0.2, -0.22), glove, bevel=0.015, segments=3, rot=(r(32), r(10), 0))

    b.empty("Muzzle", (0, 0.016, -0.94))
    b.empty("HookSocket", (0, -0.062, -0.62))
    b.empty("Eject", (0.045, 0.02, -0.02))
    return b


def main() -> None:
    clear_scene()
    b = build()
    obj = b.join()
    smart_uv(obj, margin=0.01)
    hi = high_poly_copy(obj, bevel_width=0.004, segments=4)
    bake_pbr(obj, size=2048, hi=hi, cage_extrusion=0.012, ao_samples=96)
    export_glb(OUT, [obj, *b.empties])
    preview_render(obj, Path(__file__).resolve().parents[2] / "docs" / "research" / "assets" / "rifle.png")
    print(f"rifle: tris={sum(len(p.vertices) - 2 for p in obj.data.polygons)}")


if __name__ == "__main__":
    main()
