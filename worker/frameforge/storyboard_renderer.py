"""Storyboard normalization and safe Blender scene-card generation.

The renderer accepts data, never executable code from the AI planner. It turns each
storyboard scene into a small reusable 3D explainer composition.
"""
from __future__ import annotations

import os
import re
from typing import Any

try:
    _configured_scene_limit = int(os.environ.get("FRAMEFORGE_MAX_SCENES", "500"))
except ValueError:
    _configured_scene_limit = 500
MAX_SCENES = max(24, min(2_000, _configured_scene_limit))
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
        ("paper_airplane", ("paper airplane", "paper plane", "paper-airplane", "paper glider")),
        ("airfoil", ("airfoil", "camber", "wing cross-section", "wing cross section")),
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
        raw_positions = item.get("character_positions")
        character_positions: dict[str, str] = {}
        if isinstance(raw_positions, dict):
            for raw_id, raw_position in list(raw_positions.items())[:8]:
                character_id = re.sub(r"[^a-z0-9_-]", "", str(raw_id).casefold())[:64]
                position = _text(raw_position, 160)
                if character_id and position:
                    character_positions[character_id] = position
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
            "character_positions": character_positions,
            "continuity": _text(item.get("continuity"), 500),
            "action_end_state": _text(item.get("action_end_state"), 400),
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
raw_progress_path = data.get("progress_path")
progress_path = Path(raw_progress_path) if isinstance(raw_progress_path, str) and raw_progress_path else None

def write_progress(completed, total, scene_title, status):
    if progress_path is None:
        return
    try:
        progress_path.parent.mkdir(parents=True, exist_ok=True)
        temporary = progress_path.with_suffix(progress_path.suffix + ".tmp")
        temporary.write_text(json.dumps({
            "completed": completed,
            "total": total,
            "scene_title": scene_title,
            "status": status,
        }), encoding="utf-8")
        temporary.replace(progress_path)
    except OSError:
        pass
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

def mesh_object(name, vertices, faces, mat):
    mesh = bpy.data.meshes.new(name + " mesh")
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(mat)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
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
    if category == "paper_airplane":
        paper = material("Folded white paper", (0.88, 0.93, 0.98), metallic=0.0)
        blue_paper = material("Paper blue edge", (0.08, 0.38, 0.78), metallic=0.05)
        # Two folded triangular wings meet at a raised centre crease. The model
        # is recognisably a paper dart, rather than a generic commercial aircraft.
        left = mesh_object(
            "Paper wing left",
            [(3.0, 0.0, 0.28), (0.85, 0.0, 0.16), (-2.25, 0.0, 0.05), (-1.45, 2.25, -0.06)],
            [(0, 1, 3), (1, 2, 3)],
            paper,
        )
        right = mesh_object(
            "Paper wing right",
            [(3.0, 0.0, 0.28), (-1.45, -2.25, -0.06), (-2.25, 0.0, 0.05), (0.85, 0.0, 0.16)],
            [(0, 1, 3), (1, 2, 3)],
            paper,
        )
        bond("Paper centre fold", (cx + 3.0, cy, 0.31), (cx - 2.25, cy, 0.06), 0.035, blue_paper)
        bond("Left folded edge", (cx + 0.85, cy, 0.16), (cx - 1.45, cy + 2.25, -0.06), 0.018, cyan)
        bond("Right folded edge", (cx + 0.85, cy, 0.16), (cx - 1.45, cy - 2.25, -0.06), 0.018, cyan)
        left.location.x = cx
        right.location.x = cx
        left.location.y = cy
        right.location.y = cy
    elif category == "airfoil":
        wing_mat = material("Airfoil composite", (0.12, 0.43, 0.78), metallic=0.22)
        points = [(-2.7, 0.0), (-2.0, 0.25), (-1.0, 0.39), (0.3, 0.31), (1.7, 0.13), (2.7, 0.0),
                  (1.7, -0.09), (0.3, -0.14), (-1.0, -0.12), (-2.0, -0.04)]
        vertices = [(cx + x, cy + y, z) for y in (-1.65, 1.65) for x, z in points]
        count = len(points)
        faces = [tuple(range(count)), tuple(range(count, count * 2))]
        faces.extend((i, (i + 1) % count, (i + 1) % count + count, i + count) for i in range(count))
        mesh_object("Cambered wing section", vertices, faces, wing_mat)
        for row in (-1.0, -0.35, 0.35, 1.0):
            bond("Airflow path", (cx - 3.5, cy + row, 0.48), (cx + 3.35, cy + row, 0.48), 0.018, cyan)
            sphere("Airflow marker", (cx - 3.2, cy + row, 0.5), 0.055, orange)
    elif category == "aircraft":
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

def epic_color(value, fallback):
    try:
        raw = str(value).lstrip('#')
        if len(raw) != 6:
            return fallback
        return tuple(int(raw[index:index + 2], 16) / 255.0 for index in (0, 2, 4))
    except (TypeError, ValueError):
        return fallback

def epic_ellipsoid(name, location, scale, mat):
    obj = sphere(name, location, 1.0, mat)
    obj.scale = scale
    return obj

def make_epic_character(character, x, y, depth, scale=1.0):
    # Deterministic primitive-based character model; the same bible palette and
    # proportions are reapplied in every scene, so the cast remains recognizable.
    cid = str(character.get('id', 'character'))[:48]
    skin = material(cid + ' skin', epic_color(character.get('skin_color'), (0.55, 0.32, 0.25)))
    cloth = material(cid + ' costume', epic_color(character.get('costume_color'), (0.65, 0.3, 0.18)))
    trim = material(cid + ' gold details', epic_color(character.get('accent_color'), (0.82, 0.62, 0.22)), metallic=0.35)
    hair = material(cid + ' hair', epic_color(character.get('hair_color'), (0.07, 0.05, 0.06)))
    scale = max(0.8, min(1.2, float(scale)))
    def p(px, py, pz=0):
        return (x + px * scale, y + py * scale, depth + pz)
    # Lower garment, torso, head and limbs.
    epic_ellipsoid(cid + ' dhoti', p(0, 0.53), (0.53 * scale, 0.66 * scale, 0.31), cloth)
    epic_ellipsoid(cid + ' torso', p(0, 1.34), (0.39 * scale, 0.62 * scale, 0.28), cloth)
    epic_ellipsoid(cid + ' head', p(0, 2.13), (0.31 * scale, 0.39 * scale, 0.29), skin)
    epic_ellipsoid(cid + ' hair cap', p(0, 2.39), (0.34 * scale, 0.20 * scale, 0.31), hair)
    for side in (-1, 1):
        bond(cid + ' leg', p(side * 0.19, 0.45), p(side * 0.22, 0.02), 0.105 * scale, skin)
        bond(cid + ' arm', p(side * 0.31, 1.63), p(side * 0.53, 1.08), 0.105 * scale, skin)
        sphere(cid + ' eye', p(side * 0.115, 2.15, 0.265), 0.035 * scale, hair)
        cylinder(cid + ' armlet', p(side * 0.38, 1.55, 0.02), 0.14 * scale, 0.055 * scale, trim)
        cylinder(cid + ' wrist ornament', p(side * 0.52, 1.08, 0.02), 0.12 * scale, 0.045 * scale, trim)
    epic_ellipsoid(cid + ' nose', p(0, 2.08, 0.30), (0.055 * scale, 0.09 * scale, 0.06), skin)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.36 * scale, minor_radius=0.055 * scale, major_segments=40, minor_segments=10, location=p(0, 0.91, 0))
    bpy.context.object.name = cid + ' waist belt'
    bpy.context.object.data.materials.append(trim)
    epic_ellipsoid(cid + ' chest ornament', p(0, 1.48, 0.29), (0.11 * scale, 0.19 * scale, 0.045), trim)
    # Crown/forehead ornament kept deterministic for each character.
    if cid in ('rama', 'lakshmana', 'ravana'):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.28 * scale, minor_radius=0.055 * scale, major_segments=40, minor_segments=10, location=p(0, 2.48))
        bpy.context.object.name = cid + ' crown band'
        bpy.context.object.data.materials.append(trim)
        bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=0.24 * scale, radius2=0.035 * scale, depth=0.43 * scale, location=p(0, 2.72), rotation=(math.pi / 2, 0, 0))
        bpy.context.object.name = cid + ' crown'
        bpy.context.object.data.materials.append(trim)
    else:
        sphere(cid + ' forehead jewel', p(0, 2.43, 0.29), 0.07 * scale, trim)
    # Reusable signature props from the locked character record.
    props = character.get('signature_props', [])
    props_text = ' '.join(props).casefold() if isinstance(props, list) else ''
    if 'bow' in props_text:
        bpy.ops.mesh.primitive_torus_add(major_radius=0.59 * scale, minor_radius=0.035 * scale, major_segments=48, minor_segments=10, location=p(0.69, 1.28, 0.05))
        bpy.context.object.name = cid + ' bow'
        bpy.context.object.data.materials.append(trim)
        bond(cid + ' bow grip', p(0.69, 0.68, 0.05), p(0.69, 1.88, 0.05), 0.035 * scale, hair)
    if 'quiver' in props_text:
        bond(cid + ' quiver', p(-0.43, 1.20, -0.12), p(-0.43, 2.03, -0.12), 0.14 * scale, hair)
        for arrow in range(3):
            bond(cid + ' arrow', p(-0.49 + arrow * 0.06, 1.91, -0.10), p(-0.49 + arrow * 0.06, 2.45, -0.10), 0.018 * scale, trim)
    if cid == 'hanuman':
        epic_ellipsoid(cid + ' muzzle', p(0, 2.03, 0.30), (0.22 * scale, 0.13 * scale, 0.12), skin)
        bond(cid + ' tail lower', p(-0.4, 0.55, -0.05), p(-0.83, 0.98, -0.05), 0.07 * scale, skin)
        bond(cid + ' tail upper', p(-0.83, 0.98, -0.05), p(-0.62, 1.55, -0.05), 0.07 * scale, skin)
    if 'gada' in props_text:
        bond(cid + ' mace handle', p(0.72, 0.35, 0.05), p(0.72, 1.65, 0.05), 0.06 * scale, trim)
        sphere(cid + ' mace head', p(0.72, 1.77, 0.05), 0.22 * scale, trim)

def build_epic_scene(item, story_bible):
    characters = story_bible.get('characters', []) if isinstance(story_bible, dict) else []
    by_id = {str(character.get('id')): character for character in characters if isinstance(character, dict)}
    requested = item.get('characters', [])
    requested_ids = set(requested) if isinstance(requested, list) else set()
    # Use bible order, never the variable order of model-generated arrays.
    ids = [cid for cid in by_id if cid in requested_ids]
    if not ids:
        ids = [cid for cid in ('rama', 'sita', 'lakshmana') if cid in by_id]
    if not ids:
        ids = list(by_id.keys())[:3]
    # Consistent forest set dressing is recreated deterministically for each shot.
    bark = material('Forest bark', (0.19, 0.11, 0.07))
    leaf = material('Forest canopy', (0.10, 0.30, 0.16))
    ground = material('Forest ground', (0.23, 0.20, 0.12))
    cube('Forest floor', (0, -4.25, -0.7), (18, 1.2, 0.25), ground, 0.12)
    for index, tree_x in enumerate((-7.1, -5.5, -3.9, 7.2, 8.0)):
        tree_y = -0.6 + (index % 2) * 0.65
        bond('Forest tree trunk ' + str(index), (tree_x, tree_y - 1.2, -0.38), (tree_x, tree_y + 2.7, -0.38), 0.18, bark)
        for canopy_y in (tree_y + 1.75, tree_y + 2.5):
            epic_ellipsoid('Forest canopy cluster', (tree_x, canopy_y, -0.32), (0.9, 1.05, 0.44), leaf)
    anchor_x = LAYOUT_CX
    base_y = -3.6 if portrait else -2.75
    # Stable casting slots prevent remaining characters from sliding around when
    # another character is absent from a later shot.
    default_offsets = {
        'rama': -2.5, 'sita': 0.0, 'lakshmana': 2.5,
        'hanuman': 3.7, 'ravana': -3.7,
    }
    blocking = item.get('character_positions', {})
    for index, cid in enumerate(ids):
        character = by_id[cid]
        offset = default_offsets.get(cid, (index - (len(ids) - 1) / 2) * 2.5)
        description = str(blocking.get(cid, '')).casefold() if isinstance(blocking, dict) else ''
        if 'far left' in description:
            offset = -4.0
        elif 'left' in description:
            offset = -2.5
        elif 'center' in description or 'middle' in description:
            offset = 0.0
        elif 'far right' in description:
            offset = 4.0
        elif 'right' in description:
            offset = 2.5
        x_position = anchor_x + offset
        make_epic_character(character, x_position, base_y, 0.15 + index * 0.01, 0.95 if cid == 'sita' else 1.0)
    # Scene-specific location and continuation labels are part of the film record.
    location = str(item.get('location') or 'Forest path')[:80]
    text_mat = material('Epic location text', (0.92, 0.82, 0.62), emission=0.25)
    text_obj(location.upper(), (LAYOUT_CX - 1.8, -4.55, 0.65), 0.16, text_mat, 'Scene location')

def animate_scene(item, camera, scene):
    # Animate the actual Blender subject and camera; FFmpeg must never turn a
    # single still into a fake "animation" for the local Blender engine.
    subject_objects = [
        obj for obj in scene.objects
        if obj.type == "MESH" and obj.name not in ("Backdrop", "Header rule")
    ]
    rig = bpy.data.objects.new("Animated subject rig", None)
    scene.collection.objects.link(rig)
    for obj in subject_objects:
        world = obj.matrix_world.copy()
        obj.parent = rig
        obj.matrix_world = world

    frames = max(48, int(round(float(item.get("duration_seconds", 8.0)) * 24)))
    scene.frame_start = 1
    scene.frame_end = frames
    scene.render.fps = 24
    middle = max(2, frames // 2)
    motion = " ".join((
        str(item.get("title", "")),
        str(item.get("visual_description", "")),
        str(item.get("motion", "")),
    )).casefold()
    is_flight = any(word in motion for word in ("fly", "flight", "thrown", "glide", "airborne", "soar"))
    is_folding = "fold" in motion
    is_rotation = any(word in motion for word in ("rotate", "turn", "spin", "orbit"))

    if is_flight:
        poses = [
            (1, (-1.15, 0.0, 0.0), (math.radians(-3), math.radians(-8), math.radians(-7))),
            (middle, (0.0, 0.0, 0.22), (math.radians(2), math.radians(3), math.radians(2))),
            (frames, (1.15, 0.0, 0.0), (math.radians(-2), math.radians(8), math.radians(7))),
        ]
    elif is_rotation:
        poses = [
            (1, (0.0, 0.0, 0.0), (0.0, 0.0, math.radians(-18))),
            (middle, (0.0, 0.0, 0.18), (math.radians(5), math.radians(8), math.radians(18))),
            (frames, (0.0, 0.0, 0.0), (0.0, 0.0, math.radians(54))),
        ]
    else:
        poses = [
            (1, (-0.18, 0.0, 0.0), (math.radians(-2), math.radians(-4), math.radians(-5))),
            (middle, (0.12, 0.0, 0.14), (math.radians(3), math.radians(4), math.radians(4))),
            (frames, (0.18, 0.0, 0.0), (math.radians(-2), math.radians(2), math.radians(9))),
        ]
    for frame, location, rotation in poses:
        rig.location = location
        rig.rotation_euler = rotation
        rig.keyframe_insert(data_path="location", frame=frame)
        rig.keyframe_insert(data_path="rotation_euler", frame=frame)

    if item.get("category") == "paper_airplane" and is_folding:
        left = next((obj for obj in subject_objects if obj.name.startswith("Paper wing left")), None)
        right = next((obj for obj in subject_objects if obj.name.startswith("Paper wing right")), None)
        if left and right:
            for frame, angle in ((1, 0.0), (middle, 0.30), (frames, 0.12)):
                left.rotation_euler.x = angle
                right.rotation_euler.x = -angle
                left.keyframe_insert(data_path="rotation_euler", frame=frame)
                right.keyframe_insert(data_path="rotation_euler", frame=frame)

    target = Vector((LAYOUT_CX, LAYOUT_CY, 0.0))
    for frame, offset, scale in (
        (1, (-0.65, -14.5, 13.5), 18.2),
        (middle, (0.0, -13.8, 12.8), 17.0),
        (frames, (0.65, -14.5, 13.5), 17.8),
    ):
        camera.location = (target.x + offset[0], target.y + offset[1], target.z + offset[2])
        camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
        camera.data.ortho_scale = scale
        camera.keyframe_insert(data_path="location", frame=frame)
        camera.keyframe_insert(data_path="rotation_euler", frame=frame)
        camera.data.keyframe_insert(data_path="ortho_scale", frame=frame)
    scene.frame_set(1)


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
        text_obj("FRAMEFORGE  /  " + ("RAMAYANA FILM" if item.get("render_mode") == "narrative" else "TECHNICAL EXPLAINER"), (-4.45, 7.9, -0.55), 0.17, muted, "Brand")
        text_obj(wrap_text(item["title"][:100], 19, 3), (-4.45, 5.9, -0.55), 0.43, white, "Scene title")
        text_obj(wrap_text(item["visual_description"][:220], 26, 5), (-4.45, 3.55, -0.55), 0.24, muted, "Visual description")
        text_obj("STYLIZED 3D STORYBOARD  /  CONTINUITY LOCKED" if item.get("render_mode") == "narrative" else "CONCEPTUAL 3D ILLUSTRATION  /  NOT A PHYSICS SIMULATION",
                 (-4.45, -7.35, -0.55), 0.12, muted, "Accuracy note")
        text_obj("SCENE " + str(item["scene"]).zfill(2), (-4.45, -8.05, -0.55), 0.16, cyan, "Scene number")
    else:
        cube("Header rule", (-4.0, 3.85, -0.68), (7.5, 0.035, 0.025), cyan, 0.01)
        text_obj("FRAMEFORGE  /  " + ("RAMAYANA FILM" if item.get("render_mode") == "narrative" else "TECHNICAL EXPLAINER"), (-7.9, 4.15, -0.55), 0.22, muted, "Brand")
        text_obj(wrap_text(item["title"][:100], 25, 2), (-7.9, 2.9, -0.55), 0.48, white, "Scene title")
        text_obj(wrap_text(item["visual_description"][:220], 37, 4), (-7.9, 0.35, -0.55), 0.26, muted, "Visual description")
        text_obj("STYLIZED 3D STORYBOARD  /  CONTINUITY LOCKED" if item.get("render_mode") == "narrative" else "CONCEPTUAL 3D ILLUSTRATION  /  NOT A PHYSICS SIMULATION",
                 (-7.9, -3.95, -0.55), 0.14, muted, "Accuracy note")
        text_obj("SCENE " + str(item["scene"]).zfill(2), (-7.9, -4.45, -0.55), 0.18, cyan, "Scene number")

    # Render reusable narrative characters or the existing technical motif.
    if item.get("render_mode") == "narrative":
        build_epic_scene(item, data.get("story_bible", {}))
    else:
        make_motif(item["category"], metal, blue, cyan, orange)

    bpy.ops.object.light_add(type="AREA", location=(0, -2, 13))
    bpy.context.object.data.energy = 2600
    bpy.context.object.data.shape = "DISK"
    bpy.context.object.data.size = 11
    bpy.ops.object.camera_add(location=(LAYOUT_CX, LAYOUT_CY - 14.5, 13.5))
    cam = bpy.context.object
    cam.rotation_euler = (Vector((LAYOUT_CX, LAYOUT_CY, 0)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 18
    scene.camera = cam
    animate_scene(item, cam, scene)
    scene.render.filepath = item["image_path"]
    scene.render.image_settings.file_format = "PNG"
    scene.frame_set(1)
    bpy.ops.render.render(write_still=True)

    video_path = item.get("video_path")
    if video_path:
        # Blender 5.x ImageFormatSettings no longer exposes the legacy FFMPEG
        # image format enum. Render a numbered PNG sequence here; the worker's
        # installed FFmpeg performs the video encode in the pipeline.
        frame_prefix = str(Path(video_path).with_suffix("")) + "_frame_"
        scene.render.filepath = frame_prefix
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = "RGB"
        scene.frame_set(1)
        bpy.ops.render.render(animation=True)

total_scenes = len(data["scenes"])
for scene_index, scene_spec in enumerate(data["scenes"], start=1):
    write_progress(scene_index - 1, total_scenes, scene_spec.get("title", f"Scene {scene_index}"), "running")
    build_scene(scene_spec)
    write_progress(scene_index, total_scenes, scene_spec.get("title", f"Scene {scene_index}"), "complete")
'''


def blender_payload(
    scenes: list[dict[str, Any]],
    width: int,
    height: int,
    image_paths: list[str],
    story_bible: dict[str, Any] | None = None,
    progress_path: str | None = None,
    video_paths: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "width": width,
        "height": height,
        "progress_path": progress_path,
        "story_bible": story_bible or {},
        "scenes": [
            {
                **scene,
                "image_path": image_paths[index],
                "video_path": video_paths[index] if video_paths and index < len(video_paths) else "",
            }
            for index, scene in enumerate(scenes)
        ],
    }
