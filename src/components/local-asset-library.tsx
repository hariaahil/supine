"use client";

import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { normalizeWorkerBaseUrl, validateWorkerRequestUrl } from "@/lib/local-worker-url";

type Entry = {
  name: string;
  path: string;
  kind: "file" | "folder";
  size_bytes: number;
  modified: number;
  extension: string;
};
type Listing = {
  root: string;
  folder: string;
  entries: Entry[];
  used_bytes: number;
  file_count: number;
  folder_count: number;
  disk_free_bytes: number;
  disk_total_bytes: number;
};

function bytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return (value / 1024 ** index).toFixed(index ? 1 : 0) + " " + units[index];
}

async function localFetch(url: string, token: string, init: RequestInit = {}) {
  const parsed = validateWorkerRequestUrl(url);
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer " + token);
  const requestInit = { ...init, headers, redirect: "error" } as RequestInit & { targetAddressSpace?: "loopback" };
  if (parsed.protocol === "http:") requestInit.targetAddressSpace = "loopback";
  return fetch(new Request(parsed.href, requestInit));
}

export default function LocalAssetLibrary({ workerUrl, workerToken, connected }: {
  workerUrl: string;
  workerToken: string;
  connected: boolean;
}) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [folder, setFolder] = useState("");
  const [location, setLocation] = useState("");
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("Connect your PC to browse its local asset library.");

  const baseUrl = useMemo(() => {
    try { return normalizeWorkerBaseUrl(workerUrl); } catch { return ""; }
  }, [workerUrl]);

  const refresh = useCallback(async (folderOverride = folder) => {
    if (!connected || !workerToken.trim() || !baseUrl) return;
    setLoading(true);
    try {
      const query = new URLSearchParams();
      if (folderOverride) query.set("folder", folderOverride);
      const response = await localFetch(baseUrl + "/library" + (query.toString() ? "?" + query.toString() : ""), workerToken.trim(), { cache: "no-store" });
      const data = await response.json() as Listing & { detail?: string };
      if (response.status === 404) throw new Error("Update the PC worker to version 0.4.5 or newer from PC & tools to enable the Asset library.");
      if (!response.ok) throw new Error(data.detail ?? "Could not read local storage.");
      setListing(data);
      setLocation(data.root);
      setNotice("Connected to local disk. Files stay on this PC.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not read local storage.");
    } finally {
      setLoading(false);
    }
  }, [baseUrl, connected, folder, workerToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  function refreshAfter(action: string) {
    setNotice(action);
    void refresh();
  }

  async function uploadFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    if (!files.length || !baseUrl) return;
    setWorking(true);
    try {
      for (const file of files) {
        const query = new URLSearchParams();
        if (folder) query.set("folder", folder);
        const response = await localFetch(baseUrl + "/library/upload" + (query.toString() ? "?" + query.toString() : ""), workerToken.trim(), {
          method: "POST",
          headers: { "X-File-Name": encodeURIComponent(file.name), "Content-Type": "application/octet-stream" },
          body: file,
        });
        const data = await response.json() as { detail?: string };
        if (!response.ok) throw new Error(data.detail ?? "Upload failed for " + file.name);
      }
      refreshAfter(files.length + " file(s) imported to this PC.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setWorking(false);
      event.target.value = "";
    }
  }

  async function createFolder() {
    const name = window.prompt("New folder name");
    if (!name?.trim() || !baseUrl) return;
    const path = [folder, name.trim()].filter(Boolean).join("/");
    setWorking(true);
    try {
      const response = await localFetch(baseUrl + "/library/folders", workerToken.trim(), {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path }),
      });
      const data = await response.json() as { detail?: string };
      if (!response.ok) throw new Error(data.detail ?? "Folder creation failed.");
      refreshAfter("Folder created.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Folder creation failed."); }
    finally { setWorking(false); }
  }

  async function rename(entry: Entry) {
    const newName = window.prompt("Rename " + entry.name, entry.name);
    if (!newName?.trim() || newName.trim() === entry.name || !baseUrl) return;
    setWorking(true);
    try {
      const response = await localFetch(baseUrl + "/library/files", workerToken.trim(), {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: entry.path, new_name: newName.trim() }),
      });
      const data = await response.json() as { detail?: string };
      if (!response.ok) throw new Error(data.detail ?? "Rename failed.");
      refreshAfter("Asset renamed.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Rename failed."); }
    finally { setWorking(false); }
  }

  async function remove(entry: Entry) {
    if (!window.confirm("Delete " + entry.name + " from this PC? This cannot be undone." ) || !baseUrl) return;
    setWorking(true);
    try {
      const query = new URLSearchParams({ path: entry.path });
      const response = await localFetch(baseUrl + "/library/files?" + query.toString(), workerToken.trim(), { method: "DELETE" });
      const data = await response.json() as { detail?: string };
      if (!response.ok) throw new Error(data.detail ?? "Delete failed.");
      refreshAfter("Asset deleted from local storage.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Delete failed."); }
    finally { setWorking(false); }
  }

  async function download(entry: Entry) {
    if (!baseUrl) return;
    try {
      const query = new URLSearchParams({ path: entry.path });
      const response = await localFetch(baseUrl + "/library/download?" + query.toString(), workerToken.trim());
      if (!response.ok) {
        const data = await response.json() as { detail?: string };
        throw new Error(data.detail ?? "Download failed.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = entry.name;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Download failed."); }
  }

  async function changeLocation() {
    if (!location.trim() || !baseUrl) return;
    setWorking(true);
    try {
      const response = await localFetch(baseUrl + "/library/location", workerToken.trim(), {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: location.trim() }),
      });
      const data = await response.json() as Listing & { detail?: string };
      if (!response.ok) throw new Error(data.detail ?? "Could not change the local storage folder.");
      setFolder("");
      setListing(null);
      setLocation(data.root);
      setNotice("Local asset library location updated. Existing worker jobs and cache were left untouched.");
      void refresh("");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not change the local storage folder."); }
    finally { setWorking(false); }
  }

  const parent = folder.includes("/") ? folder.slice(0, folder.lastIndexOf("/")) : "";
  const canGoUp = Boolean(folder);

  return (
    <section className="create-card" aria-labelledby="asset-library-title">
      <div className="section-heading">
        <div><div className="eyebrow">LOCAL PC STORAGE · NO CLOUD BUCKETS</div><h2 id="asset-library-title">Asset library</h2></div>
        <span className="step-label">{connected ? "PC CONNECTED" : "PC OFFLINE"}</span>
      </div>
      <p className="lead">Manage models, images, Flow video clips, narration, music, project files and rendered MP4s directly on your PC. FrameForge does not upload these assets to cloud storage.</p>
      {!connected ? <div className="notice">Connect your Windows PC in PC &amp; tools first. The library is served only by your authenticated local worker.</div> : <>
        {listing && <div className="stats" style={{ margin: "16px 0" }}>
          <div className="stat"><span>LIBRARY USED</span><b className="stat-word">{bytes(listing.used_bytes)}</b><small>{listing.file_count} files · {listing.folder_count} folders</small></div>
          <div className="stat"><span>PC DISK FREE</span><b className="stat-word">{bytes(listing.disk_free_bytes)}</b><small>of {bytes(listing.disk_total_bytes)}</small></div>
          <div className="stat"><span>STORAGE LOCATION</span><b className="stat-word" style={{ fontSize: 13, overflowWrap: "anywhere" }}>Local folder</b><small style={{ overflowWrap: "anywhere" }}>{listing.root}</small></div>
        </div>}
        <div className="field" style={{ marginBottom: 16 }}>
          <label htmlFor="library-location">LOCAL STORAGE FOLDER · ON THIS PC</label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input id="library-location" value={location} onChange={(event) => setLocation(event.target.value)} placeholder="C:\\FrameForgeLibrary" style={{ flex: "1 1 280px", minHeight: 42, padding: "10px 12px", borderRadius: 8 }} />
            <button className="secondary" type="button" onClick={() => void changeLocation()} disabled={working || !location.trim()}>Change location</button>
          </div>
          <small>Use an absolute local folder path. Changing this location does not move existing library files; the old folder stays on disk. Existing jobs, cache, worker token and renders are preserved.</small>
        </div>
        <div className="form-bottom" style={{ alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
          <div style={{ flex: "1 1 220px" }}>
            <div className="eyebrow">CURRENT FOLDER</div>
            <b>{folder || "Library root"}</b>
          </div>
          <button className="secondary" type="button" onClick={() => setFolder(parent)} disabled={!canGoUp}>↑ Up</button>
          <button className="secondary" type="button" onClick={() => void createFolder()} disabled={working}>＋ New folder</button>
          <label className="primary" style={{ display: "inline-flex", alignItems: "center", cursor: working ? "wait" : "pointer", opacity: working ? .6 : 1 }}>
            {working ? "Working…" : "＋ Import files"}
            <input type="file" multiple hidden disabled={working} onChange={(event) => void uploadFiles(event)} />
          </label>
          <button className="secondary" type="button" onClick={() => void refresh()} disabled={loading || working}>↻ Refresh</button>
        </div>
        <div className="notice" role="status">{notice}</div>
        <div className="project-list" style={{ marginTop: 12 }}>
          {loading && <div className="notice">Reading local folder…</div>}
          {!loading && listing?.entries.length === 0 && <div className="notice">This folder is empty. Import files or create a folder to begin.</div>}
          {listing?.entries.map((entry) => <article className="project" key={entry.path}>
            <div className="project-thumb"><span>{entry.kind === "folder" ? "DIR" : (entry.extension.replace(".", "").slice(0, 4) || "FILE").toUpperCase()}</span></div>
            <div className="project-info"><b>{entry.name}</b><small>{entry.kind === "folder" ? "Folder" : bytes(entry.size_bytes)} · {new Date(entry.modified * 1000).toLocaleString()}</small></div>
            <div className="job-status planning"><i></i>{entry.kind === "folder" ? "Folder" : "On this PC"}</div>
            {entry.kind === "folder"
              ? <button className="more" type="button" onClick={() => setFolder(entry.path)}>Open →</button>
              : <button className="more" type="button" onClick={() => void download(entry)}>Download</button>}
            <button className="more" type="button" onClick={() => void rename(entry)} disabled={working}>Rename</button>
            <button className="more" type="button" onClick={() => void remove(entry)} disabled={working}>Delete</button>
          </article>)}
        </div>
        <p className="lead" style={{ marginTop: 16 }}>Tip: import Google Flow exports into <code>assets/videos</code>, audio into <code>assets/audio</code>, and reusable Blender models into <code>assets/models</code>. Open the matching folder before importing.</p>
      </>}
    </section>
  );
}
