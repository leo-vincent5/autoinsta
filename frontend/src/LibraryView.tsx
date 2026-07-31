import { ChangeEvent, useEffect, useMemo, useState } from "react";
import type { Post } from "./App";
import TriptychCropEditor, { CropTransform } from "./TriptychCropEditor";
import GenerationLoader from "./GenerationLoader";
import "./library.css";
import "./triptych-crop.css";

const API = import.meta.env.VITE_API_URL || "http://localhost:8000";

type Asset = {
  id: number;
  image_url: string;
  filename: string;
  width: number;
  height: number;
  created_at: string;
};

type Props = {
  posts: Post[];
  onScheduled: () => Promise<void>;
};

function nextThreeSlots(posts: Post[]) {
  const occupied = new Set(posts.filter(post => post.status === "scheduled" && post.scheduled_at).map(post => {
    const date = new Date(post.scheduled_at!);
    return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  }));
  const now = new Date();
  const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 21);
  if (candidate <= now) candidate.setDate(candidate.getDate() + 1);
  const slots: Date[] = [];
  while (slots.length < 3) {
    const key = `${candidate.getFullYear()}-${candidate.getMonth()}-${candidate.getDate()}`;
    if (!occupied.has(key)) {
      slots.push(new Date(candidate));
      occupied.add(key);
    }
    candidate.setDate(candidate.getDate() + 1);
  }
  return slots;
}

export default function LibraryView({ posts, onScheduled }: Props) {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [theme, setTheme] = useState("");
  const [subjects, setSubjects] = useState<Record<number, string>>({});
  const [captions, setCaptions] = useState<Record<number, string>>({});
  const [transforms, setTransforms] = useState<Record<number, CropTransform>>({});
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);

  const selectedAssets = useMemo(
    () => selected.map(id => assets.find(asset => asset.id === id)).filter(Boolean) as Asset[],
    [assets, selected]
  );

  async function loadAssets() {
    const response = await fetch(`${API}/api/library`);
    if (response.ok) setAssets(await response.json());
  }

  useEffect(() => { loadAssets(); }, []);

  async function uploadImages(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    setBusy(true);
    setNotice("");
    try {
      for (const file of files) {
        const form = new FormData();
        form.append("image", file);
        const response = await fetch(`${API}/api/library`, { method: "POST", body: form });
        if (!response.ok) throw new Error((await response.json()).detail);
      }
      await loadAssets();
      setNotice(`${files.length} photo${files.length > 1 ? "s" : ""} ajoutée${files.length > 1 ? "s" : ""} à la bibliothèque.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "L’import a échoué.");
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  }

  function toggleAsset(id: number) {
    setSelected(current => current.includes(id)
      ? current.filter(value => value !== id)
      : current.length < 3 ? [...current, id] : current);
    setCaptions({});
    setTransforms(current => current[id] ? current : ({ ...current, [id]: { scale: 1, offset_x: 0, offset_y: 0 } }));
  }

  async function generateTriptych() {
    if (selected.length !== 3) return setNotice("Sélectionne exactement trois photos.");
    if (theme.trim().length < 2) return setNotice("Ajoute un thème commun au triptyque.");
    setBusy(true);
    setGenerating(true);
    setNotice("Génération des trois descriptions en cours… avec la clé gratuite, cela peut prendre environ une minute.");
    try {
      const response = await fetch(`${API}/api/triptychs/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          theme,
          items: selected.map(asset_id => ({
            asset_id,
            subject: subjects[asset_id] || "",
            ...(transforms[asset_id] || { scale: 1, offset_x: 0, offset_y: 0 })
          }))
        })
      });
      const data = await response.json();
      if (!response.ok) return setNotice(data.detail || "La génération a échoué.");
      setCaptions(Object.fromEntries(data.items.map((item: { asset_id: number; caption: string }) => [item.asset_id, item.caption])));
      const cached = data.items.filter((item: { cached: boolean }) => item.cached).length;
      setNotice(`Trois descriptions prêtes${cached ? ` · ${cached} récupérée${cached > 1 ? "s" : ""} sans tokens` : ""}.`);
    } catch {
      setNotice("Impossible de joindre l’API FastAPI.");
    } finally {
      setBusy(false);
      setGenerating(false);
    }
  }

  async function scheduleTriptych() {
    if (selected.some(id => !captions[id])) return setNotice("Génère ou complète les trois descriptions.");
    const slots = nextThreeSlots(posts);
    setBusy(true);
    try {
      const response = await fetch(`${API}/api/triptychs/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: selected.map((asset_id, index) => ({
            asset_id,
            caption: captions[asset_id],
            scheduled_at: slots[index].toISOString(),
            ...(transforms[asset_id] || { scale: 1, offset_x: 0, offset_y: 0 })
          }))
        })
      });
      const data = await response.json();
      if (!response.ok) return setNotice(data.detail || "La programmation a échoué.");
      setSelected([]);
      setCaptions({});
      setSubjects({});
      setTheme("");
      setNotice("Triptyque programmé sur les trois prochains jours libres à 21 h.");
      await onScheduled();
    } catch {
      setNotice("Impossible de joindre l’API FastAPI.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="library-view">
      <div className="library-header">
        <div><p className="eyebrow">MÉDIATHÈQUE LOCALE</p><h2>Bibliothèque & triptyque</h2><span>Importe tes photos, puis sélectionne-en trois dans l’ordre de publication.</span></div>
        <label className="library-upload">+ Ajouter des photos<input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={uploadImages} disabled={busy} /></label>
      </div>

      <div className="triptych-strip">
        {[0, 1, 2].map(index => {
          const asset = selectedAssets[index];
          return <div className="triptych-slot" key={index}>
            {asset ? <><img src={asset.image_url} /><b>Jour {index + 1}</b></> : <span>{index + 1}</span>}
          </div>;
        })}
      </div>

      <div className="library-grid">
        {assets.map(asset => {
          const index = selected.indexOf(asset.id);
          return <button className={index >= 0 ? "selected" : ""} onClick={() => toggleAsset(asset.id)} key={asset.id}>
            <img src={asset.image_url} />
            {index >= 0 && <i>{index + 1}</i>}
            <small>{asset.width} × {asset.height}</small>
          </button>;
        })}
        {!assets.length && <div className="library-empty">Ajoute tes premières photos pour préparer un triptyque.</div>}
      </div>

      {selected.length === 3 && <div className="triptych-editor">
        <label>Thème commun<input value={theme} onChange={event => setTheme(event.target.value)} placeholder="Ex. Trois soirs dans les coulisses du spectacle" /></label>
        <div className="triptych-columns">
          {selectedAssets.map((asset, index) => <article key={asset.id}>
            <h3>Jour {index + 1}</h3>
            <TriptychCropEditor
              imageUrl={asset.image_url}
              width={asset.width}
              height={asset.height}
              value={transforms[asset.id] || { scale: 1, offset_x: 0, offset_y: 0 }}
              onChange={value => {
                setTransforms(current => ({ ...current, [asset.id]: value }));
                setCaptions({});
              }}
            />
            <label>Sujet personnalisé <input value={subjects[asset.id] || ""} onChange={event => setSubjects(current => ({ ...current, [asset.id]: event.target.value }))} placeholder="Facultatif" /></label>
            {captions[asset.id] !== undefined && <label>Description<textarea rows={7} value={captions[asset.id]} onChange={event => setCaptions(current => ({ ...current, [asset.id]: event.target.value }))} /></label>}
          </article>)}
        </div>
        <button className="triptych-generate" onClick={generateTriptych} disabled={busy}>{busy ? "Traitement en cours…" : "✦ Générer les 3 descriptions"}</button>
        {generating && <GenerationLoader count={3} title="Création du triptyque" />}
        {Object.keys(captions).length === 3 && <button className="triptych-schedule" onClick={scheduleTriptych} disabled={busy}>Programmer les 3 prochains jours à 21 h</button>}
      </div>}
      {notice && <p className="library-notice">{notice}</p>}
    </section>
  );
}
