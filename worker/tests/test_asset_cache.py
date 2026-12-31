import tempfile
import unittest
from pathlib import Path

from frameforge.asset_cache import AssetCache


class AssetCacheTests(unittest.TestCase):
    def test_reuses_same_asset_for_same_spec(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "aircraft.blend"
            source.write_bytes(b"blend asset")
            cache = AssetCache(root / "data")

            stored = cache.put("models", {"topic": "aircraft", "version": 1}, source)
            reused = cache.get("models", {"version": 1, "topic": "aircraft"})

            self.assertEqual(stored, reused)
            self.assertEqual(reused.read_bytes(), b"blend asset")
            self.assertEqual(cache.stats()["cache_hits"], 1)

    def test_different_specs_do_not_collide(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "scene.png"
            source.write_bytes(b"scene")
            cache = AssetCache(root / "data")
            cache.put("visuals", {"prompt": "engine"}, source)

            self.assertIsNone(cache.get("visuals", {"prompt": "wing"}))

    def test_missing_or_corrupt_asset_is_cache_miss(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "voice.wav"
            source.write_bytes(b"voice")
            cache = AssetCache(root / "data")
            stored = cache.put("audio", {"text": "hello"}, source)
            stored.write_bytes(b"corrupted")

            self.assertIsNone(cache.get("audio", {"text": "hello"}))
            self.assertEqual(cache.stats()["assets"], 0)


if __name__ == "__main__":
    unittest.main()
