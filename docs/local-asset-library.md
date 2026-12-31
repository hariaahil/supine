# FrameForge local asset library

FrameForge keeps user-imported media on the Windows PC running the authenticated local worker. No S3, R2, cloud object storage, or browser localStorage is used for file bytes.

## Default location and folders

The default library is:

~~~text
%USERPROFILE%\\.frameforge\\library
~~~

The worker creates these folders automatically:

- `projects/` — project source files and reference material
- `assets/models/` — Blender and reusable 3D assets
- `assets/images/` — still images and reference frames
- `assets/videos/` — Google Flow exports and other video clips
- `assets/audio/` — narration, music and sound effects
- `renders/` — user-managed render exports
- `cache/` — user-managed temporary files
- `backups/` — user-managed backups

This managed library is separate from FrameForge's internal worker data, SQLite job history, content-addressed generation cache and job output directories. Changing the library folder does not move or delete those existing system files.

## Dashboard workflow

1. Start/update the Windows worker and pair it in **PC & tools**.
2. Open **Asset library** in the dashboard.
3. Browse folders, create folders, import one or more files, download, rename or delete items.
4. For Google Flow clips, open `assets/videos` before importing. Import does not automatically assign a clip to a storyboard scene; scene mapping remains a separate production step.
5. Change the library location by entering an absolute folder path on the worker PC. The worker creates the standard folders there and persists the choice in `local-library.json` under the worker data directory.

Uploads stream directly to disk and are limited to 512 MiB per file. Existing filenames are not overwritten. Paths are relative to the selected library root; traversal and symbolic-link paths are rejected. All library endpoints require the local worker bearer token and the worker remains bound to loopback.

## Worker API

- `GET /library?folder=assets/videos` — list one folder and local disk/library usage
- `POST /library/folders` — create a folder with JSON `{"path":"assets/videos/shorts"}`
- `POST /library/upload?folder=assets/videos` — stream raw file bytes with an `X-File-Name` header
- `GET /library/download?path=assets/videos/clip.mp4` — download a file
- `PATCH /library/files` — rename with JSON `{"path":"assets/videos/clip.mp4","new_name":"scene-01.mp4"}`
- `DELETE /library/files?path=assets/videos/scene-01.mp4` — delete a file or folder
- `POST /library/location` — set the absolute local library folder with JSON `{"path":"D:\\\\FrameForgeLibrary"}`

Run the worker unit tests from the `worker` directory:

~~~powershell
$env:PYTHONPATH = (Get-Location).Path
python -m unittest discover -s tests -v
~~~
