import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { AlertCircle, Camera, Check, Eye, Images, Loader2, Shield, Trash2, X } from 'lucide-react';
import type { BodyType, VehiclePhoto } from '../types';
import {
  compressImageFile,
  getPhotoAnglesForBodyType,
  type PhotoAngleSlot,
} from '../data/photoAngles';
import {
  autoProtectPhotosBatch,
  autoProtectUploadedPhoto,
} from '../utils/photoPrivacy';

export interface UploadedSlotPhoto {
  /** Public photo shown on the storefront (with plates & third-party contacts hidden) */
  dataUrl: string;
  /** Original unmasked photo stored privately for the broker panel only */
  originalDataUrl?: string;
  redactedContacts?: number;
  redactedPlates?: number;
}

interface PhotoAngleUploaderProps {
  bodyType: BodyType;
  brokerWhatsapp?: string;
  photosBySlot: Record<string, UploadedSlotPhoto>;
  onChange: (next: Record<string, UploadedSlotPhoto>) => void;
}

export function PhotoAngleUploader({
  bodyType,
  brokerWhatsapp,
  photosBySlot,
  onChange,
}: PhotoAngleUploaderProps) {
  const slots = getPhotoAnglesForBodyType(bodyType);
  const [processingSlots, setProcessingSlots] = useState<
    Record<string, 'compressing' | 'protecting'>
  >({});
  const [previewExample, setPreviewExample] = useState<PhotoAngleSlot | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const latestPhotosRef = useRef(photosBySlot);
  useEffect(() => {
    latestPhotosRef.current = photosBySlot;
  }, [photosBySlot]);

  useEffect(() => {
    if (!previewExample) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewExample(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewExample]);

  const updateSlotPhoto = (slotId: string, entry: UploadedSlotPhoto) => {
    const next = { ...latestPhotosRef.current, [slotId]: entry };
    latestPhotosRef.current = next;
    onChange(next);
  };

  const setSlotStage = (slotId: string, stage: 'compressing' | 'protecting' | null) => {
    setProcessingSlots((prev) => {
      if (!stage) {
        const next = { ...prev };
        delete next[slotId];
        return next;
      }
      return { ...prev, [slotId]: stage };
    });
  };

  const uploadedCount = slots.filter((slot) => Boolean(photosBySlot[slot.id])).length;
  const remainingSlots = slots.filter((slot) => !photosBySlot[slot.id]);
  const activeProtectingCount = Object.keys(processingSlots).length;

  const processSingleSlotFile = async (slotId: string, file: File) => {
    setUploadError(null);
    setSlotStage(slotId, 'compressing');
    try {
      // 1. Compress and display preview immediately (fast!)
      const compressedDataUrl = await compressImageFile(file);
      updateSlotPhoto(slotId, { dataUrl: compressedDataUrl });

      // 2. Run fast plate & contact protection in parallel
      setSlotStage(slotId, 'protecting');
      const protectedResult = await autoProtectUploadedPhoto(
        compressedDataUrl,
        brokerWhatsapp
      );
      if (latestPhotosRef.current[slotId]) {
        updateSlotPhoto(slotId, {
          dataUrl: protectedResult.publicDataUrl,
          originalDataUrl: protectedResult.originalDataUrl,
          redactedContacts: protectedResult.contactCount,
          redactedPlates: protectedResult.plateCount,
        });
      }
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar essa imagem. Tente JPG, PNG ou HEIC.'
      );
    } finally {
      setSlotStage(slotId, null);
    }
  };

  const handleFileChange = async (slot: PhotoAngleSlot, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processSingleSlotFile(slot.id, file);
  };

  const handleBatchUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (selectedFiles.length === 0) return;

    const targetSlots = remainingSlots.length > 0 ? remainingSlots : slots;
    const pairs = selectedFiles
      .slice(0, targetSlots.length)
      .map((file, idx) => ({ slotId: targetSlots[idx].id, file }));

    setUploadError(null);
    // Step 1: Compress all selected photos immediately in parallel so previews show in < 1s
    const compressedPairs: Array<{ slotId: string; dataUrl: string }> = [];
    let failedCount = 0;
    await Promise.all(
      pairs.map(async ({ slotId, file }) => {
        setSlotStage(slotId, 'compressing');
        try {
          const dataUrl = await compressImageFile(file);
          updateSlotPhoto(slotId, { dataUrl });
          compressedPairs.push({ slotId, dataUrl });
        } catch {
          failedCount += 1;
          setSlotStage(slotId, null);
        }
      })
    );
    if (failedCount > 0) {
      setUploadError(
        `${failedCount} foto(s) não pôde(ram) ser lida(s). Use JPG, PNG, WEBP ou foto HEIC do iPhone.`
      );
    }

    // Step 2: Protect plates in a single batched vision call
    compressedPairs.forEach((item) => setSlotStage(item.slotId, 'protecting'));
    try {
      const batch = await autoProtectPhotosBatch(
        compressedPairs.map((item) => ({
          sourceUrl: item.dataUrl,
          label: slots.find((s) => s.id === item.slotId)?.label,
        })),
        brokerWhatsapp,
        'Daniel'
      );
      compressedPairs.forEach((current, idx) => {
        const res = batch.results[idx];
        if (res && latestPhotosRef.current[current.slotId] && (res.plateCount > 0 || res.contactCount > 0)) {
          updateSlotPhoto(current.slotId, {
            dataUrl: res.publicDataUrl,
            originalDataUrl: res.originalDataUrl,
            redactedContacts: res.contactCount,
            redactedPlates: res.plateCount,
          });
        }
      });
    } finally {
      compressedPairs.forEach((item) => setSlotStage(item.slotId, null));
    }
  };

  const handleRemove = (slotId: string) => {
    const next = { ...latestPhotosRef.current };
    delete next[slotId];
    latestPhotosRef.current = next;
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-zinc-100">
            {bodyType === 'Moto'
              ? 'Fotos da moto (envie todas de uma vez ou por ângulo)'
              : 'Fotos do veículo (envie todas de uma vez ou por ângulo)'}
          </p>
          <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
            Selecione várias fotos da galeria de uma só vez. Placas e telefones são ocultados automaticamente na vitrine.
          </p>
        </div>
        <span className="font-mono tabular-nums text-xs font-semibold text-blue-400">
          {uploadedCount}/{slots.length} enviadas
        </span>
      </div>

      {/* Fast Multi-Photo Batch Selector */}
      <label className="flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-lg border-2 border-dashed border-blue-700/80 bg-blue-950/50 hover:bg-blue-950/60 text-xs font-semibold text-blue-300 transition-colors cursor-pointer">
        <Images className="w-4 h-4 text-blue-400 shrink-0" />
        <span>
          {activeProtectingCount > 0
            ? `Protegendo placas (${activeProtectingCount} restante${activeProtectingCount > 1 ? 's' : ''}) — pode continuar preenchendo`
            : remainingSlots.length > 0
              ? `Selecionar várias fotos de uma vez (até ${remainingSlots.length})`
              : 'Substituir fotos em lote'}
        </span>
        <input
          type="file"
          accept="image/*,.heic,.heif,.jpg,.jpeg,.png,.webp"
          multiple
          onChange={handleBatchUpload}
          className="sr-only"
        />
      </label>

      {uploadError && (
        <div
          role="alert"
          className="p-2.5 rounded-lg bg-red-950/60 border border-red-800/80 text-xs text-red-300 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{uploadError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 min-[480px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-2 gap-3">
        {slots.map((slot) => {
          const uploaded = photosBySlot[slot.id];
          const slotStage = processingSlots[slot.id];
          const isProcessing = Boolean(slotStage);
          const processingLabel =
            slotStage === 'protecting'
              ? 'Protegendo placa...'
              : 'Otimizando foto...';

          const redactedContacts = uploaded?.redactedContacts ?? 0;
          const redactedPlates = uploaded?.redactedPlates ?? 0;
          const protectionBadge =
            redactedContacts > 0 && redactedPlates > 0
              ? 'Placa e contato ocultados'
              : redactedContacts > 0
                ? 'Contato ocultado'
                : redactedPlates > 0
                  ? 'Placa ocultada'
                  : null;

          return (
            <div
              key={slot.id}
              className={`rounded-lg border overflow-hidden bg-[#121215] transition-colors ${
                uploaded
                  ? 'border-emerald-700/80 ring-1 ring-emerald-200'
                  : 'border-zinc-800 hover:border-blue-400'
              }`}
            >
              {/* Visual Preview / Guided Angle Example Area */}
              <div className={`relative aspect-video overflow-hidden ${uploaded ? 'bg-slate-900' : 'bg-zinc-900'}`}>
                {uploaded ? (
                  <>
                    <img
                      src={uploaded.dataUrl}
                      alt=""
                      aria-hidden="true"
                      className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-45 pointer-events-none select-none"
                    />
                    <img
                      src={uploaded.dataUrl}
                      alt={`Foto enviada: ${slot.label}`}
                      className="relative z-10 w-full h-full object-contain"
                    />
                    {isProcessing && (
                      <div className="absolute inset-0 z-20 bg-slate-950/55 flex flex-col items-center justify-center p-2 text-center">
                        <Loader2 className="w-5 h-5 animate-spin text-white" />
                        <span className="mt-1.5 text-[11px] font-semibold text-white">
                          {processingLabel}
                        </span>
                      </div>
                    )}
                    {protectionBadge && !isProcessing && (
                      <span className="absolute bottom-2 left-2 z-20 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950/85 text-white text-[10px] font-semibold">
                        <Shield className="w-2.5 h-2.5 text-emerald-400" />
                        {protectionBadge}
                      </span>
                    )}
                  </>
                ) : slot.exampleImageUrl ? (
                  <>
                    <img
                      src={slot.exampleImageUrl}
                      alt={`Exemplo do ângulo: ${slot.label}`}
                      loading="lazy"
                      className="w-full h-full object-cover opacity-55"
                    />
                    <div className="absolute inset-0 bg-slate-950/25 flex flex-col items-center justify-center p-2 text-center pointer-events-none">
                      <span className="w-8 h-8 rounded-full bg-zinc-900/95 text-blue-400 flex items-center justify-center shadow-sm">
                        {isProcessing ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Camera className="w-4 h-4" />
                        )}
                      </span>
                      <span className="mt-1.5 text-[11px] font-semibold text-white drop-shadow-xs">
                        {isProcessing ? processingLabel : 'Toque para enviar'}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center text-zinc-400">
                    {isProcessing ? (
                      <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
                    ) : (
                      <Camera className="w-5 h-5 text-slate-400" />
                    )}
                    <span className="mt-1.5 text-[11px] font-medium text-zinc-400">
                      {isProcessing ? processingLabel : 'Toque para enviar'}
                    </span>
                  </div>
                )}

                {/* Full-area clickable file input when empty */}
                {!uploaded && (
                  <label
                    aria-label={`Enviar foto ${slot.label}`}
                    className="absolute inset-0 z-10 cursor-pointer"
                  >
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleFileChange(slot, e)}
                      className="sr-only"
                    />
                  </label>
                )}

                {/* Order Tag (top-left) */}
                <span className="absolute top-2 left-2 z-20 px-1.5 py-0.5 rounded bg-slate-950/75 text-white font-mono text-[10px] font-semibold pointer-events-none">
                  {slot.order}
                </span>

                {/* Uploaded Check or Example Preview Button (top-right) */}
                {uploaded ? (
                  <div className="absolute top-2 right-2 z-20 flex items-center gap-1.5">
                    <span
                      title="Foto enviada"
                      className="w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-xs"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemove(slot.id)}
                      aria-label={`Remover foto ${slot.label}`}
                      className="w-8 h-8 rounded-full bg-slate-950/80 hover:bg-red-700 text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  slot.exampleImageUrl && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPreviewExample(slot);
                      }}
                      title="Ampliar foto de exemplo deste ângulo"
                      className="absolute top-2 right-2 z-20 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-zinc-900/95 hover:bg-[#121215] text-zinc-200 text-[11px] font-semibold shadow-xs transition-colors cursor-pointer"
                    >
                      <Eye className="w-3 h-3 text-blue-400" />
                      Exemplo
                    </button>
                  )
                )}
              </div>

              {/* Caption & Angle Guidance */}
              <div className="p-2.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-100 leading-tight truncate">
                    {slot.label}
                  </p>
                  <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                    {slot.instruction}
                  </p>
                </div>
                {uploaded && (
                  <label className="text-[11px] font-semibold text-blue-400 hover:text-blue-300 shrink-0 cursor-pointer">
                    Trocar
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleFileChange(slot, e)}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Lightbox Modal to inspect full example angle photo */}
      {previewExample && previewExample.exampleImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Exemplo do ângulo ${previewExample.label}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
          onClick={() => setPreviewExample(null)}
        >
          <div
            className="w-full max-w-xl bg-[#121215] rounded-xl overflow-hidden shadow-2xl border border-zinc-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-mono font-semibold text-blue-400">
                  Exemplo · Foto {previewExample.order}
                </p>
                <h3 className="font-display text-base font-bold text-white">
                  {previewExample.label}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewExample(null)}
                aria-label="Fechar exemplo"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:bg-zinc-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-950 flex items-center justify-center max-h-[65vh] overflow-hidden">
              <img
                src={previewExample.exampleImageUrl}
                alt={previewExample.label}
                className="w-full h-full max-h-[65vh] object-contain"
              />
            </div>
            <div className="px-4 py-3 bg-zinc-900/80 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-zinc-400">
                <strong>Como tirar:</strong> {previewExample.instruction}.
              </p>
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer">
                <Camera className="w-3.5 h-3.5" />
                Enviar minha foto deste ângulo
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    await handleFileChange(previewExample, e);
                    setPreviewExample(null);
                  }}
                  className="sr-only"
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function buildVehiclePhotosArray(
  bodyType: BodyType,
  photosBySlot: Record<string, UploadedSlotPhoto>
): VehiclePhoto[] {
  const slots = getPhotoAnglesForBodyType(bodyType);
  return slots
    .filter((slot) => Boolean(photosBySlot[slot.id]))
    .map((slot) => ({
      slotId: slot.id,
      label: slot.label,
      dataUrl: photosBySlot[slot.id].dataUrl,
      originalDataUrl: photosBySlot[slot.id].originalDataUrl,
    }));
}
