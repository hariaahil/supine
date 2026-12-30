# FrameForge local worker storage

FrameForge keeps reusable production assets on the local worker PC. This is
intentionally **disk storage**, not browser localStorage: large Blender
projects, textures, generated images, voice files and renders should not be
stored inside a browser profile.

## Asset cache

The standard-library-only cache in worker/frameforge/asset_cache.py:

- derives a stable SHA-256 cache key from asset type and canonical generation settings;
- stores assets under FRAMEFORGE_DATA_DIR/assets/ (default: ~/.frameforge/assets/);
- records metadata, checksums, size, last access and cache-hit counts in SQLite;
- reuses an existing valid asset when the same generation request appears again;
- treats missing or checksum-mismatched files as cache misses instead of reusing damaged output.

Example:

~~~python
from frameforge.asset_cache import AssetCache

cache = AssetCache()
spec = {
    "prompt": "photorealistic turbofan engine cutaway",
    "model": "chosen-model-id",
    "model_version": "1",
    "width": 1024,
    "height": 1024,
    "seed": 4102,
}

asset = cache.get("visuals", spec)
if asset is None:
    generated_file = generate_visual(spec)  # connect ComfyUI adapter here
    asset = cache.put("visuals", spec, generated_file, {"source": "comfyui"})
# Reuse asset in the current project; no second generation is needed.
~~~

Include every setting that affects output in the spec (model/version, prompt,
seed, dimensions, style and relevant workflow parameters). If any changes, the
cache key changes and FrameForge generates a new asset.

## Run cache tests

From the repository root with Python 3.10+:

~~~powershell
$env:PYTHONPATH = "worker"
python -m unittest discover -s worker/tests -v
~~~

This is the storage foundation. The Blender, ComfyUI, TTS and production-job
adapters still need to call the cache before generating and after producing
assets. The cache does not claim those adapters are connected yet.
