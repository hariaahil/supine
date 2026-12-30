"""Storyboard normalization and safe Blender scene-card generation.

The renderer accepts data, never executable code from the AI planner. It turns each
storyboard scene into a small reusable 3D explainer composition.
"""
from __future__ import annotations

import re
from typing import Any

MAX_SCENES = 24
MAX_NARRATION_CHARS = 12_000
MAX_DESCRIPTION_CHARS = 700


def _text(value: Any, limit: int, fallback: str = "") -> str:
    if not isinstance(value, str):
        return fallback
    value = re.sub(r"\s+", " ", value).strip()
    return value[:limit] if value else fallback


def resolution_for_aspect_ratio(aspect_ratio: str) -> tuple[int, int]:
    return {
        "16:9": (1280, 720),
        "9:16": (720, 1280),
        "1:1": (960, 960),
    }.get(aspect_ratio, (1280, 720))


def _category(text: str) -> str:
    value = text.lower()
    rules = (
        ("aircraft", ("aircraft", "airplane", "aeroplane", "wing", "flight", "aviation")),
        ("engine", ("engine", "turbine", "motor", "combustion", "propeller")),
        ("molecule", ("molecule", "atom", "chemical", "chemistry", "electron", "bond")),
        ("planet", ("planet", "solar system", "orbit", "earth", "moon", "space")),
        ("cell", ("cell", "biology", "organ", "mitochondria", "nucleus", "membrane")),
        ("computer", ("computer", "processor", "chip", "circuit", "transistor", "data")),
        ("structure", ("bridge", "building", "architecture", "beam", "structure", "tower")),
        ("flow", ("flow", "airflow", "fluid", "pressure", "current", "pipeline", "network")),
    )
    for category, words in rules:
        if any(word in value for word in words):
            return category
    return "concept"


def normalize_storyboard(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Return bounded scene data safe to pass to Blender and FFmpeg."""
    raw = payload.get("storyboard")
    is_narrative = payload.get("production_mode") == "narrative" or isinstance(payload.get("story_bible"), dict)
    fallback_narration = _text(payload.get("narration"), MAX_NARRATION_CHARS)
    if not isinstance(raw, list) or not raw:
        raw = [{
            "scene": 1,
            "duration_seconds": 10,
            "narration": fallback_narration,
            "visual_description": _text(payload.get("title"), 160, "A conceptual 3D explanation"),
        }]
    if len(raw) > MAX_SCENES:
        raise ValueError(f"Storyboard has {len(raw)} scenes; the local renderer supports at most {MAX_SCENES} per video.")

    scenes: list[dict[str, Any]] = []
    for index, item in enumerate(raw, start=1):
        if not isinstance(item, dict):
            raise ValueError(f"Storyboard scene {index} must be an object.")
        narration = _text(item.get("narration"), 2_000)
        description = _text(item.get("visual_description"), MAX_DESCRIPTION_CHARS)
        title = _text(item.get("title"), 100)
        if not title:
            basis = description or narration or f"Scene {index}"
            words = basis.split()
            title = " ".join(words[:7]).rstrip(".,:;")
            if len(title) > 64:
                title = title[:61].rstrip() + "..."
        if not description:
            description = title
        if not narration and fallback_narration and len(raw) == 1:
            narration = fallback_narration
        if not narration:
            raise ValueError(f"Storyboard scene {index} has no narration. Add a narration line for every scene.")
        try:
            duration = float(item.get("duration_seconds", 8))
        except (TypeError, ValueError):
            duration = 8.0
        if not 1 <= duration <= 180:
            raise ValueError(f"Storyboard scene {index} duration must be between 1 and 180 seconds.")
        raw_characters = item.get("characters")
        characters = []
        if isinstance(raw_characters, list):
            for character in raw_characters[:8]:
                character_id = re.sub(r"[^a-z0-9_-]", "", str(character).casefold())[:64]
                if character_id and character_id not in characters:
                    characters.append(character_id)
        scenes.append({
            "scene": index,
            "title": title[:100],
            "narration": narration,
            "visual_description": description,
            "duration_seconds": duration,
            "camera": _text(item.get("camera"), 300, "Slow, clear establishing view"),
            "motion": _text(item.get("motion"), 300, "Subtle camera movement with clearly labeled visual emphasis"),
            "transition": _text(item.get("transition"), 200, "Clean cut"),
            "characters": characters,
            "continuity": _text(item.get("continuity"), 500),
            "location": _text(item.get("location"), 200),
            "time_of_day": _text(item.get("time_of_day"), 100),
            "render_mode": "narrative" if is_narrative or characters else "conceptual",
            "category": "epic" if is_narrative or characters else _category(" ".join((title, description, narration))),
        })
    return scenes


BLENDER_SCRIPT = r'''
import bpy, json, math, sys
from pathlib import Path
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:]
spec_path = Path(args[0])
data = json.loads(spec_path.read_text(encoding="utf-8"))
width, height = int(data["width"]), int(data["height"])
portrait = height > width
view_width = 18.0 if not portrait else 18.0 * width / height
view_height = 18.0 if portrait else 18.0 * height / width
LAYOUT_CX, LAYOUT_CY = ((0.0, -2.0) if portrait else (3.8, -0.2))

def material(name, color, metallic=0.0, emission=0.0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1.0)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = 0.3
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*color, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission
    return mat

def cube(name, location, scale, mat, bevel=0.08):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if bevel:
        mod = obj.modifiers.new("Manufactured edges", "BEVEL")
        mod.width = bevel
        mod.segments = 3
    return obj

def sphere(name, location, radius, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=radius, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return obj

def cylinder(name, location, radius, depth, mat, rotation=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=radius, depth=depth, location=location, rotation=rotation)
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(mat)
    bevel = obj.modifiers.new("Edge highlight", "BEVEL")
    bevel.width = min(0.06, radius * 0.15)
    bevel.segments = 2
    return obj

def bond(name, start, end, radius, mat):
    a, b = Vector(start), Vector(end)
    direction = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=radius, depth=direction.length, location=(a + b) / 2)
    obj = bpy.context.object
    obj.name = name
    obj.rotation_euler = direction.to_track_quat("Z", "Y").to_euler()
    obj.data.materials.append(mat)
    return obj

def text_obj(body, location, size, mat, name):
    curve = bpy.data.curves.new(name, type="FONT")
    curve.body = body
    curve.size = size
    curve.extrude = 0.002
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.data.materials.append(mat)
    return obj

def wrap_text(value, max_chars=40, max_lines=3):
    words = value.split()
    lines, line = [], ""
    for word in words:
        candidate = (line + " " + word).strip()
        if len(candidate) > max_chars and line:
            lines.append(line)
            line = word
        else:
            line = candidate
        if len(lines) == max_lines:
            break
    if line and len(lines) < max_lines:
        lines.append(line)
    return "\n".join(lines)

def make_motif(category, metal, blue, cyan, orange):
    cx, cy = LAYOUT_CX, LAYOUT_CY
    if category == "aircraft":
        cylinder("Fuselage", (cx, cy, 0.7), 0.34, 5.4, metal, (0, math.pi / 2, 0))
        cube("Main wing", (cx, cy, 0.65), (1.0, 5.4, 0.13), blue, 0.04)
        cube("Horizontal stabilizer", (cx - 2.1, cy, 0.7), (0.75, 2.1, 0.10), metal, 0.03)
        cube("Vertical tail", (cx - 2.2, cy, 1.05), (0.65, 0.12, 0.7), orange, 0.03)
        for offset in (-1.25, 1.25):
            cylinder("Turbofan nacelle", (cx + 0.4, cy + offset, 0.2), 0.34, 1.0, metal, (0, math.pi / 2, 0))
            cylinder("Fan intake", (cx + 0.92, cy + offset, 0.2), 0.26, 0.05, cyan, (0, math.pi / 2, 0))
    elif category == "engine":
        cylinder("Engine core", (cx, cy, 0.5), 1.0, 3.0, metal, (math.pi / 2, 0, 0))
        for y in (-1.0, -0.35, 0.35, 1.0):
            cylinder("Turbine stage", (cx, cy + y, 0.5), 0.82, 0.10, blue, (math.pi / 2, 0, 0))
        for a in range(8):
            angle = a * math.tau / 8
            bond("Fan blade", (cx, cy - 1.15, 0.5),
                 (cx + math.cos(angle) * 0.72, cy - 1.15, 0.5 + math.sin(angle) * 0.72), 0.045, orange)
    elif category == "molecule":
        points = [(cx - 1.2, cy, 0.6), (cx, cy + 0.9, 0.6), (cx + 1.2, cy, 0.6),
                  (cx, cy - 1.0, 0.6), (cx, cy, 1.55)]
        for i, j in ((0, 1), (1, 2), (2, 3), (3, 0), (0, 4), (1, 4), (2, 4), (3, 4)):
            bond("Molecular bond", points[i], points[j], 0.08, metal)
        for i, point in enumerate(points):
            sphere("Atom", point, 0.33 if i else 0.42, cyan if i % 2 else orange)
    elif category == "planet":
        sphere("Planet", (cx, cy, 0.9), 1.15, blue)
        bpy.ops.mesh.primitive_torus_add(major_radius=1.65, minor_radius=0.055, major_segments=80, minor_segments=12,
                                         location=(cx, cy, 0.95), rotation=(0.25, 0.18, 0.2))
        bpy.context.object.data.materials.append(cyan)
        sphere("Orbiting moon", (cx + 2.0, cy + 0.8, 0.7), 0.28, orange)
        for i in range(4):
            a = i * math.tau / 4
            sphere("Orbital marker", (cx + math.cos(a) * 2.3, cy + math.sin(a) * 1.4, 0.55), 0.07, metal)
    elif category == "cell":
        sphere("Cell membrane", (cx, cy, 0.7), 1.55, cyan)
        sphere("Nucleus", (cx + 0.15, cy - 0.1, 1.15), 0.65, orange)
        for i in range(7):
            a = i * math.tau / 7
            sphere("Organelle", (cx + math.cos(a) * 1.0, cy + math.sin(a) * 0.95, 1.0), 0.19, blue)
    elif category == "computer":
        cube("Processor", (cx, cy, 0.65), (2.1, 2.1, 0.65), blue, 0.15)
        cube("Chip core", (cx, cy, 1.05), (1.0, 1.0, 0.18), cyan, 0.07)
        for side in (-1, 1):
            for n in range(5):
                offset = (n - 2) * 0.34
                bond("Circuit trace", (cx + side * 1.15, cy + offset, 0.55),
                     (cx + side * 1.9, cy + offset, 0.55), 0.035, orange)
                bond("Circuit trace", (cx + offset, cy + side * 1.15, 0.55),
                     (cx + offset, cy + side * 1.9, 0.55), 0.035, orange)
    elif category == "structure":
        for x in (-0.9, 0, 0.9):
            cylinder("Support column", (cx + x, cy, 1.35), 0.12, 2.5, metal)
        cube("Deck", (cx, cy, 2.65), (3.2, 0.6, 0.2), blue, 0.05)
        for x in (-1.0, -0.5, 0, 0.5, 1.0):
            bond("Truss", (cx + x, cy, 0.25), (cx + x + 0.5, cy, 2.5), 0.045, orange)
    elif category == "flow":
        for row in range(3):
            y = cy + (row - 1) * 0.75
            for col in range(4):
                x = cx - 1.7 + col * 1.05
                sphere("Flow marker", (x, y, 0.6), 0.14, cyan if col % 2 else orange)
            bond("Flow line", (cx - 1.6, y, 0.6), (cx + 1.7, y, 0.6), 0.035, metal)
        for col in range(3):
            x = cx - 1.0 + col * 1.05
            bond("Flow direction", (x, cy, 0.85), (x + 0.6, cy, 0.85), 0.05, orange)
    else:
        for i, x in enumerate((-1.5, 0, 1.5)):
            cube("Concept component", (cx + x, cy, 0.65), (0.9, 1.1, 0.9), blue if i != 1 else cyan, 0.12)
            sphere("Concept node", (cx + x, cy, 1.25), 0.19, orange)
        bond("Concept relationship", (cx - 1.0, cy, 0.7), (cx - 0.5, cy, 0.7), 0.06, metal)
        bond("Concept relationship", (cx + 0.5, cy, 0.7), (cx + 1.0, cy, 0.7), 0.06, metal)

def build_scene(item):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.film_transparent = False
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "Standard"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    scene.world.color = (0.012, 0.022, 0.045)

    navy = material("Midnight background", (0.012, 0.022, 0.045))
    metal = material("Titanium", (0.45, 0.58, 0.72), 0.65)
    blue = material("Deep blue", (0.035, 0.20, 0.52), 0.35, 0.12)
    cyan = material("Cyan accent", (0.02, 0.65, 0.82), 0.15, 0.35)
    orange = material("Amber accent", (1.0, 0.34, 0.08), 0.05, 0.25)
    white = material("White type", (0.92, 0.96, 1.0), 0, 0.35)
    muted = material("Muted type", (0.43, 0.62, 0.77), 0, 0.25)

    cube("Backdrop", (0, 0, -0.9), (view_width + 0.5, view_height + 0.5, 0.25), navy, 0.2)
    if portrait:
        cube("Header rule", (-2.2, 7.55, -0.68), (4.2, 0.035, 0.025), cyan, 0.01)
        text_obj("FRAMEFORGE  /  TECHNICAL EXPLAINER", (-4.45, 7.9, -0.55), 0.17, muted, "Brand")
        text_obj(wrap_text(item["title"][:100], 19, 3), (-4.45, 5.9, -0.55), 0.43, white, "Scene title")
        text_obj(wrap_text(item["visual_description"][:220], 26, 5), (-4.45, 3.55, -0.55), 0.24, muted, "Visual description")
        text_obj("CONCEPTUAL 3D ILLUSTRATION  /  NOT A PHYSICS SIMULATION",
                 (-4.45, -7.35, -0.55), 0.12, muted, "Accuracy note")
        text_obj("SCENE " + str(item["scene"]).zfill(2), (-4.45, -8.05, -0.55), 0.16, cyan, "Scene number")
    else:
        cube("Header rule", (-4.0, 3.85, -0.68), (7.5, 0.035, 0.025), cyan, 0.01)
        text_obj("FRAMEFORGE  /  TECHNICAL EXPLAINER", (-7.9, 4.15, -0.55), 0.22, muted, "Brand")
        text_obj(wrap_text(item["title"][:100], 25, 2), (-7.9, 2.9, -0.55), 0.48, white, "Scene title")
        text_obj(wrap_text(item["visual_description"][:220], 37, 4), (-7.9, 0.35, -0.55), 0.26, muted, "Visual description")
        text_obj("CONCEPTUAL 3D ILLUSTRATION  /  NOT A PHYSICS SIMULATION",
                 (-7.9, -3.95, -0.55), 0.14, muted, "Accuracy note")
        text_obj("SCENE " + str(item["scene"]).zfill(2), (-7.9, -4.45, -0.55), 0.18, cyan, "Scene number")

    # Render a reusable, data-selected visual motif. No model-generated code is executed.
    make_motif(item["category"], metal, blue, cyan, orange)

    bpy.ops.object.light_add(type="AREA", location=(0, -2, 13))
    bpy.context.object.data.energy = 2600
    bpy.context.object.data.shape = "DISK"
    bpy.context.object.data.size = 11
    bpy.ops.object.camera_add(location=(0, -1.0, 22))
    cam = bpy.context.object
    cam.rotation_euler = (Vector((0, 0, 0)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 18
    scene.camera = cam
    scene.render.filepath = item["image_path"]
    scene.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True)

for scene_spec in data["scenes"]:
    build_scene(scene_spec)
'''


def blender_payload(
    scenes: list[dict[str, Any]],
    width: int,
    height: int,
    image_paths: list[str],
    story_bible: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return {
        "width": width,
        "height": height,
        "story_bible": story_bible or {},
        "scenes": [
            {**scene, "image_path": image_paths[index]}
            for index, scene in enumerate(scenes)
        ],
    }
