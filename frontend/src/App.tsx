import { FormEvent, PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import "./prompt-settings.css";
import "./image-editor.css";
import "./navigation.css";
import "./post-actions.css";
import "./confirmation-modal.css";
import "./archive-modal.css";
import CalendarView from "./CalendarView";
import LibraryView from "./LibraryView";
import GenerationLoader from "./GenerationLoader";

const API = import.meta.env.VITE_API_URL || "http://localhost:8000";

export type Post = {
  id: number;
  caption: string;
  image_url: string;
  status: string;
  scheduled_at: string | null;
  published_at: string | null;
  error_message: string | null;
};

type CropMode = "contain" | "cover";
type InstagramFormat = "portrait" | "square" | "landscape";

const instagramFormats: Record<InstagramFormat, {
  label: string;
  ratio: string;
  width: number;
  height: number;
}> = {
  portrait: { label: "Portrait", ratio: "4:5", width: 1080, height: 1350 },
  square: { label: "Carré", ratio: "1:1", width: 1080, height: 1080 },
  landscape: { label: "Paysage", ratio: "1.91:1", width: 1080, height: 566 }
};

const labels: Record<string, string> = {
  draft: "Brouillon", scheduled: "Planifié", publishing: "Envoi",
  published: "Publié", failed: "Échec", archived: "Archivé"
};
const frenchMonths = [
  "Janvier", "Février", "Mars", "Avril", "Mai", "Juin",
  "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"
];

function localDateTimeValue(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

export default function App() {
  const [activeView, setActiveView] = useState<"overview" | "calendar" | "library">("overview");
  const [posts, setPosts] = useState<Post[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [instagramFormat, setInstagramFormat] = useState<InstagramFormat>("portrait");
  const [cropMode, setCropMode] = useState<CropMode>("contain");
  const [containSize, setContainSize] = useState(100);
  const [zoom, setZoom] = useState(0);
  const [imagePosition, setImagePosition] = useState({ x: 0, y: 0 });
  const dragStart = useRef<{ x: number; y: number; positionX: number; positionY: number } | null>(null);
  const cropPreviewRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLFormElement | null>(null);
  const [caption, setCaption] = useState("");
  const [subject, setSubject] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [promptOpen, setPromptOpen] = useState(false);
  const [promptSaving, setPromptSaving] = useState(false);
  const [editingPostId, setEditingPostId] = useState<number | null>(null);
  const [postToDelete, setPostToDelete] = useState<Post | null>(null);
  const [postToArchive, setPostToArchive] = useState<Post | null>(null);
  const [busy, setBusy] = useState(false);
  const [generatingCaption, setGeneratingCaption] = useState(false);
  const [notice, setNotice] = useState("");

  const loadPosts = async () => {
    const response = await fetch(`${API}/api/posts`);
    if (response.ok) setPosts(await response.json());
  };

  const loadSystemPrompt = async () => {
    const response = await fetch(`${API}/api/settings/system-prompt`);
    if (response.ok) setSystemPrompt((await response.json()).prompt);
  };

  useEffect(() => { loadPosts(); loadSystemPrompt(); }, []);
  useEffect(() => {
    if (!file) {
      setPreview("");
      setImageSize({ width: 0, height: 0 });
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    const image = new Image();
    image.onload = () => {
      setImageSize({ width: image.naturalWidth, height: image.naturalHeight });
      if (editingPostId) {
        const ratio = image.naturalWidth / image.naturalHeight;
        setInstagramFormat(ratio > 1.5 ? "landscape" : ratio > 0.95 ? "square" : "portrait");
        setCropMode("contain");
        setContainSize(100);
        setZoom(0);
        setImagePosition({ x: 0, y: 0 });
      } else if (image.naturalHeight > image.naturalWidth) {
        setInstagramFormat("square");
        setCropMode("contain");
        setContainSize(100);
        setZoom(0);
        setImagePosition({ x: 0, y: 0 });
      }
    };
    image.src = url;
    return () => URL.revokeObjectURL(url);
  }, [editingPostId, file]);

  const zoomScale = useMemo(() => {
    if (!imageSize.width || !imageSize.height) return 1;
    const target = instagramFormats[instagramFormat];
    const containScale = Math.min(target.width / imageSize.width, target.height / imageSize.height);
    const coverScale = Math.max(target.width / imageSize.width, target.height / imageSize.height);
    if (cropMode === "contain") return containSize / 100;
    const coverRatio = coverScale / containScale * 1.01;
    if (zoom < 0) {
      const progress = -zoom / 100;
      return coverRatio * Math.pow(0.01 / coverRatio, progress);
    }
    return coverRatio * (1 + zoom / 100);
  }, [containSize, cropMode, imageSize, instagramFormat, zoom]);

  useEffect(() => {
    const element = cropPreviewRef.current;
    if (!element || !preview) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const direction = event.deltaY < 0 ? 1 : -1;
      if (cropMode === "contain") {
        setContainSize(value => Math.max(1, Math.min(100, value + direction * 4)));
      } else {
        setZoom(value => Math.max(-100, Math.min(100, value + direction * 5)));
      }
    };
    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  }, [cropMode, preview]);

  const nextPost = useMemo(
    () => posts.filter(p => p.status === "scheduled").sort((a, b) =>
      (a.scheduled_at || "").localeCompare(b.scheduled_at || ""))[0],
    [posts]
  );

  const scheduledAtFrench = useMemo(() => {
    if (!scheduledAt) return "";
    return new Date(scheduledAt).toLocaleString("fr-FR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }, [scheduledAt]);

  const scheduledParts = useMemo(() => {
    const date = scheduledAt ? new Date(scheduledAt) : new Date();
    return {
      day: date.getDate(),
      month: date.getMonth(),
      year: date.getFullYear(),
      time: `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
    };
  }, [scheduledAt]);

  const scheduledMonthDays = new Date(scheduledParts.year, scheduledParts.month + 1, 0).getDate();

  function updateScheduledDate(part: "day" | "month" | "year" | "hour" | "minute", value: string) {
    const next = { ...scheduledParts };
    let [hours, minutes] = next.time.split(":").map(Number);
    if (part === "hour") hours = Number(value);
    else if (part === "minute") minutes = Number(value);
    else next[part] = Number(value);
    const maxDay = new Date(next.year, next.month + 1, 0).getDate();
    const date = new Date(next.year, next.month, Math.min(next.day, maxDay), hours, minutes);
    setScheduledAt(localDateTimeValue(date));
  }

  function nextAvailablePublishingSlot() {
    const occupiedDays = new Set(
      posts
        .filter(post => post.status === "scheduled" && post.scheduled_at)
        .map(post => {
          const date = new Date(post.scheduled_at!);
          return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
        })
    );
    const now = new Date();
    const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 21, 0, 0, 0);
    if (candidate <= now) candidate.setDate(candidate.getDate() + 1);
    while (occupiedDays.has(`${candidate.getFullYear()}-${candidate.getMonth()}-${candidate.getDate()}`)) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return localDateTimeValue(candidate);
  }

  function selectNewImage(selectedFile: File | null) {
    setFile(selectedFile);
    resetImageEditor();
    if (selectedFile && !editingPostId) {
      setScheduledAt(nextAvailablePublishingSlot());
    }
  }

  async function generate() {
    if (!subject.trim()) return setNotice("Indique d’abord le sujet du post.");
    setBusy(true);
    setGeneratingCaption(true);
    setNotice("");
    try {
      const form = new FormData();
      form.append("subject", subject);
      form.append("tone", "chaleureux");
      form.append("call_to_action", "");
      if (file) {
        const instagramImage = await createInstagramImage(file);
        form.append("image", instagramImage, `vision-${instagramFormat}.jpg`);
      }
      const response = await fetch(`${API}/api/captions/generate`, {
        method: "POST",
        body: form
      });
      const data = await response.json();
      if (!response.ok) return setNotice(data.detail || "La génération a échoué.");
      setCaption(data.caption);
      setNotice(data.cached
        ? "Description récupérée depuis le brouillon, sans consommer de tokens."
        : "Nouvelle description générée et mémorisée.");
    } catch {
      setNotice("Impossible de joindre l’API FastAPI.");
    } finally {
      setBusy(false);
      setGeneratingCaption(false);
    }
  }

  async function saveSystemPrompt() {
    if (systemPrompt.trim().length < 20) {
      return setNotice("Le prompt système doit contenir au moins 20 caractères.");
    }
    setPromptSaving(true);
    setNotice("");
    try {
      const response = await fetch(`${API}/api/settings/system-prompt`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: systemPrompt })
      });
      const data = await response.json();
      if (!response.ok) return setNotice(data.detail || "Le prompt n’a pas pu être enregistré.");
      setSystemPrompt(data.prompt);
      setNotice("Prompt système enregistré. Il sera utilisé dès la prochaine génération.");
      setPromptOpen(false);
    } catch {
      setNotice("Impossible de joindre l’API FastAPI.");
    } finally {
      setPromptSaving(false);
    }
  }

  async function createInstagramImage(source: File): Promise<Blob> {
    const url = URL.createObjectURL(source);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement("canvas");
      const target = instagramFormats[instagramFormat];
      canvas.width = target.width;
      canvas.height = target.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas indisponible");

      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      const containScale = Math.min(
        canvas.width / image.naturalWidth,
        canvas.height / image.naturalHeight
      );
      const scale = containScale * zoomScale;
      const width = image.naturalWidth * scale;
      const height = image.naturalHeight * scale;
      context.drawImage(
        image,
        (canvas.width - width) / 2 + canvas.width * imagePosition.x / 100,
        (canvas.height - height) / 2 + canvas.height * imagePosition.y / 100,
        width,
        height
      );
      return await new Promise((resolve, reject) =>
        canvas.toBlob(
          blob => blob ? resolve(blob) : reject(new Error("Conversion impossible")),
          "image/jpeg",
          0.92
        )
      );
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function startImageDrag(event: PointerEvent<HTMLDivElement>) {
    if (!preview) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStart.current = {
      x: event.clientX,
      y: event.clientY,
      positionX: imagePosition.x,
      positionY: imagePosition.y
    };
  }

  function moveImage(event: PointerEvent<HTMLDivElement>) {
    if (!dragStart.current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = dragStart.current.positionX + (event.clientX - dragStart.current.x) / bounds.width * 100;
    const y = dragStart.current.positionY + (event.clientY - dragStart.current.y) / bounds.height * 100;
    setImagePosition({
      x: Math.max(-100, Math.min(100, x)),
      y: Math.max(-100, Math.min(100, y))
    });
  }

  function stopImageDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragStart.current = null;
  }

  function resetImageEditor() {
    setCropMode("contain");
    setContainSize(100);
    setZoom(0);
    setImagePosition({ x: 0, y: 0 });
  }

  function applySquareFit() {
    setInstagramFormat("square");
    setCropMode("contain");
    setContainSize(100);
    setZoom(0);
    setImagePosition({ x: 0, y: 0 });
  }

  function removeImage() {
    setFile(null);
    setPreview("");
    setImageSize({ width: 0, height: 0 });
    setInstagramFormat("portrait");
    resetImageEditor();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return setNotice("Ajoute une image.");
    setBusy(true);
    const data = new FormData();
    try {
      const instagramImage = await createInstagramImage(file);
      data.append("image", instagramImage, `instagram-${instagramFormat}.jpg`);
    } catch {
      setBusy(false);
      return setNotice("L’image n’a pas pu être recadrée.");
    }
    data.append("caption", caption);
    if (scheduledAt) data.append("scheduled_at", new Date(scheduledAt).toISOString());
    const response = await fetch(
      editingPostId ? `${API}/api/posts/${editingPostId}` : `${API}/api/posts`,
      { method: editingPostId ? "PUT" : "POST", body: data }
    );
    setBusy(false);
    if (!response.ok) return setNotice((await response.json()).detail || "Une erreur est survenue.");
    setNotice(editingPostId
      ? "Brouillon mis à jour."
      : scheduledAt ? "Publication planifiée." : "Brouillon enregistré.");
    setEditingPostId(null);
    setFile(null); setInstagramFormat("portrait"); setCropMode("contain"); setContainSize(100); setZoom(0); setImagePosition({ x: 0, y: 0 }); setCaption(""); setSubject(""); setScheduledAt("");
    await loadPosts();
  }

  async function publish(id: number) {
    setBusy(true);
    await fetch(`${API}/api/posts/${id}/publish`, { method: "POST" });
    await loadPosts();
    setBusy(false);
  }

  async function deletePost(post: Post) {
    setPostToDelete(post);
  }

  async function confirmPostDeletion() {
    if (!postToDelete) return;
    const post = postToDelete;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(`${API}/api/posts/${post.id}`, { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json();
        return setNotice(data.detail || "La suppression a échoué.");
      }
      if (editingPostId === post.id) cancelPostEditing();
      setPostToDelete(null);
      setNotice(post.status === "scheduled" ? "Publication programmée supprimée." : "Brouillon supprimé.");
      await loadPosts();
    } catch {
      setNotice("Impossible de joindre l’API FastAPI.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmPostArchiving() {
    if (!postToArchive) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(`${API}/api/posts/${postToArchive.id}/archive`, { method: "POST" });
      if (!response.ok) {
        const data = await response.json();
        return setNotice(data.detail || "L’archivage a échoué.");
      }
      setPostToArchive(null);
      setNotice("Publication archivée. Son image est conservée.");
      await loadPosts();
    } catch {
      setNotice("Impossible de joindre l’API FastAPI.");
    } finally {
      setBusy(false);
    }
  }

  async function startEditingPost(post: Post) {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(`${API}/api/posts/${post.id}/image`, { cache: "no-store" });
      if (!response.ok) throw new Error("Image introuvable");
      const blob = await response.blob();
      const draftFile = new File([blob], `brouillon-${post.id}.jpg`, { type: blob.type || "image/jpeg" });
      setFile(draftFile);
      setCaption(post.caption);
      setSubject("");
      setScheduledAt(post.scheduled_at
        ? new Date(new Date(post.scheduled_at).getTime() - new Date(post.scheduled_at).getTimezoneOffset() * 60000)
            .toISOString().slice(0, 16)
        : "");
      setEditingPostId(post.id);
      setNotice("Brouillon chargé dans l’éditeur.");
      requestAnimationFrame(() => composerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch {
      setNotice("Impossible de charger l’image du brouillon.");
    } finally {
      setBusy(false);
    }
  }

  async function editPostFromCalendar(post: Post) {
    setActiveView("overview");
    await startEditingPost(post);
  }

  function cancelPostEditing() {
    setEditingPostId(null);
    removeImage();
    setCaption("");
    setSubject("");
    setScheduledAt("");
    setNotice("Modification annulée.");
  }

  return (
    <div className="shell">
      <aside>
        <div className="brand"><span>AI</span> AutoInsta</div>
        <nav>
          <button className={activeView === "overview" ? "active" : ""} onClick={() => setActiveView("overview")}>Vue d’ensemble</button>
          <button className={activeView === "calendar" ? "active" : ""} onClick={() => setActiveView("calendar")}>Calendrier</button>
          <button className={activeView === "library" ? "active" : ""} onClick={() => setActiveView("library")}>Bibliothèque</button>
          <button disabled>Paramètres</button>
        </nav>
        <div className="connection"><i /> Instagram en mode démo</div>
      </aside>
      <main>
        <header><div><p className="eyebrow">STUDIO DE PUBLICATION</p><h1>Bonjour, créateur.</h1></div><div className="avatar">A</div></header>
        {activeView === "calendar" && <CalendarView posts={posts} onEdit={editPostFromCalendar} />}
        {activeView === "library" && <LibraryView posts={posts} onScheduled={loadPosts} />}
        <div style={{ display: activeView === "overview" ? "contents" : "none" }}>
        <section className="stats">
          <article><small>PUBLICATIONS</small><strong>{posts.length}</strong><span>au total</span></article>
          <article><small>PLANIFIÉES</small><strong>{posts.filter(p => p.status === "scheduled").length}</strong><span>à venir</span></article>
          <article className="next"><small>PROCHAINE PUBLICATION</small><strong>{nextPost ? new Date(nextPost.scheduled_at!).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "—"}</strong><span>{nextPost ? new Date(nextPost.scheduled_at!).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "rien de prévu"}</span></article>
        </section>
        <section className={`prompt-settings ${promptOpen ? "open" : ""}`}>
          <button type="button" className="prompt-heading" onClick={() => setPromptOpen(value => !value)}>
            <span><small>PROMPT MISTRAL</small><b>Identité éditoriale du compte</b></span>
            <span className="prompt-action">{promptOpen ? "Fermer" : "Modifier"}</span>
          </button>
          {promptOpen && <div className="prompt-editor">
            <p>Ce message est envoyé à Mistral comme prompt système pour chaque nouvelle description.</p>
            <textarea
              value={systemPrompt}
              onChange={event => setSystemPrompt(event.target.value)}
              rows={9}
              maxLength={10000}
              placeholder="Décris le compte, son audience, son ton et les règles à respecter…"
            />
            <div className="prompt-footer">
              <small>{systemPrompt.length} / 10 000</small>
              <button type="button" onClick={saveSystemPrompt} disabled={promptSaving}>
                {promptSaving ? "Enregistrement…" : "Enregistrer le prompt"}
              </button>
            </div>
          </div>}
        </section>
        <div className="workspace">
          <form ref={composerRef} onSubmit={submit} className="composer">
            <div className="section-title">
              <div>
                <p className="eyebrow">{editingPostId ? "MODIFICATION DU BROUILLON" : "NOUVELLE CRÉATION"}</p>
                <h2>{editingPostId ? "Modifier la publication" : "Préparer une publication"}</h2>
              </div>
              {editingPostId && <button type="button" onClick={cancelPostEditing}>Annuler</button>}
            </div>
            {!preview ? <label className="dropzone">
              <><b>Dépose ton image ici</b><span>JPEG, PNG ou WebP · recadrage automatique</span></>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => selectNewImage(e.target.files?.[0] || null)} />
            </label> : <>
              <div
                ref={cropPreviewRef}
                className="dropzone has-image crop-preview"
                style={{ aspectRatio: `${instagramFormats[instagramFormat].width} / ${instagramFormats[instagramFormat].height}` }}
                onPointerDown={startImageDrag}
                onPointerMove={moveImage}
                onPointerUp={stopImageDrag}
                onPointerCancel={stopImageDrag}
              >
                <img
                  src={preview}
                  style={{
                    objectFit: "contain",
                    transform: `scale(${zoomScale}) translate(${imagePosition.x / zoomScale}%, ${imagePosition.y / zoomScale}%)`
                  }}
                  draggable={false}
                />
              </div>
              <div className="image-toolbar">
                <button type="button" className="auto-frame" onClick={applySquareFit}>Cadrage blanc</button>
                <label className="replace-image">
                  Changer l’image
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { setFile(e.target.files?.[0] || null); resetImageEditor(); }} />
                </label>
                <button type="button" onClick={resetImageEditor}>Recentrer</button>
                <button type="button" className="remove-image" onClick={removeImage}>Supprimer</button>
              </div>
            </>}
            {preview && <div className="crop-controls">
              <span className="drag-hint">↔ Fais glisser pour déplacer · utilise la molette pour zoomer</span>
              <span className="crop-label">Cadre Instagram</span>
              <div className="format-modes">
                {(Object.entries(instagramFormats) as [InstagramFormat, typeof instagramFormats[InstagramFormat]][]).map(([key, format]) =>
                  <button
                    type="button"
                    key={key}
                    className={instagramFormat === key ? "active" : ""}
                    onClick={() => { setInstagramFormat(key); setCropMode("contain"); setContainSize(100); setZoom(0); setImagePosition({ x: 0, y: 0 }); }}
                  >
                    <b>{format.label}</b><small>{format.ratio}</small>
                  </button>
                )}
              </div>
              <span className="crop-label">Placement de la photo</span>
              <div className="crop-modes">
                <button type="button" className={cropMode === "contain" ? "active" : ""} onClick={() => { setCropMode("contain"); setContainSize(100); setZoom(0); setImagePosition({ x: 0, y: 0 }); }}>
                  <b>Garder toute la photo</b><small>Proportions intactes · contours blancs</small>
                </button>
                <button type="button" className={cropMode === "cover" ? "active" : ""} onClick={() => { setCropMode("cover"); setZoom(0); setImagePosition({ x: 0, y: 0 }); }}>
                  <b>Rogner / remplir</b><small>Zoom et déplacement libres</small>
                </button>
              </div>
              {cropMode === "contain" && <label className="zoom-control">
                <span><b>Taille de la photo</b><small>{containSize}%</small></span>
                <input type="range" min="1" max="100" value={containSize} onChange={event => setContainSize(Number(event.target.value))} />
              </label>}
              {cropMode === "cover" && <label className="zoom-control">
                <span>
                  <b>Zoom / dézoom</b>
                  <small>{zoom < 0 ? `Dézoom ${Math.abs(zoom)}%` : zoom > 0 ? `Zoom ${zoom}%` : "Cadre rempli"}</small>
                </span>
                <input type="range" min="-100" max="100" value={zoom} onChange={event => setZoom(Number(event.target.value))} />
              </label>}
            </div>}
            <label>Sujet du post<input value={subject} onChange={e => setSubject(e.target.value)} placeholder="Ex. Les coulisses de mon atelier" /></label>
            <button type="button" className="magic" onClick={generate} disabled={busy}>✦ Générer une description</button>
            {generatingCaption && <GenerationLoader title="Création de ta description" />}
            <label>Description<textarea value={caption} onChange={e => setCaption(e.target.value)} maxLength={2200} rows={6} placeholder="Écris ou génère ta légende…" /><small>{caption.length} / 2200</small></label>
            <label>Date et heure
              <div className="french-date-picker">
                <select value={scheduledParts.day} onChange={event => updateScheduledDate("day", event.target.value)} aria-label="Jour">
                  {Array.from({ length: scheduledMonthDays }, (_, index) => index + 1).map(day => <option key={day}>{day}</option>)}
                </select>
                <select value={scheduledParts.month} onChange={event => updateScheduledDate("month", event.target.value)} aria-label="Mois">
                  {frenchMonths.map((month, index) => <option value={index} key={month}>{month}</option>)}
                </select>
                <select value={scheduledParts.year} onChange={event => updateScheduledDate("year", event.target.value)} aria-label="Année">
                  {Array.from({ length: 5 }, (_, index) => new Date().getFullYear() + index).map(year => <option key={year}>{year}</option>)}
                </select>
                <div className="time-24h">
                  <select value={scheduledParts.time.slice(0, 2)} onChange={event => updateScheduledDate("hour", event.target.value)} aria-label="Heure">
                    {Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0")).map(hour => <option key={hour}>{hour}</option>)}
                  </select>
                  <span>:</span>
                  <select value={scheduledParts.time.slice(3, 5)} onChange={event => updateScheduledDate("minute", event.target.value)} aria-label="Minutes">
                    {Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, "0")).map(minute => <option key={minute}>{minute}</option>)}
                  </select>
                </div>
              </div>
              {scheduledAtFrench && <span className="french-date">Prévue le {scheduledAtFrench}</span>}
              <small className="schedule-hint">Créneau automatique : prochain jour libre à 21 h</small>
            </label>
            <button className="primary" disabled={busy}>{busy ? "Traitement…" : editingPostId ? "Enregistrer les modifications" : scheduledAt ? "Planifier la publication" : "Enregistrer le brouillon"}</button>
            {notice && <p className="notice">{notice}</p>}
          </form>
          <section className="feed">
            <div className="section-title"><div><p className="eyebrow">FILE D’ATTENTE</p><h2>Publications récentes</h2></div><button onClick={loadPosts}>↻</button></div>
            {!posts.some(post => post.status !== "archived") && <div className="empty"><b>Ta galerie est vide</b><span>Crée ton premier post pour le voir apparaître ici.</span></div>}
            {posts.filter(post => post.status !== "archived").map(post => <article className="post" key={post.id}>
              <img src={post.image_url} />
              <div><div className="post-top"><span className={`badge ${post.status}`}>{labels[post.status] || post.status}</span><time>{post.scheduled_at ? new Date(post.scheduled_at).toLocaleString("fr-FR") : "Non planifié"}</time></div>
              <p>{post.caption || "Sans description"}</p>
              {post.error_message && <em>{post.error_message}</em>}
              {post.status !== "published" && <div className="post-actions">
                <button type="button" onClick={() => startEditingPost(post)} disabled={busy}>Modifier</button>
                <button type="button" onClick={() => publish(post.id)} disabled={busy}>Publier maintenant</button>
                <button type="button" className="delete-post" onClick={() => deletePost(post)} disabled={busy}>Supprimer</button>
              </div>}
              {post.status === "published" && <div className="post-actions">
                <button type="button" className="archive-post" onClick={() => setPostToArchive(post)} disabled={busy}>Archiver</button>
              </div>}</div>
            </article>)}
          </section>
        </div>
        </div>
      </main>
      {postToDelete && <div className="confirm-backdrop" role="presentation" onMouseDown={event => {
        if (event.target === event.currentTarget && !busy) setPostToDelete(null);
      }}>
        <section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="delete-title">
          <div className="confirm-icon">!</div>
          <p className="eyebrow">SUPPRESSION DÉFINITIVE</p>
          <h2 id="delete-title">{postToDelete.status === "scheduled" ? "Supprimer cette publication programmée ?" : "Supprimer ce brouillon ?"}</h2>
          <p>L’image et toutes les informations associées seront supprimées du disque. Cette action est irréversible.</p>
          <div className="confirm-preview">
            <img src={postToDelete.image_url} />
            <span>{postToDelete.caption || "Sans description"}</span>
          </div>
          <div className="confirm-actions">
            <button type="button" onClick={() => setPostToDelete(null)} disabled={busy}>Annuler</button>
            <button type="button" className="danger" onClick={confirmPostDeletion} disabled={busy}>{busy ? "Suppression…" : "Supprimer définitivement"}</button>
          </div>
        </section>
      </div>}
      {postToArchive && <div className="confirm-backdrop" role="presentation" onMouseDown={event => {
        if (event.target === event.currentTarget && !busy) setPostToArchive(null);
      }}>
        <section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="archive-title">
          <div className="confirm-icon archive">✓</div>
          <p className="eyebrow">ARCHIVAGE</p>
          <h2 id="archive-title">Archiver cette publication ?</h2>
          <p>Elle disparaîtra des publications récentes, mais son image et ses informations resteront conservées sur le disque.</p>
          <div className="confirm-preview">
            <img src={postToArchive.image_url} />
            <span>{postToArchive.caption || "Sans description"}</span>
          </div>
          <div className="confirm-actions">
            <button type="button" onClick={() => setPostToArchive(null)} disabled={busy}>Annuler</button>
            <button type="button" className="archive-action" onClick={confirmPostArchiving} disabled={busy}>{busy ? "Archivage…" : "Archiver la publication"}</button>
          </div>
        </section>
      </div>}
    </div>
  );
}
