"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ListOrdered, Trash2, X } from "lucide-react";
import type { Location, Photo } from "./tripTypes";

export function PhotoPress({ photo, onOpen, onHold, children, className = "photo-tile" }: {
  photo: Photo; onOpen: () => void; onHold: () => void; children: ReactNode; className?: string;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef({ x: 0, y: 0 });
  const held = useRef(false);
  const cancel = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return <button type="button" className={className} aria-label={`Open ${photo.title}`}
    onPointerDown={(event) => {
      cancel(); held.current = false;
      if (!event.isPrimary || event.button !== 0) return;
      start.current = { x: event.clientX, y: event.clientY };
      timer.current = setTimeout(() => { timer.current = null; held.current = true; onHold(); }, 550);
    }}
    onPointerMove={(event) => {
      if (timer.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 10) { cancel(); held.current = true; }
    }}
    onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
    onClick={(event) => { if (held.current) { event.preventDefault(); held.current = false; } else onOpen(); }}
    onContextMenu={(event) => { event.preventDefault(); cancel(); held.current = true; onHold(); }}
    onKeyDown={(event) => {
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) { event.preventDefault(); cancel(); onHold(); }
    }}
  >{children}</button>;
}

export default function PhotoActions({ location, photo, onClose, onChanged }: {
  location: Location; photo: Photo; onClose: () => void; onChanged: (places: Location[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"menu" | "password" | "remove" | "reorder">("menu");
  const [action, setAction] = useState<"remove" | "reorder">("remove");
  const [password, setPassword] = useState("");
  const [photos, setPhotos] = useState(location.photos);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    element?.showModal();
    return () => { element?.close(); previous?.focus(); };
  }, []);
  useEffect(() => { dialog.current?.querySelector<HTMLElement>("input, [data-primary]")?.focus(); }, [mode]);

  async function request(action: string, body?: object) {
    const response = await fetch(`/.netlify/functions/uploads?action=${action}`, {
      method: "POST", headers: { "x-upload-password": password, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000),
    });
    const result = await response.json().catch(() => ({ error: "Photo editing is unavailable. Please try again." }));
    if (!response.ok || result.error) throw new Error(result.error || "Could not save your changes.");
    return result;
  }
  async function run(task: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError("");
    try { await task(); } catch (error) { setError(error instanceof Error ? error.message : "Please try again."); }
    finally { pending.current = false; setBusy(false); }
  }
  function choose(next: "remove" | "reorder") { setAction(next); setMode("password"); setError(""); }
  function move(index: number, direction: number) {
    const next = [...photos];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    setPhotos(next);
    setAnnouncement(`Photo moved to position ${index + direction + 1} of ${photos.length}`);
  }
  function save() {
    void run(async () => {
      const result = await request(mode, mode === "remove"
        ? { locationId: location.id, photoId: photo.id }
        : { locationId: location.id, photoIds: photos.map((item) => item.id) });
      if (!Array.isArray(result.locations)) throw new Error("Could not confirm the change. Please try again.");
      onChanged(result.locations); onClose();
    });
  }
  return <dialog ref={dialog} className="upload-dialog photo-actions" aria-labelledby="photo-actions-heading"
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="upload-heading">
      <h2 id="photo-actions-heading">{mode === "menu" ? "Photo options" : mode === "password" ? "Unlock editing" : mode === "remove" ? "Remove photo?" : "Rearrange photos"}</h2>
      <button className="upload-icon" aria-label="Close photo options" title="Close" disabled={busy} onClick={onClose}><X size={22} /></button>
    </header>
    <div className="upload-body" aria-busy={busy}>
      {mode === "menu" && <>
        <img className="photo-action-preview" src={photo.thumb} alt={photo.title} draggable={false} />
        <button data-primary className="photo-action-command" onClick={() => choose("reorder")} disabled={location.photos.length < 2}><ListOrdered size={20} />Rearrange photos</button>
        <button className="photo-action-command photo-action-danger" onClick={() => choose("remove")}><Trash2 size={20} />Remove photo</button>
      </>}
      {mode === "password" && <form onSubmit={(event) => { event.preventDefault(); void run(async () => { const result = await request("auth"); if (result.ok !== true) throw new Error("Could not verify password."); setMode(action); }); }}>
        <label>Password<input type="password" inputMode="numeric" autoComplete="off" required value={password} disabled={busy} onChange={(event) => setPassword(event.target.value)} /></label>
        <button className="password-submit" disabled={busy}>{busy ? "Checking..." : "Continue"}</button>
      </form>}
      {mode === "remove" && <>
        <img className="photo-action-preview" src={photo.thumb} alt={photo.title} draggable={false} />
        <p>{location.photos.length === 1 ? `This is the last photo in ${location.name}. Its pin will also be removed.` : `Remove this photo from ${location.name}?`}</p>
        <button data-primary className="password-submit photo-action-danger" disabled={busy} onClick={save}>{busy ? "Removing..." : "Remove photo"}</button>
        <button className="password-submit" disabled={busy} onClick={onClose}>Cancel</button>
      </>}
      {mode === "reorder" && <>
        <ol className="photo-order-list">{photos.map((item, index) => <li key={item.id}>
          <img src={item.thumb} alt={item.title} draggable={false} />
          <span>{index + 1}</span>
          <button className="upload-icon" aria-label={`Move photo ${index + 1} earlier`} title="Move earlier" disabled={busy || index === 0} onClick={() => move(index, -1)}><ArrowUp size={20} /></button>
          <button className="upload-icon" aria-label={`Move photo ${index + 1} later`} title="Move later" disabled={busy || index === photos.length - 1} onClick={() => move(index, 1)}><ArrowDown size={20} /></button>
        </li>)}</ol>
        <p className="photo-order-announcement" aria-live="polite">{announcement}</p>
        <button className="password-submit" disabled={busy} onClick={save}>{busy ? "Saving..." : "Save order"}</button>
        <button className="password-submit" disabled={busy} onClick={onClose}>Cancel</button>
      </>}
      {error && <p className="password-error" role="alert">{error}</p>}
    </div>
  </dialog>;
}
