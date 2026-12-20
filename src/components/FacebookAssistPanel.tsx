import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  Copy,
  ExternalLink,
  FolderDown,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  Send,
  Share2,
  Store,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { BrokerProfile, Vehicle } from '../types';
import {
  buildVehicleShareUrl,
  calculateListingPrice,
  copyTextSafely,
  formatListingPrice,
  formatMileage,
  generateVehicleAdCopy,
} from '../utils/formatters';
import {
  buildCleanMarketplacePhotoFiles,
  buildFacebookCollageImage,
  canCopyImagesToClipboard,
  canUseNativeFileShare,
  copyPhotoUrlToClipboard,
  copyPngBlobToClipboard,
  getPublicVehiclePhotos,
  isMobileShareDevice,
  saveMarketplacePhotosDirect,
  shareFilesNatively,
  triggerBlobDownload,
  tryPickDesktopDirectory,
} from '../utils/instagramPost';
import {
  countVehicleGroupsPostedToday,
  hydrateFacebookGroupsFromCloud,
  inferFacebookGroupName,
  isPostedInGroupToday,
  loadFacebookGroupPostLog,
  loadLocalFacebookGroups,
  markGroupPostedToday,
  MAX_SAVED_FACEBOOK_GROUPS,
  normalizeFacebookGroupUrl,
  persistFacebookGroups,
  toggleGroupPostedToday,
  type FacebookGroupPostLog,
  type SavedFacebookGroup,
} from '../utils/facebookGroups';

interface FacebookAssistPanelProps {
  vehicle: Vehicle;
  profile: BrokerProfile;
  onMarkFacebookPublished: (vehicleId: string) => void;
  onEnsureVehiclePhotos?: (vehicleId: string) => void | Promise<unknown>;
  onClose?: () => void;
}

export function FacebookAssistPanel({
  vehicle,
  profile,
  onMarkFacebookPublished,
  onEnsureVehiclePhotos,
  onClose,
}: FacebookAssistPanelProps) {
  const isMobile = isMobileShareDevice();
  const supportsClipboardImage = canCopyImagesToClipboard();

  const publicPhotos = useMemo(() => getPublicVehiclePhotos(vehicle), [vehicle]);
  const listingPrice = calculateListingPrice(vehicle);
  const shareUrl = buildVehicleShareUrl(vehicle.id);

  // Collage state (pre-rendered so Copy/Share is 0ms!)
  const [collageWithBanner, setCollageWithBanner] = useState(true);
  const [collageState, setCollageState] = useState<{
    file: File;
    pngBlob: Blob;
    dataUrl: string;
    tileCount: number;
  } | null>(null);
  const [isBuildingCollage, setIsBuildingCollage] = useState(false);

  // Pre-warmed clean photo files for 0ms native mobile share (zero downloads!)
  const [readyCleanFiles, setReadyCleanFiles] = useState<File[]>([]);
  const [isPreparingCleanFiles, setIsPreparingCleanFiles] = useState(false);

  // Copy/paste states
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [copyingPhotoIdx, setCopyingPhotoIdx] = useState<number | null>(null);
  const [copiedPhotoUrls, setCopiedPhotoUrls] = useState<Record<string, boolean>>({});
  const [copyMode, setCopyMode] = useState<'marketplace' | 'grupos'>('grupos');
  const [isSavingDirect, setIsSavingDirect] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    tone: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  // Saved Facebook Groups (up to 21)
  const [groups, setGroups] = useState<SavedFacebookGroup[]>(() => loadLocalFacebookGroups());
  const [groupPostLog, setGroupPostLog] = useState<FacebookGroupPostLog>(() =>
    loadFacebookGroupPostLog()
  );
  const [newGroupUrl, setNewGroupUrl] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [groupFormError, setGroupFormError] = useState<string | null>(null);

  // Hydrate saved Facebook groups from Firestore once on mount
  useEffect(() => {
    let active = true;
    hydrateFacebookGroupsFromCloud().then((cloudGroups) => {
      if (active && cloudGroups && cloudGroups.length > 0) {
        setGroups(cloudGroups);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Ensure vehicle photos are loaded if cloud gallery wasn't hydrated yet
  useEffect(() => {
    if (
      onEnsureVehiclePhotos &&
      !vehicle.cloudGalleryLoaded &&
      (vehicle.hasCloudGallery || (vehicle.photos?.length ?? 0) <= 1)
    ) {
      void onEnsureVehiclePhotos(vehicle.id);
    }
  }, [
    vehicle.id,
    vehicle.cloudGalleryLoaded,
    vehicle.hasCloudGallery,
    vehicle.photos?.length,
    onEnsureVehiclePhotos,
  ]);

  // Reset per-vehicle transient flags when vehicle switches
  useEffect(() => {
    setCopiedPhotoUrls({});
    setStatusNotice(null);
  }, [vehicle.id]);

  // Pre-build 4-in-1 collage automatically
  useEffect(() => {
    let cancelled = false;
    setIsBuildingCollage(true);
    buildFacebookCollageImage({
      vehicle,
      profile,
      includeInfoBanner: collageWithBanner,
      maxTiles: 4,
    })
      .then((built) => {
        if (!cancelled) setCollageState(built);
      })
      .catch(() => {
        if (!cancelled) setCollageState(null);
      })
      .finally(() => {
        if (!cancelled) setIsBuildingCollage(false);
      });
    return () => {
      cancelled = true;
    };
  }, [vehicle.id, publicPhotos.length, collageWithBanner, profile, vehicle.listingPrice]);

  // Pre-build clean photo File[] on mobile so tapping "Enviar pro Facebook" is 0ms (no download!)
  useEffect(() => {
    if (!isMobile || publicPhotos.length === 0) {
      setReadyCleanFiles([]);
      return;
    }
    let cancelled = false;
    setIsPreparingCleanFiles(true);
    buildCleanMarketplacePhotoFiles({ vehicle, maxPhotos: 10 })
      .then((files) => {
        if (!cancelled) setReadyCleanFiles(files);
      })
      .catch(() => {
        if (!cancelled) setReadyCleanFiles([]);
      })
      .finally(() => {
        if (!cancelled) setIsPreparingCleanFiles(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isMobile, vehicle.id, publicPhotos.length]);

  const marketplaceAdCopy = useMemo(
    () =>
      generateVehicleAdCopy(vehicle, profile, {
        channel: 'marketplace',
        includeFinancingHook: true,
        includeCardDownPayment: true,
        includeZeroDownOption: false,
        includeVehicleLink: false,
      }),
    [vehicle, profile]
  );

  const groupsAdCopy = useMemo(
    () =>
      generateVehicleAdCopy(vehicle, profile, {
        channel: 'marketplace',
        includeFinancingHook: true,
        includeCardDownPayment: true,
        includeZeroDownOption: false,
        includeVehicleLink: true,
      }),
    [vehicle, profile]
  );

  const activeDescription =
    copyMode === 'marketplace' ? marketplaceAdCopy.body : groupsAdCopy.body;

  const flashCopied = (key: string, noticeText?: string) => {
    setCopiedField(key);
    if (noticeText) {
      setStatusNotice({ tone: 'success', text: noticeText });
    }
    setTimeout(() => {
      setCopiedField((cur) => (cur === key ? null : cur));
    }, 2400);
  };

  const handleCopyField = async (key: string, value: string, label: string) => {
    const ok = await copyTextSafely(value);
    if (ok) {
      flashCopied(key, `✓ ${label} copiado! Dê Ctrl+V no Facebook.`);
    }
  };

  // 0ms Copy 4-in-1 Collage to Clipboard (PC) — ZERO DOWNLOAD!
  const handleCopyCollage = async () => {
    if (!collageState) return;
    if (supportsClipboardImage) {
      const ok = await copyPngBlobToClipboard(collageState.pngBlob);
      if (ok) {
        onMarkFacebookPublished(vehicle.id);
        flashCopied(
          'collage',
          '✓ Colagem copiada! Agora clique na caixa de postagem do Facebook e pressione Ctrl+V (não precisa baixar nada).'
        );
        return;
      }
    }

    // Fallback: mobile share or direct download of 1 image
    if (canUseNativeFileShare([collageState.file])) {
      const res = await shareFilesNatively([collageState.file]);
      if (res === 'shared') {
        onMarkFacebookPublished(vehicle.id);
        setStatusNotice({
          tone: 'success',
          text: '✓ Colagem enviada! Escolha Facebook (Grupos ou Feed) e cole a descrição.',
        });
        return;
      }
      if (res === 'cancelled') return;
    }

    triggerBlobDownload(collageState.file, collageState.file.name);
    onMarkFacebookPublished(vehicle.id);
    setStatusNotice({
      tone: 'info',
      text: 'Seu navegador bloqueou copiar imagem direta; baixamos a colagem única pronta para subir.',
    });
  };

  // 0ms Native Share Collage on Mobile
  const handleShareCollageNative = async () => {
    if (!collageState) return;
    await copyTextSafely(activeDescription);
    if (canUseNativeFileShare([collageState.file])) {
      const res = await shareFilesNatively([collageState.file]);
      if (res === 'shared') {
        onMarkFacebookPublished(vehicle.id);
        setStatusNotice({
          tone: 'success',
          text: '✓ Colagem enviada e descrição copiada! No Facebook, basta colar o texto.',
        });
        return;
      }
      if (res === 'cancelled') return;
    }
    triggerBlobDownload(collageState.file, collageState.file.name);
    onMarkFacebookPublished(vehicle.id);
  };

  // 0ms Native Share ALL clean photos on Mobile (NO DOWNLOAD!)
  const handleShareAllPhotosNative = async () => {
    let filesToShare = readyCleanFiles;
    if (filesToShare.length === 0) {
      setIsPreparingCleanFiles(true);
      try {
        filesToShare = await buildCleanMarketplacePhotoFiles({ vehicle, maxPhotos: 10 });
        setReadyCleanFiles(filesToShare);
      } finally {
        setIsPreparingCleanFiles(false);
      }
    }

    if (filesToShare.length === 0) {
      setStatusNotice({
        tone: 'error',
        text: 'Nenhuma foto disponível para enviar agora.',
      });
      return;
    }

    if (canUseNativeFileShare(filesToShare)) {
      const res = await shareFilesNatively(filesToShare);
      if (res === 'shared') {
        await copyTextSafely(activeDescription);
        onMarkFacebookPublished(vehicle.id);
        setStatusNotice({
          tone: 'success',
          text: `✓ ${filesToShare.length} fotos enviadas direto! A descrição também foi copiada para colar no Facebook.`,
        });
        return;
      }
      if (res === 'cancelled') return;
      if (res === 'needs_tap') {
        setStatusNotice({
          tone: 'info',
          text: 'Fotos carregadas! Toque novamente no botão acima para abrir o app do Facebook direto.',
        });
        return;
      }
    }

    setStatusNotice({
      tone: 'info',
      text: 'No computador, use o botão "Copiar (Ctrl+V)" nas fotos abaixo ou "Salvar pasta sem .zip".',
    });
  };

  // Copy single photo to clipboard (PC Ctrl+V) or share single photo on Mobile
  const handleCopySinglePhoto = async (photoUrl: string, idx: number) => {
    setCopyingPhotoIdx(idx);
    try {
      if (supportsClipboardImage && !isMobile) {
        const ok = await copyPhotoUrlToClipboard(photoUrl);
        if (ok) {
          setCopiedPhotoUrls((prev) => ({ ...prev, [photoUrl]: true }));
          onMarkFacebookPublished(vehicle.id);
          setStatusNotice({
            tone: 'success',
            text: `✓ Foto ${idx + 1} copiada! Vá no Facebook e dê Ctrl+V — sem baixar arquivo nenhum.`,
          });
          return;
        }
      }

      // Mobile fallback: share single photo or copy if supported
      if (supportsClipboardImage) {
        const ok = await copyPhotoUrlToClipboard(photoUrl);
        if (ok) {
          setCopiedPhotoUrls((prev) => ({ ...prev, [photoUrl]: true }));
          setStatusNotice({
            tone: 'success',
            text: `✓ Foto ${idx + 1} copiada! Cole direto no Facebook.`,
          });
          return;
        }
      }

      setStatusNotice({
        tone: 'info',
        text: 'Este navegador não permite copiar imagem direto. Use "Enviar fotos direto" ou "Salvar pasta".',
      });
    } finally {
      setCopyingPhotoIdx(null);
    }
  };

  // Optional direct folder/JPGs save (NEVER .zip!) for PC Marketplace upload dialog
  const handleSaveDirectNoZip = async () => {
    if (isSavingDirect) return;
    setIsSavingDirect(true);
    setStatusNotice(null);
    try {
      const picked = await tryPickDesktopDirectory();
      if (picked.cancelled) {
        setIsSavingDirect(false);
        return;
      }
      const files = await buildCleanMarketplacePhotoFiles({ vehicle, maxPhotos: 10 });
      if (files.length === 0) {
        setStatusNotice({ tone: 'error', text: 'Nenhuma foto encontrada para salvar.' });
        return;
      }
      const fullText = `TÍTULO:\n${marketplaceAdCopy.title}\n\nDESCRIÇÃO:\n${marketplaceAdCopy.body}`;
      const saved = await saveMarketplacePhotosDirect({
        files,
        vehicle,
        caption: fullText,
        directoryHandle: picked.handle,
      });
      await copyTextSafely(marketplaceAdCopy.body);
      onMarkFacebookPublished(vehicle.id);
      setStatusNotice({
        tone: 'success',
        text:
          saved.mode === 'directory'
            ? `✓ ${saved.fileCount} fotos JPG prontas na pasta "${saved.folderName}" (sem .zip!) e descrição copiada.`
            : `✓ ${saved.fileCount} fotos JPG prontas na pasta Downloads (sem precisar descompactar) e descrição copiada.`,
      });
    } catch {
      setStatusNotice({
        tone: 'error',
        text: 'Não foi possível salvar as fotos agora. Tente copiar com Ctrl+V acima.',
      });
    } finally {
      setIsSavingDirect(false);
    }
  };

  // Saved Facebook Groups handlers
  const handleAddGroup = () => {
    setGroupFormError(null);
    if (groups.length >= MAX_SAVED_FACEBOOK_GROUPS) {
      setGroupFormError(`Limite de ${MAX_SAVED_FACEBOOK_GROUPS} grupos atingido.`);
      return;
    }
    const normalized = normalizeFacebookGroupUrl(newGroupUrl);
    if (!normalized) {
      setGroupFormError('Cole um link válido do Facebook (ex: facebook.com/groups/...).');
      return;
    }
    if (groups.some((g) => g.url.toLowerCase() === normalized.toLowerCase())) {
      setGroupFormError('Este grupo já está salvo na sua lista.');
      return;
    }
    const label =
      newGroupName.trim() || inferFacebookGroupName(normalized, groups.length + 1);
    const created: SavedFacebookGroup = {
      id: `fbg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: label,
      url: normalized,
      createdAt: new Date().toISOString(),
    };
    const next = [...groups, created];
    setGroups(next);
    persistFacebookGroups(next);
    setNewGroupUrl('');
    setNewGroupName('');
  };

  const handleRemoveGroup = (id: string) => {
    const next = groups.filter((g) => g.id !== id);
    setGroups(next);
    persistFacebookGroups(next);
  };

  const handleOpenSavedGroup = (group: SavedFacebookGroup) => {
    void copyTextSafely(groupsAdCopy.body);
    setGroupPostLog((prev) => markGroupPostedToday(prev, vehicle.id, group.id));
    onMarkFacebookPublished(vehicle.id);
    setStatusNotice({
      tone: 'success',
      text: `✓ Texto copiado e grupo "${group.name}" aberto! Lá dentro, dê Ctrl+V no texto e cole a foto/colagem.`,
    });
  };

  const postedGroupsCount = countVehicleGroupsPostedToday(groupPostLog, vehicle.id, groups);
  const copiedPhotosCount = Object.keys(copiedPhotoUrls).length;
  const fbSharerUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;

  const marketplaceQuickFields = [
    { key: 'title', label: 'Título', value: marketplaceAdCopy.title },
    { key: 'brand', label: 'Marca', value: vehicle.brand },
    { key: 'model', label: 'Modelo', value: vehicle.model },
    { key: 'year', label: 'Ano', value: String(vehicle.year) },
    {
      key: 'price',
      label: 'Preço (só números)',
      value: listingPrice > 0 ? String(Math.round(listingPrice)) : '',
      display: listingPrice > 0 ? formatListingPrice(listingPrice) : 'Sob consulta',
    },
    {
      key: 'mileage',
      label: 'KM (só números)',
      value: vehicle.mileage > 0 ? String(Math.round(vehicle.mileage)) : '',
      display: formatMileage(vehicle.mileage),
    },
    ...(vehicle.color ? [{ key: 'color', label: 'Cor', value: vehicle.color }] : []),
  ];

  return (
    <div className="bg-[#121215] border border-blue-800/70 rounded-xl p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Store className="w-5 h-5 text-blue-400 shrink-0" />
            <h3 className="font-display text-base sm:text-lg font-bold text-white">
              Assistente Facebook — Postar sem baixar fotos
            </h3>
          </div>
          <p className="text-xs text-zinc-400">
            {vehicle.brand} {vehicle.model} {vehicle.year} ·{' '}
            <span className="font-mono text-emerald-400 font-semibold">
              {formatListingPrice(listingPrice)}
            </span>{' '}
            · {publicPhotos.length} foto{publicPhotos.length !== 1 ? 's' : ''} disponíve
            {publicPhotos.length !== 1 ? 'is' : 'l'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="https://www.facebook.com/marketplace/create/vehicle"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              void copyTextSafely(marketplaceAdCopy.body);
              onMarkFacebookPublished(vehicle.id);
            }}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap"
          >
            <Store className="w-3.5 h-3.5 shrink-0" />
            Abrir Marketplace (+20 grupos)
            <ExternalLink className="w-3 h-3 shrink-0" />
          </a>

          <a
            href={fbSharerUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              void copyTextSafely(groupsAdCopy.body);
              onMarkFacebookPublished(vehicle.id);
            }}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            Compartilhar Link
          </a>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar assistente do Facebook"
              className="min-h-[40px] px-2.5 py-2 text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Live Status Notice */}
      {statusNotice && (
        <div
          className={`px-3.5 py-2.5 rounded-lg border text-xs leading-relaxed flex items-center justify-between gap-2 ${
            statusNotice.tone === 'success'
              ? 'bg-emerald-950/60 border-emerald-700/80 text-emerald-100'
              : statusNotice.tone === 'error'
                ? 'bg-red-950/60 border-red-800 text-red-200'
                : 'bg-blue-950/50 border-blue-800/80 text-blue-100'
          }`}
        >
          <span>{statusNotice.text}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="p-1 opacity-75 hover:opacity-100 cursor-pointer shrink-0"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* PASSO 1: FOTOS SEM BAIXAR (COLAGEM CTRL+V + FOTO A FOTO + MOBILE 0MS) */}
      {/* ==================================================================== */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-white flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-blue-400" />
              1. Fotos prontas — cole direto com Ctrl+V ou envie pro app (sem baixar!)
            </p>
            <p className="text-xs text-zinc-400 mt-0.5">
              {isMobile
                ? 'No celular, toque para enviar as fotos direto pro app do Facebook sem salvar na galeria.'
                : 'No computador, clique em Copiar e pressione Ctrl+V direto dentro da postagem no Facebook.'}
            </p>
          </div>

          {!isMobile && (
            <button
              type="button"
              disabled={isSavingDirect}
              onClick={handleSaveDirectNoZip}
              title="Salva as fotos JPG soltas numa pasta do computador (sem .zip) caso o Marketplace peça para selecionar arquivos"
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer self-start sm:self-auto"
            >
              {isSavingDirect ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <FolderDown className="w-3.5 h-3.5 shrink-0" />
              )}
              Salvar JPGs soltos (sem .zip)
            </button>
          )}
        </div>

        {/* Mobile Zero-Download Direct Multi-Photo Share */}
        {isMobile && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={isPreparingCleanFiles}
              onClick={handleShareAllPhotosNative}
              className="min-h-[52px] flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
            >
              {isPreparingCleanFiles ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Send className="w-4 h-4 shrink-0" />
              )}
              {isPreparingCleanFiles
                ? 'Preparando fotos...'
                : `Enviar ${readyCleanFiles.length || Math.min(10, publicPhotos.length)} fotos direto pro Facebook`}
            </button>

            <button
              type="button"
              disabled={!collageState || isBuildingCollage}
              onClick={handleShareCollageNative}
              className="min-h-[52px] flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
            >
              <Layers className="w-4 h-4 shrink-0" />
              Enviar Colagem {collageState?.tileCount || 4} fotos em 1
            </button>
          </div>
        )}

        {/* 2-Column Photos Workspace: Left = 4-in-1 Collage (1 Ctrl+V!), Right = Individual Photos (Click = Ctrl+V) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* 4-in-1 Collage Card */}
          <div className="lg:col-span-5 bg-[#0E0E11] border border-zinc-800 rounded-xl p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white">
                Colagem {collageState?.tileCount || Math.min(4, publicPhotos.length)} fotos em 1 (mais rápido p/ Grupos)
              </span>
              <div className="inline-flex items-center p-0.5 bg-zinc-900 border border-zinc-800 rounded-md">
                <button
                  type="button"
                  onClick={() => setCollageWithBanner(true)}
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer transition-colors ${
                    collageWithBanner ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Com preço
                </button>
                <button
                  type="button"
                  onClick={() => setCollageWithBanner(false)}
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer transition-colors ${
                    !collageWithBanner ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Limpa
                </button>
              </div>
            </div>

            <div className="relative aspect-[4/3] w-full rounded-lg overflow-hidden bg-black border border-zinc-800">
              {collageState ? (
                <img
                  src={collageState.dataUrl}
                  alt="Colagem pronta para Facebook"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
                  Montando colagem...
                </div>
              )}
              {isBuildingCollage && collageState && (
                <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={!collageState || isBuildingCollage}
              onClick={handleCopyCollage}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {copiedField === 'collage' ? (
                <>
                  <Check className="w-4 h-4 shrink-0" />
                  Copiada! Agora dê Ctrl+V no Facebook
                </>
              ) : (
                <>
                  <ClipboardCopy className="w-4 h-4 shrink-0" />
                  {isMobile
                    ? 'Enviar Colagem 4-em-1 pro Facebook'
                    : 'Copiar Colagem (Ctrl+V direto no Facebook)'}
                </>
              )}
            </button>
          </div>

          {/* Individual Photo-by-Photo Copy Strip */}
          <div className="lg:col-span-7 bg-[#0E0E11] border border-zinc-800 rounded-xl p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white">
                Ou copie foto por foto ({publicPhotos.slice(0, 10).length} fotos)
              </span>
              {copiedPhotosCount > 0 && (
                <span className="text-[11px] font-mono text-emerald-400">
                  {copiedPhotosCount} copiada{copiedPhotosCount > 1 ? 's' : ''}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
              {publicPhotos.slice(0, 10).map((photo, idx) => {
                const isCopied = Boolean(copiedPhotoUrls[photo.url]);
                const isBusy = copyingPhotoIdx === idx;
                return (
                  <button
                    key={`${photo.url}-${idx}`}
                    type="button"
                    disabled={copyingPhotoIdx !== null}
                    onClick={() => handleCopySinglePhoto(photo.url, idx)}
                    title={`Copiar Foto ${idx + 1} (${photo.label}) para colar com Ctrl+V`}
                    className={`group relative rounded-lg overflow-hidden border text-left transition-all cursor-pointer bg-black ${
                      isCopied
                        ? 'border-emerald-500 ring-1 ring-emerald-500/70'
                        : 'border-zinc-800 hover:border-blue-500'
                    }`}
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden">
                      <img
                        src={photo.url}
                        alt={photo.label}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    </div>
                    <div
                      className={`px-1.5 py-1 text-[10px] font-bold flex items-center justify-center gap-1 ${
                        isCopied
                          ? 'bg-emerald-950/90 text-emerald-300'
                          : 'bg-zinc-900 text-zinc-200 group-hover:bg-blue-600 group-hover:text-white'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : isCopied ? (
                        <>
                          <Check className="w-3 h-3 shrink-0" />
                          Foto {idx + 1} ✓
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 shrink-0" />
                          Copiar #{idx + 1}
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Dica: em grupos e no feed do Facebook pelo computador, basta clicar em{' '}
              <strong className="text-zinc-200">Copiar #1</strong>, ir na caixa de publicação do
              Facebook e apertar <strong className="text-zinc-200">Ctrl+V</strong>. Repita para
              quantas fotos quiser sem baixar nada.
            </p>
          </div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* PASSO 2: DADOS PRONTOS PARA MARKETPLACE (1 CLIQUE POR CAMPO)         */}
      {/* ==================================================================== */}
      <div className="pt-4 border-t border-zinc-800 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-white">
              2. Dados do veículo (1 clique para copiar e colar no Marketplace)
            </p>
            <p className="text-xs text-zinc-400">
              Na última tela do Marketplace, clique em{' '}
              <strong className="text-zinc-200">&ldquo;Anunciar em mais locais&rdquo;</strong> e
              marque até <strong className="text-emerald-400">20 grupos de uma vez</strong> (total
              21 lugares).
            </p>
          </div>

          <div className="inline-flex items-center p-0.5 bg-zinc-900 border border-zinc-800 rounded-lg self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setCopyMode('grupos')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                copyMode === 'grupos' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Texto p/ Grupos (com link)
            </button>
            <button
              type="button"
              onClick={() => setCopyMode('marketplace')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                copyMode === 'marketplace'
                  ? 'bg-zinc-700 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Texto Marketplace (sem link)
            </button>
          </div>
        </div>

        {/* Copyable Individual Marketplace Fields */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {marketplaceQuickFields.map((field) => {
            if (!field.value) return null;
            const isCopied = copiedField === field.key;
            return (
              <button
                key={field.key}
                type="button"
                onClick={() => handleCopyField(field.key, field.value, field.label)}
                className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  isCopied
                    ? 'bg-emerald-950/60 border-emerald-600'
                    : 'bg-[#0E0E11] border-zinc-800 hover:border-zinc-600'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                    {field.label}
                  </span>
                  {isCopied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Copy className="w-3 h-3 text-zinc-500 shrink-0" />
                  )}
                </div>
                <p className="text-xs font-bold text-white truncate mt-0.5">
                  {'display' in field && field.display ? field.display : field.value}
                </p>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() =>
              handleCopyField('description', activeDescription, 'Descrição do anúncio')
            }
            className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
              copiedField === 'description'
                ? 'bg-emerald-600 border-emerald-500 text-white'
                : 'bg-blue-600/20 border-blue-600/60 hover:bg-blue-600/30 text-blue-100'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wide">
                Descrição Completa
              </span>
              {copiedField === 'description' ? (
                <Check className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Copy className="w-3.5 h-3.5 shrink-0" />
              )}
            </div>
            <p className="text-xs font-bold mt-0.5">
              {copiedField === 'description' ? 'Copiada! Dê Ctrl+V' : 'Copiar texto pronto'}
            </p>
          </button>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* PASSO 3: MEUS 21 GRUPOS FAVORITOS DO FACEBOOK (FILA RÁPIDA)          */}
      {/* ==================================================================== */}
      <div className="pt-4 border-t border-zinc-800 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-400" />
              3. Meus Grupos do Facebook ({groups.length}/{MAX_SAVED_FACEBOOK_GROUPS})
            </p>
            <p className="text-xs text-zinc-400 mt-0.5">
              Salve os links dos seus grupos uma vez só. Ao clicar em{' '}
              <strong className="text-zinc-200">Abrir + Copiar</strong>, o texto já vai copiado e
              marcamos em quais grupos você já postou este carro hoje.
            </p>
          </div>
          {groups.length > 0 && (
            <span className="font-mono tabular-nums text-xs font-semibold text-emerald-400 shrink-0">
              {postedGroupsCount}/{groups.length} postados hoje neste carro
            </span>
          )}
        </div>

        {/* Add Facebook Group Inline Form */}
        {groups.length < MAX_SAVED_FACEBOOK_GROUPS && (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="url"
              value={newGroupUrl}
              onChange={(e) => {
                setNewGroupUrl(e.target.value);
                setGroupFormError(null);
              }}
              placeholder="Cole o link do grupo (ex: facebook.com/groups/carros-paraiso)"
              className="sm:col-span-6 min-h-[40px] px-3 py-2 text-xs bg-[#0E0E11] border border-zinc-800 rounded-lg text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <input
              type="text"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="Nome do grupo (opcional)"
              className="sm:col-span-4 min-h-[40px] px-3 py-2 text-xs bg-[#0E0E11] border border-zinc-800 rounded-lg text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="button"
              onClick={handleAddGroup}
              className="sm:col-span-2 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              Salvar grupo
            </button>
          </div>
        )}

        {groupFormError && <p className="text-xs text-red-400">{groupFormError}</p>}

        {/* Saved Groups List */}
        {groups.length === 0 ? (
          <div className="p-4 rounded-xl bg-[#0E0E11] border border-dashed border-zinc-800 text-xs text-zinc-400">
            Nenhum grupo salvo ainda. Abra um grupo no Facebook, copie o endereço lá em cima e cole
            aqui — você pode salvar até <strong className="text-zinc-200">21 grupos</strong> e eles
            ficam sincronizados no computador e no celular.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {groups.map((group, idx) => {
              const postedToday = isPostedInGroupToday(groupPostLog, vehicle.id, group.id);
              return (
                <div
                  key={group.id}
                  className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border transition-colors ${
                    postedToday
                      ? 'bg-emerald-950/35 border-emerald-800/80'
                      : 'bg-[#0E0E11] border-zinc-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setGroupPostLog((prev) => toggleGroupPostedToday(prev, vehicle.id, group.id))
                    }
                    title={postedToday ? 'Postado hoje (clique para desmarcar)' : 'Marcar como postado hoje'}
                    className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                      postedToday
                        ? 'bg-emerald-600 border-emerald-500 text-white'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    {postedToday ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <span className="text-[10px] font-mono">{idx + 1}</span>
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs font-semibold truncate ${
                        postedToday ? 'text-emerald-200' : 'text-zinc-100'
                      }`}
                    >
                      {group.name}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <a
                      href={group.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => handleOpenSavedGroup(group)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-md transition-colors whitespace-nowrap"
                    >
                      {postedToday ? 'Abrir' : 'Postar'}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => handleRemoveGroup(group.id)}
                      aria-label={`Remover grupo ${group.name}`}
                      className="p-1.5 text-zinc-500 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
