import asyncio
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

from frameforge.local_library import LocalLibrary, MAX_UPLOAD_BYTES, _safe_name


class LocalLibraryTests(unittest.TestCase):
    def test_rejects_windows_device_and_invalid_file_names(self):
        for name in ("CON", "nul.txt", "COM1", "bad/name.mp4", "trailing."):
            with self.subTest(name=name):
                self.assertFalse(_safe_name(name))
        self.assertTrue(_safe_name("scene-01.mp4"))

    def test_creates_default_local_library_structure(self):
        with tempfile.TemporaryDirectory() as directory:
            library = LocalLibrary(Path(directory) / "worker")
            result = library.list_folder()
            names = {entry["name"] for entry in result["entries"]}
            self.assertTrue({"projects", "assets", "renders", "cache", "backups"}.issubset(names))
            self.assertEqual(result["file_count"], 0)

    def test_upload_list_rename_download_path_and_delete(self):
        with tempfile.TemporaryDirectory() as directory:
            library = LocalLibrary(Path(directory) / "worker")
            async def chunks():
                yield b"frameforge"
            result = asyncio.run(library.save_upload_stream("assets/videos", "clip.mp4", chunks()))
            self.assertEqual(result["size_bytes"], 10)
            self.assertEqual(library.list_folder("assets/videos")["entries"][0]["name"], "clip.mp4")
            renamed = library.rename("assets/videos/clip.mp4", "scene-01.mp4")
            self.assertEqual(renamed["path"], "assets/videos/scene-01.mp4")
            self.assertEqual(library.resolve(renamed["path"]).read_bytes(), b"frameforge")
            library.delete(renamed["path"])
            self.assertEqual(library.list_folder("assets/videos")["entries"], [])

    def test_rejects_traversal_and_absolute_paths(self):
        with tempfile.TemporaryDirectory() as directory:
            library = LocalLibrary(Path(directory) / "worker")
            for value in ("../outside.txt", "assets/../../outside", "C:/Windows/system.ini"):
                with self.subTest(value=value), self.assertRaises(ValueError):
                    library.resolve(value)

    def test_rejects_symlink_escape(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            library = LocalLibrary(base / "worker")
            outside = base / "outside"
            outside.mkdir()
            (outside / "secret.txt").write_text("secret")
            link = library.root / "assets" / "escape"
            try:
                link.symlink_to(outside, target_is_directory=True)
            except (OSError, NotImplementedError):
                self.skipTest("Symlink creation is unavailable on this platform.")
            with self.assertRaises(ValueError):
                library.resolve("assets/escape/secret.txt")

    def test_storage_location_persists_and_rejects_worker_data_parent(self):
        with tempfile.TemporaryDirectory() as directory:
            worker = Path(directory) / "worker"
            library = LocalLibrary(worker)
            external = Path(directory) / "FrameForgeLibrary"
            library.set_root(str(external))
            restored = LocalLibrary(worker)
            self.assertEqual(restored.root, external.resolve())
            with self.assertRaises(ValueError):
                restored.set_root(str(worker.parent))

    def test_upload_size_limit_and_duplicate_name(self):
        with tempfile.TemporaryDirectory() as directory:
            library = LocalLibrary(Path(directory) / "worker")
            async def too_large():
                yield b"12345"
            with patch("frameforge.local_library.MAX_UPLOAD_BYTES", 4):
                with self.assertRaises(ValueError):
                    asyncio.run(library.save_upload_stream("assets/videos", "large.mp4", too_large()))
            async def one_chunk():
                yield b"first"
            asyncio.run(library.save_upload_stream("assets/videos", "same.mp4", one_chunk()))
            with self.assertRaises(FileExistsError):
                asyncio.run(library.save_upload_stream("assets/videos", "same.mp4", one_chunk()))


if __name__ == "__main__":
    unittest.main()
