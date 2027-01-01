"use client";

// News shown to everyone on the website: posts on one line of time, newest
// first. Writing, changing and deleting one all happen in the same popup.

import Image from "next/image";
import Link from "next/link";
import { ChevronLeft, ChevronRight, ImagePlus, Images, Loader2, Newspaper, PenLine, Play, Plus, Search, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import Popup from "@/components/ui/Popup";
import { ListState, Said } from "../../disbursements/_components/DeskBits";
import desk from "../../disbursements/_components/desk.module.css";
import css from "./updates.module.css";

const api = axios.create({ baseURL: "" });

interface Update {
  id: string;
  title: string;
  content: string;
  images?: string[];
  videos?: string[];
  createdAt: string;
  updatedAt: string;
}

const PAGE_SIZE = 8;
const MAX_IMAGES = 10;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

type UploadedImage = { publicId: string; version: number; signature: string };
type ImageSignature = {
  cloudName: string;
  apiKey: string;
  params: { timestamp: number; folder: string; public_id: string; overwrite: string; allowed_formats: string };
  signature: string;
};

async function uploadUpdateImage(file: File): Promise<UploadedImage> {
  const { data: signed } = await api.get<ImageSignature>("/api/admin/updates/image-signature", { withCredentials: true });
  const body = new FormData();
  body.append("file", file);
  body.append("api_key", signed.apiKey);
  for (const [key, value] of Object.entries(signed.params)) body.append(key, String(value));
  body.append("signature", signed.signature);
  const { data } = await axios.post(`https://api.cloudinary.com/v1_1/${signed.cloudName}/image/upload`, body);
  if (typeof data?.public_id !== "string" || !Number.isSafeInteger(data?.version) || typeof data?.signature !== "string") {
    throw new Error("The photo upload returned an invalid response.");
  }
  return { publicId: data.public_id, version: data.version, signature: data.signature };
}

const passthroughLoader = ({ src }: { src: string }) => src;

function extractYouTubeId(url: string): string | null {
  const match = url.match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/);
  return match && match[2].length === 11 ? match[2] : null;
}

function youTubeThumb(url: string): string | null {
  const id = extractYouTubeId(url);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });
const year = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { year: "numeric", timeZone: "Africa/Dar_es_Salaam" });
function ago(iso: string) {
  const days = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
  if (days < 31) return days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  const months = Math.floor(days / 30.4);
  return months < 12 ? `${months} ${months === 1 ? "month" : "months"} ago` : `${Math.floor(days / 365) || 1} ${days < 730 ? "year" : "years"} ago`;
}

/** First image, or failing that the first video's thumbnail. */
function coverOf(update: Update): string | null {
  if (update.images?.length) return update.images[0];
  const firstVideo = update.videos?.[0];
  return firstVideo ? youTubeThumb(firstVideo) : null;
}

export default function UpdatesPage() {
  const [updates, setUpdates] = useState<Update[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [shown, setShown] = useState(0), [linking, setLinking] = useState(false), [over, setOver] = useState(false);
  const [formData, setFormData] = useState({
    title: "",
    content: "",
    images: [] as File[],
    videoUrls: [] as string[],
    existingImages: [] as { src: string; index: number }[],
    existingVideos: [] as string[],
  });
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [newVideoUrl, setNewVideoUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [cause, setCause] = useState<unknown>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const draftIdRef = useRef<string>("");
  const uploadedImagesRef = useRef<Map<File, UploadedImage>>(new Map());
  const previewUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => () => {
    previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    previewUrlsRef.current.clear();
  }, []);

  useEffect(() => {
    void loadUpdates();
  }, []);

  const loadUpdates = async () => {
    try {
      setLoading(true);
      const res = await api.get("/api/admin/updates", { withCredentials: true });
      setUpdates(res.data?.items || []);
      setCause(null);
    } catch (err: any) {
      setCause(err);
    } finally {
      setLoading(false);
    }
  };

  const addPhotos = (files: FileList | null) => {
    const imageFiles = Array.from(files || []);
    if (!imageFiles.length || uploading) return;
    if (imageFiles.some((file) => !IMAGE_TYPES.has(file.type))) {
      setFormError("Choose JPG, PNG, WebP or GIF photos.");
      return;
    }
    if (imageFiles.some((file) => file.size > MAX_IMAGE_BYTES)) {
      setFormError("Each photo must be 5 MB or smaller.");
      return;
    }
    if (formData.existingImages.length + formData.images.length + imageFiles.length > MAX_IMAGES) {
      setFormError("You can add up to 10 photos.");
      return;
    }
    setFormError(null);
    setShown(formData.existingImages.length + formData.images.length);
    setFormData((prev) => ({ ...prev, images: [...prev.images, ...imageFiles] }));
    const previews = imageFiles.map((file) => URL.createObjectURL(file));
    previews.forEach((url) => previewUrlsRef.current.add(url));
    setImagePreviews((prev) => [...prev, ...previews]);
  };

  // Every picture and video of the post in one row, in the order people see them.
  const pieces: Array<{ key: string; src: string | null; video?: string; remove: () => void }> = [
    ...formData.existingImages.map((img) => ({ key: `old-${img.index}`, src: img.src, remove: () => removeExistingImage(img.index) })),
    ...imagePreviews.map((src, n) => ({ key: src, src, remove: () => removeImage(n) })),
    ...formData.existingVideos.map((video) => ({ key: `old-${video}`, src: youTubeThumb(video), video, remove: () => removeExistingVideo(video) })),
    ...formData.videoUrls.map((video, n) => ({ key: `new-${video}-${n}`, src: youTubeThumb(video), video, remove: () => removeVideoUrl(n) })),
  ];
  const on = Math.min(shown, pieces.length - 1), piece = pieces[on];

  const addVideoUrl = () => {
    if (!newVideoUrl.trim()) return;
    const videoId = extractYouTubeId(newVideoUrl.trim());
    if (!videoId) {
      setFormError("That does not look like a YouTube link. Paste the full video URL.");
      return;
    }
    const embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}`;
    setFormData((prev) => ({ ...prev, videoUrls: [...prev.videoUrls, embedUrl] }));
    setShown(pieces.length);
    setNewVideoUrl("");
    setLinking(false);
    setFormError(null);
  };

  const removeImage = (index: number) => {
    const file = formData.images[index];
    if (file) uploadedImagesRef.current.delete(file);
    const url = imagePreviews[index];
    if (url) {
      URL.revokeObjectURL(url);
      previewUrlsRef.current.delete(url);
    }
    setFormData((prev) => ({ ...prev, images: prev.images.filter((_, i) => i !== index) }));
    setImagePreviews((prev) => prev.filter((_, i) => i !== index));
  };
  const removeExistingImage = (index: number) => setFormData((prev) => ({ ...prev, existingImages: prev.existingImages.filter((img) => img.index !== index) }));
  const removeVideoUrl = (index: number) => setFormData((prev) => ({ ...prev, videoUrls: prev.videoUrls.filter((_, i) => i !== index) }));
  const removeExistingVideo = (url: string) => setFormData((prev) => ({ ...prev, existingVideos: prev.existingVideos.filter((vid) => vid !== url) }));

  // Closing keeps the message above the list: it is set after this reset.
  const closeForm = () => {
    previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    previewUrlsRef.current.clear();
    uploadedImagesRef.current.clear();
    setFormData({ title: "", content: "", images: [], videoUrls: [], existingImages: [], existingVideos: [] });
    setImagePreviews([]);
    setNewVideoUrl("");
    setEditingId(null);
    setShowForm(false);
    setDeleting(false);
    setShown(0);
    setLinking(false);
    setOver(false);
    setFormError(null);
  };

  const openNew = () => {
    closeForm();
    draftIdRef.current = crypto.randomUUID();
    setSuccess(null);
    setShowForm(true);
  };

  const handleEdit = (update: Update) => {
    uploadedImagesRef.current.clear();
    setFormData({
      title: update.title,
      content: update.content,
      images: [],
      videoUrls: [],
      existingImages: (update.images || []).map((src, index) => ({ src, index })),
      existingVideos: update.videos || [],
    });
    setImagePreviews([]);
    setNewVideoUrl("");
    setEditingId(update.id);
    setFormError(null);
    setSuccess(null);
    setShowForm(true);
  };

  const save = async () => {
    setUploading(true);
    setFormError(null);
    setSuccess(null);

    try {
      const images: UploadedImage[] = [];
      for (const file of formData.images) {
        let uploaded = uploadedImagesRef.current.get(file);
        if (!uploaded) {
          uploaded = await uploadUpdateImage(file);
          uploadedImagesRef.current.set(file, uploaded);
        }
        images.push(uploaded);
      }
      const payload = {
        clientId: draftIdRef.current,
        title: formData.title,
        content: formData.content,
        images,
        retainedImageIndexes: formData.existingImages.map((image) => image.index),
        videos: [...formData.videoUrls, ...formData.existingVideos],
      };

      const wasEditing = Boolean(editingId);
      if (editingId) {
        await api.put(`/api/admin/updates/${editingId}`, payload, { withCredentials: true });
      } else {
        await api.post("/api/admin/updates", payload, { withCredentials: true });
      }
      closeForm();
      setSuccess(wasEditing ? "Saved. People see the change now." : "Published. It is on the website now.");
      void loadUpdates();
    } catch (err: any) {
      setFormError(err?.response?.data?.message || err?.response?.data?.error?.message || err?.message || "Failed to save update");
    } finally {
      setUploading(false);
    }
  };

  const remove = async () => {
    if (!editingId) return;
    setUploading(true);
    setFormError(null);
    try {
      await api.delete(`/api/admin/updates/${editingId}`, { withCredentials: true });
      closeForm();
      setSuccess("Deleted. It is no longer on the website.");
      void loadUpdates();
    } catch (err: any) {
      setFormError(err?.response?.data?.message || "The update could not be deleted.");
    } finally {
      setUploading(false);
    }
  };

  const sorted = useMemo(() => [...updates].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)), [updates]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? sorted.filter((u) => `${u.title} ${u.content}`.toLowerCase().includes(q)) : sorted;
  }, [sorted, query]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)), at = Math.min(page, pages);
  const pageItems = filtered.slice((at - 1) * PAGE_SIZE, at * PAGE_SIZE);
  const photos = formData.existingImages.length + formData.images.length;
  const ready = Boolean(formData.title.trim() && formData.content.trim());

  return (
    <div className={css.page}>
      {success ? <Said onClose={() => setSuccess(null)}>{success}</Said> : null}
      <section className={css.card} aria-busy={loading}>
        <header className={css.head}>
          <div><h1>Updates</h1><p>{sorted[0] ? `${updates.length} on the website, last one ${ago(sorted[0].createdAt)}` : "News for everyone on the website"}</p></div>
          {updates.length > 5 ? <label className={css.search}><Search aria-hidden /><input type="search" value={query} placeholder="Search updates" aria-label="Search updates" onChange={(e) => { setQuery(e.target.value); setPage(1); }} /></label> : null}
          <Link href="/updates" target="_blank">See the page</Link>
          <button type="button" className={css.main} onClick={openNew}><Plus aria-hidden />New update</button>
        </header>

        {!filtered.length ? <ListState what="updates" cause={cause} loading={loading} empty={query ? "No update matches that search." : "Nothing published yet."} onRetry={loadUpdates} /> : (
          <ol className={css.posts}>
            {pageItems.map((update) => {
              const cover = coverOf(update), pictures = update.images?.length ?? 0, clip = update.videos?.[0];
              return (
                <li key={update.id} className={css.post}>
                  <div className={css.when}><b>{day(update.createdAt)}</b><small>{year(update.createdAt)}</small></div>
                  <button type="button" className={css.cover} aria-label={!pictures && clip ? `Play the video of ${update.title}` : `Open ${update.title}`} onClick={() => (!pictures && clip ? setActiveVideoUrl(clip) : handleEdit(update))}>
                    {cover ? <Image loader={passthroughLoader} unoptimized src={cover} alt="" width={380} height={238} /> : <Newspaper aria-hidden />}
                    {!pictures && clip ? <i className={css.play}><Play aria-hidden /></i> : pictures + (update.videos?.length ?? 0) > 1 ? <span><Images aria-hidden />{pictures + (update.videos?.length ?? 0)}</span> : null}
                  </button>
                  <div className={css.text}><h2>{update.title}</h2><p>{update.content}</p>{new Date(update.updatedAt).getTime() - new Date(update.createdAt).getTime() > 60_000 ? <small>Changed {ago(update.updatedAt)}</small> : null}</div>
                  <button type="button" className={css.quiet} aria-label={`Edit ${update.title}`} onClick={() => handleEdit(update)}><PenLine aria-hidden />Edit</button>
                </li>
              );
            })}
          </ol>
        )}
        {pages > 1 ? <div className={desk.pager}><span>{filtered.length} updates</span><button type="button" aria-label="Newer updates" disabled={at <= 1} onClick={() => setPage(at - 1)}><ChevronLeft aria-hidden /></button><b>{at} of {pages}</b><button type="button" aria-label="Older updates" disabled={at >= pages} onClick={() => setPage(at + 1)}><ChevronRight aria-hidden /></button></div> : null}
      </section>

      <Popup open={showForm} busy={uploading} onClose={closeForm} title={editingId ? "Edit update" : "New update"}
        aside={<div className={css.side} data-over={over || undefined} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); addPhotos(e.dataTransfer.files); }}>
          <input ref={imageInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
          {piece ? (
            <div className={css.stage}>
              {piece.src ? <Image loader={passthroughLoader} unoptimized src={piece.src} alt={piece.video ? "Video" : `Photo ${on + 1}`} width={640} height={640} /> : null}
              {piece.video ? <button type="button" className={css.play} aria-label="Play the video" onClick={() => setActiveVideoUrl(piece.video!)}><Play aria-hidden /></button> : on === 0 ? <span>People see this one first</span> : null}
              <button type="button" className={css.off} aria-label={piece.video ? "Remove this video" : "Remove this photo"} disabled={uploading} onClick={piece.remove}><Trash2 aria-hidden /></button>
            </div>
          ) : <button type="button" className={css.empty} disabled={uploading} onClick={() => imageInputRef.current?.click()}><i><ImagePlus aria-hidden /></i><b>Add photos</b><small>Choose them, or drop them here</small></button>}
          {pieces.length > 1 ? <div className={css.strip}>{pieces.map((one, n) => <button key={one.key} type="button" aria-label={`Show ${one.video ? "video" : "photo"} ${n + 1}`} aria-pressed={n === on} onClick={() => setShown(n)}>{one.src ? <Image loader={passthroughLoader} unoptimized src={one.src} alt="" width={96} height={96} /> : null}{one.video ? <Play aria-hidden /> : null}</button>)}</div> : null}
          {linking ? <div className={css.link}><input type="url" value={newVideoUrl} autoFocus disabled={uploading} placeholder="Paste a YouTube link" aria-label="YouTube link" onChange={(e) => { setNewVideoUrl(e.target.value); setFormError(null); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addVideoUrl(); } }} /><button type="button" disabled={!newVideoUrl.trim() || uploading} onClick={addVideoUrl}>Add</button></div> : null}
          <div className={css.tools}>
            {piece ? <button type="button" disabled={uploading || photos >= MAX_IMAGES} onClick={() => imageInputRef.current?.click()}><ImagePlus aria-hidden />{photos >= MAX_IMAGES ? "10 photos, full" : "Photos"}</button> : null}
            <button type="button" aria-expanded={linking} disabled={uploading || formData.existingVideos.length + formData.videoUrls.length >= 10} onClick={() => setLinking(!linking)}><Play aria-hidden />YouTube video</button>
          </div>
        </div>}
        foot={<div className={css.foot}>
          {formError ? <p role="alert">{formError}</p> : null}
          {deleting ? <>
            <p>Delete it from the website? This cannot be undone.</p>
            <button type="button" className={css.quiet} disabled={uploading} onClick={() => setDeleting(false)}>Keep it</button>
            <button type="button" className={css.main} data-stop disabled={uploading} onClick={() => void remove()}>{uploading ? <Loader2 className={css.turn} aria-hidden /> : null}Yes, delete</button>
          </> : <>
            {editingId ? <button type="button" className={css.quiet} data-stop disabled={uploading} onClick={() => setDeleting(true)}><Trash2 aria-hidden />Delete</button> : <p>On the website at once</p>}
            <button type="button" className={css.main} disabled={uploading || !ready} onClick={() => void save()}>{uploading ? <Loader2 className={css.turn} aria-hidden /> : null}{uploading ? "Saving" : editingId ? "Save changes" : "Publish"}</button>
          </>}
        </div>}>
        <div className={css.form}>
          <input type="text" aria-label="Title" value={formData.title} maxLength={120} disabled={uploading} placeholder="Title" onChange={(e) => setFormData((prev) => ({ ...prev, title: e.target.value }))} />
          <textarea aria-label="Message" rows={11} value={formData.content} maxLength={20_000} disabled={uploading} placeholder="What do you want people to know?" onChange={(e) => setFormData((prev) => ({ ...prev, content: e.target.value }))} />
          {formData.title.length > 95 ? <small>{120 - formData.title.length} letters left for the title</small> : null}
        </div>
      </Popup>

      <Popup open={Boolean(activeVideoUrl)} wide onClose={() => setActiveVideoUrl(null)} title="Video">
        {activeVideoUrl ? <iframe className={css.video} src={activeVideoUrl} title="Video" referrerPolicy="no-referrer" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen /> : null}
      </Popup>
    </div>
  );
}
