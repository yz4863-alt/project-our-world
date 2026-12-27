"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Search, Upload, X } from "lucide-react";
import type { Location, UploadRecord } from "./tripTypes";

type Place = Omit<Location, "photos">;
const API = "/.netlify/functions/uploads";

async function preparePhoto(file: File): Promise<Blob> {
  if (file.size > 40 * 1024 * 1024) throw new Error("Choose a photo smaller than 40 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); } catch { throw new Error("This photo format cannot be opened. Choose a JPEG, PNG, or WebP photo."); }
    const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare this photo.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not prepare this photo.")), "image/jpeg", 0.86));
    if (blob.size > 3 * 1024 * 1024) throw new Error("This photo is too large. Please choose a smaller photo.");
    return blob;
  } finally { URL.revokeObjectURL(url); }
}

export default function UploadPhoto({ locations, onUploaded }: { locations: Location[]; onUploaded: (record: UploadRecord) => void }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="upload-launch" aria-label="Upload a photo" title="Upload a photo" onClick={() => setOpen(true)}><Upload size={22} /></button>
    {open && <UploadDialog locations={locations} onClose={() => setOpen(false)} onUploaded={onUploaded} />}
  </>;
}

function UploadDialog({ locations, onClose, onUploaded }: { locations: Location[]; onClose: () => void; onUploaded: (record: UploadRecord) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const fileVersion = useRef(0);
  const submissionId = useRef("");
  const [step, setStep] = useState<"password" | "location" | "photo" | "success">("password");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"existing" | "search" | "coordinates">("existing");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [searched, setSearched] = useState(false);
  const [place, setPlace] = useState<Place | null>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState("");
  const [caption, setCaption] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    element?.showModal();
    return () => { element?.close(); previous?.focus(); fileVersion.current += 1; };
  }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => { dialog.current?.querySelector<HTMLElement>("input, select, textarea, [data-primary]")?.focus(); }, [step, mode]);

  async function request(action: string, body?: FormData) {
    const response = await fetch(`${API}?${action}`, { method: "POST", headers: { "x-upload-password": password }, body, signal: AbortSignal.timeout(45000) });
    const data = await response.json().catch(() => ({ error: "Uploads are unavailable. Please try again later." }));
    if (!response.ok || data.error) throw new Error(data.error || "Could not complete the request.");
    return data;
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError("");
    try { await action(); } catch (error) { setError(error instanceof Error ? error.message : "Please try again."); }
    finally { setBusy(false); }
  }
  function choose(location: Place) { setPlace(location); setError(""); setStep("photo"); }
  function coordinates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const lat = Number(data.get("lat"));
    const lng = Number(data.get("lng"));
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) { setError("Check the latitude and longitude."); return; }
    choose({ id: `custom-${crypto.randomUUID()}`, name: String(data.get("name")).trim(), country: String(data.get("country")).trim(), region: "", lat, lng, visitedBy: "Jason + Ania" });
  }
  async function selectPhoto(file?: File) {
    const version = ++fileVersion.current;
    setPhoto(null); setPreview(""); setError("");
    if (!file) { setPreparing(false); return; }
    setPreparing(true);
    try {
      const prepared = await preparePhoto(file);
      if (version === fileVersion.current) {
        setPhoto(prepared);
        setPreview(URL.createObjectURL(prepared));
        submissionId.current = crypto.randomUUID();
      }
    } catch (error) { if (version === fileVersion.current) setError((error as Error).message); }
    finally { if (version === fileVersion.current) setPreparing(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!place || !photo || preparing) return;
    void run(async () => {
      const body = new FormData();
      body.set("id", submissionId.current); body.set("location", JSON.stringify(place));
      body.set("photo", photo, "photo.jpg"); body.set("caption", caption);
      const result = await request("action=upload", body);
      if (!result.upload) throw new Error("The upload could not be confirmed. Please try again.");
      onUploaded(result.upload); setPassword(""); setStep("success");
    });
  }

  return <dialog ref={dialog} className="upload-dialog" aria-labelledby="upload-heading" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="upload-heading">
      <h2 id="upload-heading">{step === "password" ? "Unlock uploads" : step === "location" ? "Choose a place" : step === "success" ? "Added to our world" : "Add a photo"}</h2>
      <button className="upload-icon" type="button" aria-label="Close upload" title="Close" disabled={busy} onClick={onClose}><X size={22} /></button>
    </header>
    <div className="upload-body" aria-busy={busy || preparing}>
      {step === "password" && <form onSubmit={(event) => { event.preventDefault(); void run(async () => { await request("action=auth"); setStep("location"); }); }}>
        <label>Password<input type="password" inputMode="numeric" autoComplete="off" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <button className="password-submit" disabled={busy}>{busy ? "Checking..." : "Continue"}</button>
      </form>}
      {step === "location" && <>
        <div className="upload-modes" role="group" aria-label="Location method">{(["existing", "search", "coordinates"] as const).map((value) => <button key={value} type="button" aria-pressed={mode === value} disabled={busy} onClick={() => { setMode(value); setError(""); }}>{value === "existing" ? "Our pins" : value === "search" ? "Search" : "Coordinates"}</button>)}</div>
        {mode === "existing" && <form onSubmit={(event) => { event.preventDefault(); const id = new FormData(event.currentTarget).get("pin"); const selected = locations.find((item) => item.id === id); if (selected) choose(selected); }}>
          <label>Location<select aria-label="Location" name="pin" defaultValue="" required><option value="" disabled>Choose a pin</option>{locations.map((item) => <option key={item.id} value={item.id}>{item.name}{item.country ? `, ${item.country}` : ""}</option>)}</select></label>
          <button className="password-submit">Continue</button>
        </form>}
        {mode === "search" && <>
          <form className="upload-search" onSubmit={(event) => { event.preventDefault(); void run(async () => { setSearched(false); setResults([]); const data = await request(`action=search&q=${encodeURIComponent(query.trim())}`); setResults(data.places); setSearched(true); }); }}>
            <label>Place name<input required minLength={2} maxLength={160} value={query} onChange={(event) => { setQuery(event.target.value); setResults([]); setSearched(false); }} /></label>
            <button className="upload-icon" disabled={busy} aria-label="Search places" title="Search"><Search size={22} /></button>
          </form>
          {busy && <p role="status">Searching...</p>}
          <ul className="upload-results">{results.map((item, index) => <li key={`${item.id}-${index}`}><button type="button" onClick={() => choose(item)}>{item.name}<small>{[item.region, item.country].filter((v, i, a) => v && a.indexOf(v) === i).join(", ")} · {item.lat.toFixed(4)}, {item.lng.toFixed(4)}</small></button></li>)}</ul>
          {searched && results.length === 0 && <p>No places found. Try another name or use coordinates.</p>}
          <p className="upload-attribution">Search by <a href="https://photon.komoot.io" target="_blank" rel="noreferrer">Photon</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a></p>
        </>}
        {mode === "coordinates" && <form onSubmit={coordinates}>
          <label>Place name<input name="name" required maxLength={120} /></label>
          <label>Country<input name="country" maxLength={120} /></label>
          <div className="upload-coordinate-fields">
            <label>Latitude<input name="lat" type="number" step="any" min="-90" max="90" placeholder="31.2304" required /></label>
            <label>Longitude<input name="lng" type="number" step="any" min="-180" max="180" placeholder="121.4737" required /></label>
          </div>
          <button className="password-submit">Continue</button>
        </form>}
      </>}
      {step === "photo" && <form onSubmit={submit}>
        <button className="upload-back" type="button" disabled={busy} onClick={() => setStep("location")}><ArrowLeft size={18} />{place?.name}{place?.country ? `, ${place.country}` : ""}</button>
        <label>Photo<input type="file" accept="image/*" disabled={busy || preparing} onChange={(event) => void selectPhoto(event.target.files?.[0])} /></label>
        {preparing && <p role="status">Preparing photo...</p>}
        {preview && <img className="upload-preview" src={preview} alt="Photo to upload" />}
        <label>Caption<textarea maxLength={2000} rows={3} value={caption} disabled={busy} onChange={(event) => setCaption(event.target.value)} /></label>
        <button className="password-submit" disabled={!photo || busy || preparing}>{busy ? "Uploading..." : "Add to our world"}</button>
      </form>}
      {step === "success" && <><p>Your photo is now visible to everyone visiting the map.</p><button data-primary className="password-submit" onClick={onClose}>Done</button></>}
      {error && <p className="password-error" role="alert">{error}</p>}
    </div>
  </dialog>;
}
