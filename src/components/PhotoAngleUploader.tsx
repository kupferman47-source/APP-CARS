import { useState, type ChangeEvent } from 'react';
import { Camera, Check, Eye, Loader2, Trash2, X } from 'lucide-react';
import type { BodyType, VehiclePhoto } from '../types';
import {
  compressImageFile,
  getPhotoAnglesForBodyType,
  type PhotoAngleSlot,
} from '../data/photoAngles';

interface PhotoAngleUploaderProps {
  bodyType: BodyType;
  photosBySlot: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}

export function PhotoAngleUploader({
  bodyType,
  photosBySlot,
  onChange,
}: PhotoAngleUploaderProps) {
  const slots = getPhotoAnglesForBodyType(bodyType);
  const [compressingSlot, setCompressingSlot] = useState<string | null>(null);
  const [previewExample, setPreviewExample] = useState<PhotoAngleSlot | null>(null);

  const uploadedCount = slots.filter((slot) => Boolean(photosBySlot[slot.id])).length;

  const handleFileChange = async (slot: PhotoAngleSlot, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressingSlot(slot.id);
    try {
      const compressedDataUrl = await compressImageFile(file);
      onChange({
        ...photosBySlot,
        [slot.id]: compressedDataUrl,
      });
    } finally {
      setCompressingSlot(null);
      e.target.value = '';
    }
  };

  const handleRemove = (slotId: string) => {
    const next = { ...photosBySlot };
    delete next[slotId];
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-slate-900">
            {bodyType === 'Moto'
              ? 'Fotos da moto (siga os modelos abaixo)'
              : 'Fotos do carro 4 portas (siga os 10 modelos abaixo)'}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            Toque em qualquer caixinha para tirar a foto na hora ou escolher da galeria do celular. Não precisa preencher todas agora — envie quantas conseguir.
          </p>
        </div>
        <span className="font-mono tabular-nums text-xs font-semibold text-blue-700">
          {uploadedCount}/{slots.length} enviadas
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-2 gap-3">
        {slots.map((slot) => {
          const uploadedUrl = photosBySlot[slot.id];
          const isCompressing = compressingSlot === slot.id;

          return (
            <div
              key={slot.id}
              className={`rounded-lg border overflow-hidden bg-white transition-colors ${
                uploadedUrl
                  ? 'border-emerald-300 ring-1 ring-emerald-200'
                  : 'border-slate-200 hover:border-blue-400'
              }`}
            >
              {/* Visual Preview / Guided Angle Example Area */}
              <div className="relative aspect-4/3 bg-slate-100 overflow-hidden">
                {uploadedUrl ? (
                  <img
                    src={uploadedUrl}
                    alt={`Foto enviada: ${slot.label}`}
                    className="w-full h-full object-cover"
                  />
                ) : slot.exampleImageUrl ? (
                  <>
                    <img
                      src={slot.exampleImageUrl}
                      alt={`Exemplo do ângulo: ${slot.label}`}
                      loading="lazy"
                      className="w-full h-full object-cover opacity-55"
                    />
                    <div className="absolute inset-0 bg-slate-950/25 flex flex-col items-center justify-center p-2 text-center pointer-events-none">
                      <span className="w-8 h-8 rounded-full bg-white/95 text-blue-700 flex items-center justify-center shadow-sm">
                        {isCompressing ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Camera className="w-4 h-4" />
                        )}
                      </span>
                      <span className="mt-1.5 text-[11px] font-semibold text-white drop-shadow-xs">
                        {isCompressing ? 'Otimizando...' : 'Toque para enviar'}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center text-slate-500">
                    {isCompressing ? (
                      <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
                    ) : (
                      <Camera className="w-5 h-5 text-slate-400" />
                    )}
                    <span className="mt-1.5 text-[11px] font-medium text-slate-600">
                      {isCompressing ? 'Otimizando...' : 'Toque para enviar'}
                    </span>
                  </div>
                )}

                {/* Full-area clickable file input when empty */}
                {!uploadedUrl && (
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
                {uploadedUrl ? (
                  <div className="absolute top-2 right-2 z-20 flex items-center gap-1">
                    <span
                      title="Foto enviada"
                      className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-xs"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemove(slot.id)}
                      aria-label={`Remover foto ${slot.label}`}
                      className="w-6 h-6 rounded-full bg-slate-950/75 hover:bg-red-700 text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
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
                      className="absolute top-2 right-2 z-20 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/95 hover:bg-white text-slate-800 text-[10px] font-semibold shadow-xs transition-colors cursor-pointer"
                    >
                      <Eye className="w-3 h-3 text-blue-700" />
                      Exemplo
                    </button>
                  )
                )}
              </div>

              {/* Caption & Angle Guidance */}
              <div className="p-2.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 leading-tight truncate">
                    {slot.label}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                    {slot.instruction}
                  </p>
                </div>
                {uploadedUrl && (
                  <label className="text-[11px] font-semibold text-blue-700 hover:text-blue-800 shrink-0 cursor-pointer">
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
            className="w-full max-w-xl bg-white rounded-xl overflow-hidden shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-mono font-semibold text-blue-700">
                  Exemplo · Foto {previewExample.order}
                </p>
                <h3 className="font-display text-base font-bold text-slate-950">
                  {previewExample.label}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewExample(null)}
                aria-label="Fechar exemplo"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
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
            <div className="px-4 py-3 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600">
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
  photosBySlot: Record<string, string>
): VehiclePhoto[] {
  const slots = getPhotoAnglesForBodyType(bodyType);
  return slots
    .filter((slot) => Boolean(photosBySlot[slot.id]))
    .map((slot) => ({
      slotId: slot.id,
      label: slot.label,
      dataUrl: photosBySlot[slot.id],
    }));
}
