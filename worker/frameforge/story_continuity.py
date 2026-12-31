"""Narrative mode detection and persistent visual/story continuity helpers.

Character designs are production presets, not claims that one depiction is canonical.
"""
from __future__ import annotations

import re
from copy import deepcopy
from typing import Any


NARRATIVE_HINTS = (
    "ramayana", "ramayan", "mahabharata", "mythology", "mythological",
    "epic", "folklore", "legend", "fable", "fairy tale", "saga",
    "life story", "biography", "historical drama", "story of",
    "rama", "sita", "lakshmana", "lakshman", "hanuman", "anjaneya", "ravana",
)

RAMAYANA_ALIASES = {
    "rama": ("rama", "ram", "lord rama", "sri rama"),
    "sita": ("sita", "seetha"),
    "lakshmana": ("lakshmana", "lakshman", "laxman"),
    "hanuman": ("hanuman", "anjaneya", "maruti"),
    "ravana": ("ravana", "raavana", "ravan"),
}

# Consistent, stylized production designs. These defaults can be refined by a
# director, but are locked for every scene once a story bible has been created.
RAMAYANA_CHARACTER_PRESETS: dict[str, dict[str, Any]] = {
    "rama": {
        "id": "rama", "name": "Rama", "role": "exiled prince",
        "species": "human", "skin_color": "#416FAF", "costume_color": "#DDAA32",
        "accent_color": "#E9C66D", "hair_color": "#17151D",
        "hair_style": "long dark hair tied neatly behind the head",
        "costume": "yellow-gold dhoti with gold armlets and a simple royal sash",
        "signature_props": ["traditional curved bow", "back quiver"],
        "distinctive_features": ["calm expression", "small gold forehead mark"],
        "personality": "calm, principled, compassionate and resolute",
    },
    "sita": {
        "id": "sita", "name": "Sita", "role": "Rama's wife",
        "species": "human", "skin_color": "#A9654B", "costume_color": "#A92D3C",
        "accent_color": "#E5BD63", "hair_color": "#18131A",
        "hair_style": "long dark hair, neatly braided",
        "costume": "red sari with a gold border and consistent gold jewelry",
        "signature_props": ["gold earrings", "necklace", "bangles"],
        "distinctive_features": ["gentle expression", "small gold forehead mark"],
        "personality": "kind, courageous, dignified and steadfast",
    },
    "lakshmana": {
        "id": "lakshmana", "name": "Lakshmana", "role": "Rama's devoted brother",
        "species": "human", "skin_color": "#A9654B", "costume_color": "#B87536",
        "accent_color": "#D8B96D", "hair_color": "#17151D",
        "hair_style": "shoulder-length dark hair tied back",
        "costume": "saffron and earth-toned dhoti with a simple shoulder sash",
        "signature_props": ["traditional bow", "back quiver", "armlets"],
        "distinctive_features": ["alert expression", "small gold forehead mark"],
        "personality": "loyal, watchful, brave and devoted",
    },
    "hanuman": {
        "id": "hanuman", "name": "Hanuman", "role": "devoted vanara hero",
        "species": "vanara", "skin_color": "#99613F", "costume_color": "#C9822F",
        "accent_color": "#E8C56B", "hair_color": "#342017",
        "hair_style": "short dark fur",
        "costume": "saffron waist cloth with gold ornaments",
        "signature_props": ["gada mace", "gold armlets"],
        "distinctive_features": ["subtle monkey muzzle", "expressive eyes", "long tail"],
        "personality": "devoted, courageous, humble and resourceful",
    },
    "ravana": {
        "id": "ravana", "name": "Ravana", "role": "king of Lanka",
        "species": "rakshasa", "skin_color": "#80503E", "costume_color": "#54213F",
        "accent_color": "#D7AD51", "hair_color": "#17121C",
        "hair_style": "long dark hair beneath an ornate crown",
        "costume": "deep maroon royal armor and gold ornaments",
        "signature_props": ["ornate crown", "royal armor"],
        "distinctive_features": ["commanding expression", "ornate crown"],
        "personality": "powerful, proud and formidable",
    },
}

RAMAYANA_CONTINUITY_RULES = [
    "Reuse the exact same locked character design, face, proportions, palette, costume, hair and accessories in every scene.",
    "Never swap a character's identity, costume, voice or signature props between scenes.",
    "Continue each scene from the previous scene's final location, time, character positions and unresolved action.",
    "Track carried objects, injuries, relationship knowledge and who is present in each scene.",
    "Keep chronology explicit; do not teleport characters or silently skip a consequential event.",
    "When source traditions differ, label the chosen adaptation instead of presenting every version as identical.",
]


def detect_production_mode(topic: str) -> str:
    """Classify narrative topics separately from technical explainers."""
    value = re.sub(r"[^a-z0-9]+", " ", str(topic or "").casefold()).strip()
    words = set(value.split())
    matched = any(
        hint in value if " " in hint else hint in words
        for hint in NARRATIVE_HINTS
    )
    return "narrative" if matched else "educational"


def detect_story_universe(topic: str) -> str | None:
    value = re.sub(r"[^a-z0-9]+", " ", str(topic or "").casefold())
    if "ramayana" in value or "ramayan" in value:
        return "ramayana"
    # Recognize a Ramayana story brief even when the user omits the epic name.
    named_characters = ("rama", "sita", "lakshmana", "lakshman", "hanuman", "anjaneya", "ravana", "raavana")
    words = set(value.split())
    return "ramayana" if any(name in words for name in named_characters) else None


def _clean(value: Any, limit: int, fallback: str = "") -> str:
    if not isinstance(value, str):
        return fallback
    return " ".join(value.split())[:limit] or fallback


def _unique_strings(value: Any, limit: int = 20, item_limit: int = 300) -> list[str]:
    if not isinstance(value, list):
        return []
    output: list[str] = []
    seen: set[str] = set()
    for item in value:
        clean = _clean(item, item_limit)
        if clean and clean.casefold() not in seen:
            output.append(clean)
            seen.add(clean.casefold())
            if len(output) >= limit:
                break
    return output


def default_story_bible(topic: str) -> dict[str, Any] | None:
    """Return the Ramayana continuity preset for recognized Ramayana stories."""
    universe = detect_story_universe(topic)
    if universe != "ramayana":
        return None
    # Keep the full principal cast in the series bible even when a clip only
    # features a subset. Scene-level character lists decide who is rendered.
    selected = [deepcopy(preset) for preset in RAMAYANA_CHARACTER_PRESETS.values()]
    return {
        "schema_version": 1,
        "universe": "ramayana",
        "production_mode": "narrative",
        "source_tradition": "Valmiki Ramayana-oriented retelling; regional and later traditions may vary.",
        "visual_style": "cohesive stylized cinematic 3D Indian epic; respectful, grounded materials and warm natural light",
        "adaptation_notes": [
            "Character designs are consistent production interpretations, not a claim of one canonical appearance.",
            "Verify story events against the selected source tradition before publication.",
        ],
        "characters": selected,
        "continuity_rules": list(RAMAYANA_CONTINUITY_RULES),
        "timeline": [],
        "current_state": {
            "chronology": "Beginning of this production sequence",
            "location": "Not yet established",
            "time_of_day": "Not yet established",
            "characters_present": [],
            "character_positions": {},
            "current_action": "",
            "carried_props": {},
            "unresolved_actions": [],
            "clip_number": 0,
            "next_scene": "Establish the opening scene from the researched story sequence.",
        },
    }


def normalize_story_bible(
    candidate: Any,
    topic: str,
    previous: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """Merge model story state while keeping previously locked visual identities."""
    base = deepcopy(previous) if isinstance(previous, dict) else default_story_bible(topic)
    if base is None:
        if not isinstance(candidate, dict):
            return None
        base = {
            "schema_version": 1,
            "universe": _clean(candidate.get("universe"), 80, "narrative"),
            "production_mode": "narrative",
            "source_tradition": _clean(candidate.get("source_tradition"), 300, "Source tradition not specified"),
            "visual_style": _clean(candidate.get("visual_style"), 300, "Consistent stylized cinematic 3D"),
            "adaptation_notes": [],
            "characters": [],
            "continuity_rules": list(RAMAYANA_CONTINUITY_RULES),
            "timeline": [],
            "current_state": {},
        }

    if isinstance(candidate, dict):
        # Metadata and story state can evolve. Character appearance fields
        # remain locked from the first saved bible.
        if not previous:
            base["source_tradition"] = _clean(candidate.get("source_tradition"), 300, base["source_tradition"])
            base["visual_style"] = _clean(candidate.get("visual_style"), 300, base["visual_style"])
        notes = _unique_strings(candidate.get("adaptation_notes"), 12)
        base["adaptation_notes"] = _unique_strings(base.get("adaptation_notes", []) + notes, 20)
        incoming_timeline = candidate.get("timeline")
        if isinstance(incoming_timeline, list):
            timeline = base.get("timeline", [])
            if not isinstance(timeline, list):
                timeline = []
            seen = {
                str(item.get("event_id")): _clean(item.get("summary"), 500)
                for item in timeline if isinstance(item, dict)
            }
            next_sequence = max(
                [int(item.get("sequence", 0)) for item in timeline if isinstance(item, dict)]
                + [len(timeline)]
            ) + 1
            previous_state_for_clip = base.get("current_state", {})
            prior_clip = int(previous_state_for_clip.get("clip_number", 0)) if isinstance(previous_state_for_clip, dict) else 0
            clip_number = prior_clip + 1
            for index, item in enumerate(incoming_timeline[:24], start=1):
                if not isinstance(item, dict):
                    continue
                event_id = _clean(item.get("event_id"), 80, f"event-{next_sequence}")
                summary = _clean(item.get("summary"), 500)
                if event_id in seen:
                    if seen[event_id] == summary:
                        continue
                    event_id = f"{event_id}-{next_sequence}"
                timeline.append({
                    "event_id": event_id,
                    "sequence": next_sequence,
                    "clip": clip_number,
                    "summary": summary,
                    "scene": int(item.get("scene", index)) if str(item.get("scene", index)).isdigit() else index,
                    "source_urls": _unique_strings(item.get("source_urls"), 5, 2_000),
                })
                seen[event_id] = summary
                next_sequence += 1
            base["timeline"] = timeline[-200:]
        state = candidate.get("current_state")
        if isinstance(state, dict):
            previous_state = base.get("current_state", {})
            if not isinstance(previous_state, dict):
                previous_state = {}
            prior_clip = int(previous_state.get("clip_number", 0)) if isinstance(previous_state, dict) else 0
            base["current_state"] = {
                "chronology": _clean(state.get("chronology"), 500, _clean(previous_state.get("chronology"), 500)),
                "location": _clean(state.get("location"), 200, _clean(previous_state.get("location"), 200)),
                "time_of_day": _clean(state.get("time_of_day"), 100, _clean(previous_state.get("time_of_day"), 100)),
                "characters_present": _unique_strings(state.get("characters_present"), 12, 80) or _unique_strings(previous_state.get("characters_present"), 12, 80),
                "character_positions": state.get("character_positions") if isinstance(state.get("character_positions"), dict) else previous_state.get("character_positions", {}),
                "current_action": _clean(state.get("current_action"), 500, _clean(previous_state.get("current_action"), 500)),
                "carried_props": state.get("carried_props") if isinstance(state.get("carried_props"), dict) else previous_state.get("carried_props", {}),
                "unresolved_actions": _unique_strings(state.get("unresolved_actions"), 12, 300),
                "clip_number": prior_clip + 1,
                "next_scene": _clean(state.get("next_scene"), 500, _clean(previous_state.get("next_scene"), 500)),
            }
    base["schema_version"] = 1
    base["continuity_rules"] = _unique_strings(base.get("continuity_rules") or RAMAYANA_CONTINUITY_RULES, 20)
    return base


def research_queries(topic: str, production_mode: str) -> list[str]:
    """Queries tailored to the content domain; avoid technical suffixes for stories."""
    clean_topic = _clean(topic, 500)
    search_subject = clean_topic.split(".")[0][:180].strip()
    if production_mode == "narrative":
        universe = detect_story_universe(clean_topic)
        if universe == "ramayana":
            return [
                f"{search_subject} Valmiki Ramayana text translation source",
                "Valmiki Ramayana Ayodhya Kanda Aranya Kanda Rama Sita Lakshmana forest exile translation",
                "Ramayana scholarly source text traditions narrative versions",
            ]
        return [
            f"{search_subject} primary source text",
            f"{search_subject} reliable historical literary source",
            search_subject,
        ]
    return [f"{clean_topic} official technical explanation", clean_topic]
