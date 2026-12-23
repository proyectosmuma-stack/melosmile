"use client";

import Link from "next/link";

import * as React from "react";
import { Camera, ImageOff, ChevronDown, Loader2, AlertCircle, RefreshCw, Upload, X, LayoutTemplate, ExternalLink } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { PhotoLightbox } from "./photo-lightbox";
import { PhotoCollageEditor } from "./photo-collage-editor";
import { CheckSquare, Square, CheckCircle2 } from "lucide-react";
import { isImageDocument } from "@/lib/utils/document-utils";

type ApiDocument = {
  id: string;
  appointment_id: string | null;
  appointment_date: string | null;
  reason_cita: string | null;
  document_type: string | null;
  file_name: string;
  file_size_bytes: number | null;
  mime_type: string | null;
  description: string | null;
  created_at: string | null;
  resolved_url: string | null;
};

type LightboxPhoto = {
  id: string;
  url: string | null;
  file_name: string;
  document_type: string | null;
  file_size_bytes: number | null;
  mime_type: string | null;
  description: string | null;
  created_at: string | null;
};

type Group = {
  key: string;
  appointment_id: string | null;
  appointment_date: string | null;
  reason_cita: string | null;
  created_at_ref: string | null;
  photos: LightboxPhoto[];
};

type Props = {
  patientId: string;
  appointments?: any[];
};

function formatLongDateEs(dateStr: string | null): string {
  if (!dateStr) return "Sin fecha";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return "Sin fecha";
  const s = d.toLocaleDateString("es-ES", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function toLightboxPhoto(doc: ApiDocument): LightboxPhoto {
  return {
    id: doc.id,
    url: doc.resolved_url,
    file_name: doc.file_name,
    document_type: doc.document_type,
    file_size_bytes: doc.file_size_bytes,
    mime_type: doc.mime_type,
    description: doc.description,
    created_at: doc.created_at,
  };
}


function Thumbnail({
  photo,
  onClick,
  selectionMode,
  isSelected,
  onToggleSelect,
}: {
  photo: LightboxPhoto;
  onClick: () => void;
  selectionMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: () => void;
}) {
  const [error, setError] = React.useState(false);

  if (error || !photo.url) {
    return (
      <button type="button" onClick={onClick} className="group relative aspect-square w-full bg-muted flex items-center justify-center">
        <ImageOff className="h-6 w-6 text-muted-foreground" />
      </button>
    );
  }

  return (
    <div className="relative aspect-square w-full rounded-md border border-border group overflow-hidden bg-muted">
      <button
        type="button"
        onClick={selectionMode ? onToggleSelect : onClick}
        className="absolute inset-0 w-full h-full cursor-pointer focus:outline-none"
      >
        <img
          src={photo.url}
          alt={photo.file_name}
          loading="lazy"
          className={`w-full h-full object-cover transition-opacity ${selectionMode && !isSelected ? 'opacity-50' : 'group-hover:opacity-90'}`}
        />
        <div className={`pointer-events-none absolute inset-0 ${isSelected ? 'ring-2 ring-primary ring-inset bg-primary/20' : 'group-hover:bg-black/10'}`} />
      </button>
      
      {selectionMode && (
        <button 
          onClick={(e) => { e.stopPropagation(); if (onToggleSelect) onToggleSelect(); }}
          className="absolute top-2 left-2 z-10 text-white drop-shadow-md"
        >
          {isSelected ? <CheckSquare className="h-5 w-5 text-primary bg-white rounded-sm" /> : <Square className="h-5 w-5 opacity-70 hover:opacity-100" />}
        </button>
      )}
    </div>
  );
}

export function PhotoGallery({ patientId, appointments = [] }: Props) {
  const [docs, setDocs] = React.useState<ApiDocument[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [hasMore, setHasMore] = React.useState(false);
  const [offset, setOffset] = React.useState(0);
  const limit = 200;


  const [collapsedKeys, setCollapsedKeys] = React.useState<Set<string>>(new Set());
  const [lightbox, setLightbox] = React.useState<{ groupKey: string; index: number } | null>(null);

  // Seleccion
  const [selectionMode, setSelectionMode] = React.useState(false);
  const [selectedPhotoIds, setSelectedPhotoIds] = React.useState<Set<string>>(new Set());
  const [showCollageEditor, setShowCollageEditor] = React.useState(false);


  const [uploadFiles, setUploadFiles] = React.useState<File[]>([]);
  const [selectedApt, setSelectedApt] = React.useState<string>("");
  const [isUploading, setIsUploading] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setUploadFiles(Array.from(e.target.files));
      if (appointments.length > 0) {
        setSelectedApt(appointments[0].id);
      }
    }
  };

  const handleConfirmUpload = async () => {
    if (uploadFiles.length === 0 || !selectedApt) return;
    setIsUploading(true);
    let imageCompression: any = null;
    try {
      const mod = await import('browser-image-compression');
      imageCompression = mod.default || mod;
    } catch (e) {}

    const aptObj = appointments.find(a => a.id === selectedApt);
    const aptDate = aptObj?.appointment_date || new Date().toISOString().split('T')[0];

    try {
      for (let file of uploadFiles) {
        if (imageCompression && file.type.startsWith('image/')) {
          try {
            const options = { maxSizeMB: 1.5, maxWidthOrHeight: 2048, useWebWorker: true };
            const compressedBlob = await imageCompression(file, options);
            file = new File([compressedBlob], file.name, { type: file.type });
          } catch (e) {}
        }
        const formData = new FormData();
        formData.append("file", file);
        formData.append("patientId", patientId);
        formData.append("appointmentId", selectedApt);
        formData.append("appointmentDate", aptDate);
        formData.append("documentType", "foto_clinica");

        const res = await fetch("/api/documents/upload", {
          method: "POST",
          body: formData,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data?.success === false) {
          throw new Error(data?.error || `Error HTTP ${res.status} al subir ${file.name}`);
        }
      }
      setUploadFiles([]);
      setSelectedApt("");
      fetchPage(0, false);
    } catch (e: any) {
      console.error(e);
      alert(`Error subiendo imágenes: ${e?.message || "Error desconocido"}`);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };



  const fetchPage = React.useCallback(
    async (nextOffset: number, append: boolean) => {
      try {
        if (!append) setLoading(true);
        else setLoadingMore(true);
        setError(null);
        const res = await fetch(
          `/api/documents?patientId=${encodeURIComponent(patientId)}&limit=${limit}&offset=${nextOffset}`
        );
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error || `Error ${res.status}`);
        }
        const json = (await res.json()) as { documents: ApiDocument[]; total: number; hasMore: boolean };
        const incoming: ApiDocument[] = Array.isArray(json.documents) ? json.documents : [];
        // filtrar imágenes y merge sin duplicar por id
        const filtered = incoming.filter((d) =>
          isImageDocument({ file_name: d.file_name, document_type: d.document_type, mime_type: d.mime_type })
        );
        setDocs((prev) => {
          if (!append) return filtered;
          const seen = new Set(prev.map((p) => p.id));
          const merged = [...prev];
          for (const doc of filtered) {
            if (!seen.has(doc.id)) {
              merged.push(doc);
              seen.add(doc.id);
            }
          }
          return merged;
        });
        setHasMore(Boolean(json.hasMore));
        setOffset(nextOffset);
      } catch (e: any) {
        setError(e.message || "No se pudieron cargar las fotografías");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [patientId]
  );

  React.useEffect(() => {
    setDocs([]);
    setOffset(0);
    setHasMore(false);
    setError(null);
    if (patientId) fetchPage(0, false);
  }, [patientId, fetchPage]);

  const groups: Group[] = React.useMemo(() => {
    const map = new Map<string, Group>();
    for (const doc of docs) {
      const hasApt = Boolean(doc.appointment_id && doc.appointment_date);
      const key = hasApt ? `apt-${doc.appointment_id}` : "sin-cita";
      let g = map.get(key);
      if (!g) {
        g = {
          key,
          appointment_id: doc.appointment_id,
          appointment_date: doc.appointment_date,
          reason_cita: doc.reason_cita,
          created_at_ref: doc.created_at,
          photos: [],
        };
        map.set(key, g);
      }
      // Mantener la fecha más reciente como referencia para sin-cita
      if (!hasApt && doc.created_at && g.created_at_ref && new Date(doc.created_at) > new Date(g.created_at_ref)) {
        g.created_at_ref = doc.created_at;
      }
      g.photos.push(toLightboxPhoto(doc));
      // Si hay motivo, conserva el primero no-nulo
      if (!g.reason_cita && doc.reason_cita) g.reason_cita = doc.reason_cita;
    }

    const arr = [...map.values()];
    arr.sort((a, b) => {
      const aDate = a.appointment_date ?? a.created_at_ref;
      const bDate = b.appointment_date ?? b.created_at_ref;
      if (!aDate && !bDate) return 0;
      if (!aDate) return 1;
      if (!bDate) return -1;
      return new Date(bDate).getTime() - new Date(aDate).getTime();
    });
    return arr;
  }, [docs]);

  const activeGroupPhotos: LightboxPhoto[] = React.useMemo(() => {
    if (!lightbox) return [];
    const g = groups.find((x) => x.key === lightbox.groupKey);
    return g ? g.photos : [];
  }, [groups, lightbox]);

  const activeIndex = lightbox ? lightbox.index : null;

  const handleThumbClick = (groupKey: string, idx: number) => {
    setLightbox({ groupKey, index: idx });
  };

  const handleLightboxChange = (i: number | null) => {
    if (i === null) setLightbox(null);
    else if (lightbox) setLightbox({ ...lightbox, index: i });
  };


  const toggleSelectPhoto = (photoId: string) => {
    setSelectedPhotoIds(prev => {
      const next = new Set(prev);
      if (next.has(photoId)) next.delete(photoId);
      else {
        if (next.size >= 4) {
          alert("Máximo 4 fotografías para comparar a la vez.");
          return prev;
        }
        next.add(photoId);
      }
      return next;
    });
  };

  const cancelSelection = () => {
    setSelectionMode(false);
    setSelectedPhotoIds(new Set());
  };

  const getSelectedPhotosObjects = () => {
    const flat = groups.flatMap(g => g.photos);
    return flat.filter(p => selectedPhotoIds.has(p.id)).map(p => ({
      id: p.id,
      url: p.url || "",
      file_name: p.file_name
    }));
  };

  const toggleCollapse = (key: string) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const uploadModal = uploadFiles.length > 0 && (
    <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
      <div className="bg-card rounded-3xl shadow-2xl border border-border w-full max-w-md overflow-hidden flex flex-col">
        <div className="px-6 py-5 bg-primary/10 text-primary flex items-center justify-between border-b border-border">
          <h2 className="text-base font-bold">Vincular {uploadFiles.length} foto(s)</h2>
          <button
            type="button"
            onClick={() => setUploadFiles([])}
            className="hover:bg-primary/20 p-1.5 rounded-xl transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-6 space-y-4">
          <p className="text-sm text-muted-foreground">Selecciona a qué cita corresponden estas imágenes clínicas:</p>
          <select
            value={selectedApt}
            onChange={(e) => setSelectedApt(e.target.value)}
            className="w-full h-10 px-3 border border-border rounded-xl text-sm font-medium bg-card"
          >
            <option value="" disabled>Selecciona una cita...</option>
            {appointments.map((a: any) => (
              <option key={a.id} value={a.id}>
                {new Date(a.appointment_date).toLocaleDateString()} - {a.reason || 'Cita'}
              </option>
            ))}
          </select>
        </div>
        <div className="px-6 py-4 bg-muted/40 border-t border-border flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" disabled={isUploading} onClick={() => setUploadFiles([])} className="rounded-xl">
            Cancelar
          </Button>
          <Button type="button" size="sm" disabled={isUploading || !selectedApt} onClick={handleConfirmUpload} className="rounded-xl font-bold">
            {isUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Upload className="h-3.5 w-3.5 mr-1.5" />}
            Subir y Vincular
          </Button>
        </div>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="p-5 space-y-6">
        {[0, 1].map((g) => (
          <div key={g} className="space-y-3">
            <div className="flex items-center gap-3">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="aspect-square w-full rounded-md" />
              ))}
            </div>
          </div>
        ))}
        {uploadModal}
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-16 px-6 text-center gap-3">
        <div className="h-12 w-12 rounded-2xl bg-destructive/10 border border-destructive/20 flex items-center justify-center">
          <AlertCircle className="h-6 w-6 text-destructive" />
        </div>
        <p className="text-sm font-bold text-foreground">No se pudieron cargar las fotografías</p>
        <p className="text-xs text-muted-foreground max-w-sm">{error}</p>
        <Button variant="outline" size="sm" onClick={() => fetchPage(0, false)} className="rounded-xl gap-1.5 mt-1">
          <RefreshCw className="h-3.5 w-3.5" /> Reintentar
        </Button>
        {uploadModal}
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 px-6 text-center gap-3">
        <div className="h-14 w-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
          <Camera className="h-7 w-7 text-primary" />
        </div>
        <p className="text-sm font-bold text-foreground">Sin fotografías clínicas aún</p>
        <p className="text-xs text-muted-foreground max-w-sm mb-4">
          Las fotografías clínicas asociadas a citas aparecerán aquí agrupadas cronológicamente.
        </p>
        <Button onClick={() => fileInputRef.current?.click()} className="rounded-xl font-bold shadow-sm">
          <Upload className="h-4 w-4 mr-2" /> Subir Fotografías
        </Button>
        <input ref={fileInputRef} type="file" multiple accept="image/*" className="hidden" onChange={handleFileSelect} />
        {uploadModal}
      </div>
    );
  }

  return (
    <div className="p-5 space-y-6">
      
      <div className="flex items-center justify-between">
        <div>
          {selectionMode && (
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-primary px-3 py-1 bg-primary/10 rounded-full border border-primary/20">
                {selectedPhotoIds.size} seleccionadas
              </span>
              {selectedPhotoIds.size > 0 && (
                <Button variant="ghost" size="sm" onClick={() => setSelectedPhotoIds(new Set())} className="h-8 rounded-xl text-xs text-red-500 hover:text-red-600 hover:bg-red-50">
                  Deseleccionar todo
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={cancelSelection} className="h-8 rounded-xl text-xs">
                Cancelar modo
              </Button>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!selectionMode ? (
            <Button onClick={() => setSelectionMode(true)} variant="outline" size="sm" className="rounded-xl shadow-sm border-zinc-200">
              <CheckSquare className="h-4 w-4 mr-2 text-zinc-500" /> Seleccionar
            </Button>
          ) : (
            <Button 
              onClick={() => setShowCollageEditor(true)} 
              size="sm" 
              className="rounded-xl font-bold shadow-sm"
              disabled={selectedPhotoIds.size < 2}
            >
              <LayoutTemplate className="h-4 w-4 mr-2" /> Comparar ({selectedPhotoIds.size}/4)
            </Button>
          )}

          <Button onClick={() => fileInputRef.current?.click()} size="sm" className="rounded-xl font-bold shadow-sm bg-primary text-primary-foreground hover:bg-primary/90">
            <Upload className="h-3.5 w-3.5 mr-2" /> Añadir Fotos
          </Button>
          <input ref={fileInputRef} type="file" multiple accept="image/*" className="hidden" onChange={handleFileSelect} />
        </div>
      </div>


      {uploadModal}

      {groups.map((group) => {
        const isSinCita = group.key === "sin-cita";
        const collapsed = collapsedKeys.has(group.key);
        const headerDate = isSinCita ? "Sin cita asociada" : formatLongDateEs(group.appointment_date);
        const sub = isSinCita
          ? group.photos.length === 1
            ? "1 fotografía sin cita vinculada"
            : `${group.photos.length} fotografías sin cita vinculada`
          : group.reason_cita || "Cita clínica";

        return (
          <div key={group.key} className="space-y-3">
            <button
              type="button"
              onClick={() => toggleCollapse(group.key)}
              className="w-full flex items-center justify-between gap-3 group text-left"
              aria-expanded={!collapsed}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-8 w-8 rounded-xl bg-primary/10 border border-primary/15 flex items-center justify-center shrink-0 group-hover:bg-primary/15 transition-colors">
                  <Camera className="h-4 w-4 text-primary" />
                </div>
                <div className="min-w-0 flex-1">
                  {!isSinCita ? (
                    <Link 
                      href={`/appointments/${group.appointment_id}`} 
                      onClick={(e) => e.stopPropagation()} 
                      className="text-sm font-bold text-primary hover:underline leading-none truncate flex items-center gap-1.5"
                    >
                      {headerDate} <ExternalLink className="h-3 w-3 opacity-70 shrink-0" />
                    </Link>
                  ) : (
                    <p className="text-sm font-bold text-foreground leading-none truncate">{headerDate}</p>
                  )}
                  <p className="text-xs font-medium text-muted-foreground truncate mt-1">{sub}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center rounded-full bg-muted border border-border px-2.5 py-1 text-xs font-bold text-muted-foreground">
                  {group.photos.length}
                </span>
                <span
                  className={`h-7 w-7 rounded-xl border border-border bg-card flex items-center justify-center transition-transform duration-200 ${collapsed ? "-rotate-90" : "rotate-0"}`}
                >
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </span>
              </div>
            </button>

            {!collapsed && (
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2 animate-in fade-in-0 duration-200">
                {group.photos.map((photo, idx) => (
                  <Thumbnail key={photo.id} photo={photo} onClick={() => handleThumbClick(group.key, idx)} selectionMode={selectionMode} isSelected={selectedPhotoIds.has(photo.id)} onToggleSelect={() => toggleSelectPhoto(photo.id)} />
                ))}
              </div>
            )}
          </div>
        );
      })}

      {hasMore && (
        <div className="flex justify-center pt-2">
          <Button
            variant="outline"
            size="sm"
            disabled={loadingMore}
            onClick={() => fetchPage(offset + limit, true)}
            className="rounded-xl gap-2 font-semibold"
          >
            {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {loadingMore ? "Cargando..." : "Cargar más"}
          </Button>
        </div>
      )}

      <PhotoLightbox photos={activeGroupPhotos} index={activeIndex} onIndexChange={handleLightboxChange} />
      {showCollageEditor && selectedPhotoIds.size >= 2 && (
        <PhotoCollageEditor 
          photos={getSelectedPhotosObjects()}
          onClose={() => setShowCollageEditor(false)}
        />
      )}
    </div>
  );
}
