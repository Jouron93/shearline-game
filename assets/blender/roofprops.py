"""Roof props for SKYHOOK, built and baked headless on Blender 5.2 LTS.
Run:  blender -b -P assets/blender/roofprops.py -- packages/client/public/models/props2 [names...]

Each prop: bevelled primitives in three.js metres with the base on y=0, joined to one mesh, smart
UVs, high-poly twin for the normal bake, colour/roughness/AO/normal baked at 1024, one PBR
material, GLB with textures embedded. Footprints (for the shared sim's PROP_SPECS):
hvac 2.4×1.6 h1.3 · ventstack 0.9×0.9 h2.2 · watertank 2.6×2.6 h3.4 · antenna 0.8×0.8 h4.0 ·
duct 3.0×0.9 h0.9 · pipes 2.0×0.6 h1.0 · skylight 2.2×1.6 h0.7 · acunit 1.1×0.5 h0.9.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402

from skylib import Build, bake_pbr, clear_scene, export_glb, high_poly_copy, material, preview_render, smart_uv  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
OUT = Path(ARGS[0]) if ARGS else Path("props2")
ONLY = set(ARGS[1:])


def mats():
    return {
        "galv": material("Galvanised", (0.66, 0.68, 0.7), roughness=0.45, metallic=0.6, wear=0.35),
        "paint": material("PaintedSteel", (0.42, 0.46, 0.5), roughness=0.55, metallic=0.2, wear=0.5),
        "rust": material("RustedSteel", (0.36, 0.22, 0.14), roughness=0.85, metallic=0.3, wear=0.6),
        "dark": material("DarkMetal", (0.16, 0.17, 0.19), roughness=0.5, metallic=0.5, wear=0.25),
        "rubber": material("Rubber", (0.06, 0.06, 0.07), roughness=0.9, metallic=0.0),
        "grille": material("Grille", (0.2, 0.21, 0.23), roughness=0.6, metallic=0.7),
        "glass": material("Glass", (0.55, 0.7, 0.8), roughness=0.08, metallic=0.1),
        "warn": material("WarningPaint", (0.9, 0.62, 0.1), roughness=0.5, metallic=0.1, wear=0.5),
        "lamp": material("LampGlow", (1.0, 0.65, 0.3), roughness=0.4, emission=3.0),
    }


def hvac(m) -> Build:
    b = Build("hvac")
    b.box("body", (2.4, 1.1, 1.6), (0, 0.65, 0), m["galv"], bevel=0.02)
    b.box("base", (2.5, 0.12, 1.7), (0, 0.06, 0), m["dark"], bevel=0.01)
    body = b.parts[0]
    for i in range(7):  # louvres on the long faces
        b.cut(body, f"lv{i}", (0.08, 0.5, 0.11), (1.2, 0.72, -0.6 + i * 0.2))
        b.cut(body, f"lw{i}", (0.08, 0.5, 0.11), (-1.2, 0.72, -0.6 + i * 0.2))
    b.cyl("fanhood", 0.5, 0.18, (0.5, 1.29, 0), m["dark"], axis="y", verts=32)
    b.torus("fanring", 0.42, 0.03, (0.5, 1.38, 0), m["grille"], axis="y")
    for i in range(6):  # fan blades
        a = i * math.pi / 3
        b.box(f"blade{i}", (0.34, 0.02, 0.1), (0.5 + math.cos(a) * 0.2, 1.33, math.sin(a) * 0.2), m["grille"], bevel=0.003, rot=(0.0, -a, 0.45))
    b.cyl("hub", 0.07, 0.1, (0.5, 1.34, 0), m["dark"], axis="y", verts=16)
    b.box("panel", (0.5, 0.6, 0.02), (-0.6, 0.7, 0.81), m["paint"], bevel=0.005)
    b.box("label", (0.3, 0.12, 0.004), (-0.6, 0.95, 0.822), m["warn"], bevel=0.002)
    b.cyl("pipe1", 0.05, 0.9, (-1.0, 0.55, -0.9), m["rust"], axis="y", verts=14)
    b.cyl("pipe2", 0.05, 0.9, (-0.8, 0.55, -0.9), m["rust"], axis="y", verts=14)
    b.cyl("pipeTop1", 0.05, 0.4, (-1.0, 1.0, -0.7), m["rust"], axis="z", verts=14)
    b.cyl("pipeTop2", 0.05, 0.4, (-0.8, 1.0, -0.7), m["rust"], axis="z", verts=14)
    return b


def ventstack(m) -> Build:
    b = Build("ventstack")
    b.cyl("stack", 0.28, 1.9, (0, 0.95, 0), m["galv"], axis="y", verts=28)
    b.cyl("collar", 0.34, 0.12, (0, 0.06, 0), m["dark"], axis="y", verts=28)
    b.cyl("band", 0.3, 0.08, (0, 1.2, 0), m["rust"], axis="y", verts=28)
    b.cone("cap", 0.5, 0.05, 0.35, (0, 2.05, 0), m["galv"], verts=28)
    b.cyl("capRod", 0.03, 0.4, (0, 1.9, 0), m["dark"], axis="y", verts=10)
    for i in range(3):
        a = i * 2 * math.pi / 3
        b.cyl(f"strut{i}", 0.02, 0.45, (math.cos(a) * 0.22, 1.85, math.sin(a) * 0.22), m["dark"], axis="y", verts=8)
    return b


def watertank(m) -> Build:
    b = Build("watertank")
    for i in range(4):
        a = i * math.pi / 2 + math.pi / 4
        b.box(f"leg{i}", (0.12, 1.1, 0.12), (math.cos(a) * 0.95, 0.55, math.sin(a) * 0.95), m["rust"], bevel=0.01)
        b.box(f"brace{i}", (0.06, 0.06, 1.5), (math.cos(a) * 0.95, 0.5, 0), m["rust"], bevel=0.005, rot=(0, a, 0))
    b.cyl("tank", 1.3, 1.9, (0, 2.05, 0), m["paint"], axis="y", verts=36)
    for y in (1.25, 1.75, 2.35, 2.85):
        b.torus(f"hoop{int(y * 100)}", 1.31, 0.03, (0, y, 0), m["dark"], axis="y")
    b.cone("roof", 1.36, 0.08, 0.45, (0, 3.22, 0), m["galv"], verts=36)
    b.cyl("hatch", 0.25, 0.12, (0.4, 3.3, 0.2), m["dark"], axis="y", verts=16)
    b.cyl("ladder1", 0.03, 2.6, (1.33, 1.7, 0.2), m["dark"], axis="y", verts=8)
    b.cyl("ladder2", 0.03, 2.6, (1.33, 1.7, -0.2), m["dark"], axis="y", verts=8)
    for i in range(8):
        b.cyl(f"rung{i}", 0.02, 0.4, (1.33, 0.6 + i * 0.3, 0), m["dark"], axis="z", verts=8)
    b.cyl("inlet", 0.06, 1.2, (-1.1, 1.6, 0.9), m["rust"], axis="y", verts=12)
    return b


def antenna(m) -> Build:
    b = Build("antenna")
    b.box("base", (0.8, 0.14, 0.8), (0, 0.07, 0), m["dark"], bevel=0.01)
    b.cyl("mast", 0.06, 3.6, (0, 1.9, 0), m["galv"], axis="y", verts=16)
    for i in range(4):
        a = i * math.pi / 2
        b.cyl(f"guy{i}", 0.012, 2.9, (math.cos(a) * 0.3, 1.55, math.sin(a) * 0.3), m["dark"], axis="y", verts=6, rot=(math.cos(a) * 0.2, 0, -math.sin(a) * 0.2))
    b.cyl("dish", 0.45, 0.06, (0.35, 3.0, 0), m["paint"], axis="x", verts=32)
    b.cyl("feed", 0.03, 0.45, (0.6, 3.0, 0), m["dark"], axis="x", verts=8)
    b.box("panel1", (0.25, 0.7, 0.08), (-0.3, 2.3, 0), m["paint"], bevel=0.006)
    b.box("panel2", (0.08, 0.7, 0.25), (0, 2.3, 0.3), m["paint"], bevel=0.006)
    b.cyl("beacon", 0.05, 0.12, (0, 3.75, 0), m["lamp"], axis="y", verts=12)
    return b


def duct(m) -> Build:
    b = Build("duct")
    b.box("run", (3.0, 0.7, 0.7), (0, 0.55, 0), m["galv"], bevel=0.02)
    for i in range(5):
        b.box(f"seam{i}", (0.05, 0.76, 0.76), (-1.2 + i * 0.6, 0.55, 0), m["dark"], bevel=0.004)
    b.box("elbow", (0.76, 0.76, 0.76), (1.7, 0.55, 0), m["galv"], bevel=0.02)
    b.box("riser", (0.7, 0.5, 0.7), (1.7, 1.15, 0), m["galv"], bevel=0.02)
    b.box("grille", (0.5, 0.4, 0.02), (1.7, 1.2, 0.36), m["grille"], bevel=0.003)
    for i in range(6):
        b.cut(b.parts[-1], f"slot{i}", (0.44, 0.03, 0.05), (1.7, 1.03 + i * 0.065, 0.36))
    b.box("foot1", (0.2, 0.2, 0.2), (-1.0, 0.1, 0), m["rubber"], bevel=0.01)
    b.box("foot2", (0.2, 0.2, 0.2), (1.0, 0.1, 0), m["rubber"], bevel=0.01)
    return b


def pipes(m) -> Build:
    b = Build("pipes")
    for i, r in enumerate((0.08, 0.06, 0.1)):
        z = -0.2 + i * 0.2
        b.cyl(f"run{i}", r, 2.0, (0, 0.35 + i * 0.12, z), m["rust" if i != 1 else "paint"], axis="x", verts=16)
        b.cyl(f"up{i}", r, 0.6, (-1.0, 0.65 + i * 0.12, z), m["rust" if i != 1 else "paint"], axis="y", verts=16)
        b.torus(f"flange{i}", r + 0.03, 0.025, (0.4, 0.35 + i * 0.12, z), m["dark"], axis="x")
    b.box("bracket1", (0.1, 0.5, 0.6), (-0.6, 0.25, 0), m["dark"], bevel=0.006)
    b.box("bracket2", (0.1, 0.5, 0.6), (0.6, 0.25, 0), m["dark"], bevel=0.006)
    b.cyl("valve", 0.14, 0.05, (0.2, 0.72, 0.2), m["warn"], axis="y", verts=16)
    return b


def skylight(m) -> Build:
    b = Build("skylight")
    b.box("curb", (2.2, 0.3, 1.6), (0, 0.15, 0), m["paint"], bevel=0.01)
    b.box("frame", (2.1, 0.08, 1.5), (0, 0.34, 0), m["dark"], bevel=0.006)
    b.box("glass", (1.9, 0.04, 1.3), (0, 0.5, 0), m["glass"], bevel=0.004, rot=(math.radians(-12), 0, 0))
    b.box("ridge", (2.1, 0.06, 0.06), (0, 0.66, -0.7), m["dark"], bevel=0.004)
    for x in (-0.6, 0.0, 0.6):
        b.box(f"mullion{int(x * 10)}", (0.04, 0.05, 1.3), (x, 0.5, 0), m["dark"], bevel=0.003, rot=(math.radians(-12), 0, 0))
    return b


def acunit(m) -> Build:
    b = Build("acunit")
    b.box("body", (1.1, 0.75, 0.5), (0, 0.45, 0), m["paint"], bevel=0.015)
    body = b.parts[0]
    for i in range(9):
        b.cut(body, f"fin{i}", (0.9, 0.03, 0.1), (0, 0.2 + i * 0.06, 0.25))
    b.cyl("fan", 0.28, 0.06, (0, 0.5, 0.27), m["grille"], axis="z", verts=32)
    b.cyl("hub", 0.06, 0.08, (0, 0.5, 0.29), m["dark"], axis="z", verts=12)
    b.box("foot1", (0.08, 0.08, 0.5), (-0.45, 0.04, 0), m["rubber"], bevel=0.005)
    b.box("foot2", (0.08, 0.08, 0.5), (0.45, 0.04, 0), m["rubber"], bevel=0.005)
    b.cyl("line1", 0.025, 0.5, (0.6, 0.3, -0.1), m["rust"], axis="y", verts=8)
    b.cyl("line2", 0.02, 0.5, (0.64, 0.3, -0.1), m["rust"], axis="y", verts=8)
    return b


PROPS = {"hvac": hvac, "ventstack": ventstack, "watertank": watertank, "antenna": antenna, "duct": duct, "pipes": pipes, "skylight": skylight, "acunit": acunit}


def main() -> None:
    for name, fn in PROPS.items():
        if ONLY and name not in ONLY:
            continue
        clear_scene()
        m = mats()
        b = fn(m)
        obj = b.join()
        smart_uv(obj)
        hi = high_poly_copy(obj)
        bake_pbr(obj, size=1024, hi=hi)
        export_glb(OUT / f"{name}.glb", [obj])
        preview_render(obj, Path(__file__).resolve().parents[2] / "docs" / "research" / "assets" / f"{name}.png")
        print(f"{name}: tris={sum(len(p.vertices) - 2 for p in obj.data.polygons)}")


if __name__ == "__main__":
    main()
