import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Instagram,
  Layers,
  Link2,
  Loader2,
  MessageCircle,
  Search,
  Send,
  SlidersHorizontal,
  Store,
  X,
} from 'lucide-react';
import type { BrokerProfile, Vehicle } from '../types';
import {
  buildVehicleShareMessage,
  buildVehicleShareUrl,
  buildWhatsAppShareHref,
  calculateListingPrice,
  copyTextSafely,
  formatListingPrice,
  formatMileage,
  generateVehicleAdCopy,
} from '../utils/formatters';
import {
  buildBatchWhatsAppStatusFiles,
  buildBatchWhatsAppStatusZip,
  buildCleanMarketplacePhotoFiles,
  buildInstagramPostFiles,
  buildStatusLateralImageFile,
  canUseNativeFileShare,
  fetchInstagramApiStatus,
  getPublicVehiclePhotos,
  pickLateralVehiclePhoto,
  publishInstagramCarouselViaApi,
  saveInstagramFilesToVehicleFolder,
  shareFilesNatively,
  triggerBlobDownload,
  tryPickDesktopDirectory,
  type InstagramApiStatus,
  type InstagramFormat,
} from '../utils/instagramPost';
import {
  hasAnyPublishToday,
  isPublishedToday,
  type PublishLogMap,
  type SocialPublishChannel,
} from '../utils/publishTracker';
import { VehicleImage } from './VehicleImage';

interface QuickPublishHubProps {
  vehicles: Vehicle[];
  profile: BrokerProfile;
  publishLog: PublishLogMap;
  initialVehicleId?: string | null;
  brokerSessionToken?: string | null;
  onMarkPublished: (vehicleIds: string[], channel: SocialPublishChannel) => void;
  onTogglePublished: (vehicleId: string, channel: SocialPublishChannel) => void;
  onEnsureVehiclePhotos?: (vehicleId: string) => void | Promise<unknown>;
  onOpenAdvancedStudio: (vehicleId: string, channel?: 'instagram' | 'marketplace' | 'whatsapp_status' | 'whatsapp_grupo') => void;
  onBackToInventory?: () => void;
}

type QueueFilter = 'pending' | 'all' | 'posted';
type KindFilter = 'all' | 'cars' | 'motos';
type IgQuickMode = 'carousel' | 'stories' | 'single';

interface PendingNativeShare {
  channel: 'status' | 'instagram' | 'facebook';
  title: string;
  files: File[];
  caption?: string;
  copyTitle?: string;
  openUrl?: string;
  openUrlLabel?: string;
  vehicleIds: string[];
}

export function QuickPublishHub({
  vehicles,
  profile,
  publishLog,
  initialVehicleId,
  brokerSessionToken,
  onMarkPublished,
  onTogglePublished,
  onEnsureVehiclePhotos,
  onOpenAdvancedStudio,
  onBackToInventory,
}: QuickPublishHubProps) {
  const publishedVehicles = useMemo(() => {
    const active = vehicles.filter((v) => v.status === 'published');
    return active.length > 0 ? active : vehicles.filter((v) => v.status !== 'sold');
  }, [vehicles]);

  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(
    initialVehicleId || publishedVehicles[0]?.id || ''
  );
  const [showAllQueueItems, setShowAllQueueItems] = useState(false);

  // Per-vehicle photo override & pre-rendered Status image (0ms share!)
  const [manualPhotoUrl, setManualPhotoUrl] = useState<string>('');
  const [readyStatusFile, setReadyStatusFile] = useState<File | null>(null);
  const [readyStatusPreview, setReadyStatusPreview] = useState<string | null>(null);
  const [isPreparingStatus, setIsPreparingStatus] = useState(false);

  // Instagram quick options
  const [igQuickMode, setIgQuickMode] = useState<IgQuickMode>('carousel');
  const [igApiStatus, setIgApiStatus] = useState<InstagramApiStatus | null>(null);

  // Action states
  const [busyAction, setBusyAction] = useState<null | 'status' | 'instagram' | 'facebook' | 'batch'>(null);
  const [actionProgress, setActionProgress] = useState<string | null>(null);
  const [pendingShare, setPendingShare] = useState<PendingNativeShare | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
    extraLinks?: { label: string; href: string }[];
    copyTitle?: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<'caption' | 'link' | 'fb_title' | null>(null);

  // Batch WhatsApp Status ready pack (for direct multi-image sharing on phone!)
  const [batchReady, setBatchReady] = useState<{
    files: File[];
    vehicleIds: string[];
    previews: string[];
  } | null>(null);

  const cardTopRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    fetchInstagramApiStatus().then((status) => {
      if (active) setIgApiStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (initialVehicleId && publishedVehicles.some((v) => v.id === initialVehicleId)) {
      setSelectedVehicleId(initialVehicleId);
      setQueueFilter('all');
    }
  }, [initialVehicleId, publishedVehicles]);

  // Daily stats
  const dailyStats = useMemo(() => {
    let statusCount = 0;
    let igCount = 0;
    let fbCount = 0;
    let anyCount = 0;
    for (const v of publishedVehicles) {
      const rec = publishLog[v.id];
      if (!rec) continue;
      if (isPublishedToday(rec.status)) statusCount++;
      if (isPublishedToday(rec.instagram)) igCount++;
      if (isPublishedToday(rec.facebook)) fbCount++;
      if (hasAnyPublishToday(rec)) anyCount++;
    }
    return {
      total: publishedVehicles.length,
      statusCount,
      igCount,
      fbCount,
      anyCount,
      pendingCount: Math.max(0, publishedVehicles.length - anyCount),
    };
  }, [publishedVehicles, publishLog]);

  const filteredVehicles = useMemo(() => {
    const q = searchQuery
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    return publishedVehicles.filter((v) => {
      if (kindFilter === 'cars' && v.bodyType === 'Moto') return false;
      if (kindFilter === 'motos' && v.bodyType !== 'Moto') return false;

      const postedToday = hasAnyPublishToday(publishLog[v.id]);
      if (queueFilter === 'pending' && postedToday) return false;
      if (queueFilter === 'posted' && !postedToday) return false;

      if (q) {
        const hay = `${v.brand} ${v.model} ${v.version} ${v.year} ${v.color}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [publishedVehicles, kindFilter, queueFilter, searchQuery, publishLog]);

  const selectedVehicle = useMemo(() => {
    return (
      filteredVehicles.find((v) => v.id === selectedVehicleId) ??
      publishedVehicles.find((v) => v.id === selectedVehicleId) ??
      filteredVehicles[0] ??
      publishedVehicles[0] ??
      null
    );
  }, [filteredVehicles, publishedVehicles, selectedVehicleId]);

  const currentIndexInQueue = selectedVehicle
    ? filteredVehicles.findIndex((v) => v.id === selectedVehicle.id)
    : -1;

  // Hydrate cloud photos whenever selected vehicle changes
  useEffect(() => {
    if (!selectedVehicle || !onEnsureVehiclePhotos) return;
    if (
      !selectedVehicle.cloudGalleryLoaded &&
      (selectedVehicle.hasCloudGallery || (selectedVehicle.photos?.length ?? 0) <= 1)
    ) {
      void onEnsureVehiclePhotos(selectedVehicle.id);
    }
  }, [
    selectedVehicle?.id,
    selectedVehicle?.cloudGalleryLoaded,
    selectedVehicle?.hasCloudGallery,
    selectedVehicle?.photos?.length,
    onEnsureVehiclePhotos,
  ]);

  // Reset per-vehicle transient UI when switching vehicle
  useEffect(() => {
    setManualPhotoUrl('');
    setPendingShare(null);
    setFeedback(null);
  }, [selectedVehicle?.id]);

  const publicPhotos = useMemo(
    () => (selectedVehicle ? getPublicVehiclePhotos(selectedVehicle) : []),
    [selectedVehicle]
  );

  const preferredStatusPhotoUrl = useMemo(() => {
    if (!selectedVehicle) return '';
    if (manualPhotoUrl && publicPhotos.some((p) => p.url === manualPhotoUrl)) {
      return manualPhotoUrl;
    }
    return pickLateralVehiclePhoto(selectedVehicle)?.url || publicPhotos[0]?.url || selectedVehicle.imageUrl;
  }, [selectedVehicle, manualPhotoUrl, publicPhotos]);

  // Pre-build lateral 1080x1920 Status image automatically so sharing is 0ms on first tap!
  useEffect(() => {
    if (!selectedVehicle || !preferredStatusPhotoUrl) {
      setReadyStatusFile(null);
      setReadyStatusPreview(null);
      return;
    }

    let cancelled = false;
    setIsPreparingStatus(true);

    buildStatusLateralImageFile({
      vehicle: selectedVehicle,
      profile,
      photoUrl: preferredStatusPhotoUrl,
    })
      .then((built) => {
        if (cancelled) return;
        setReadyStatusFile(built.file);
        setReadyStatusPreview(built.dataUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setReadyStatusFile(null);
          setReadyStatusPreview(null);
        }
      })
      .finally(() => {
        if (!cancelled) setIsPreparingStatus(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedVehicle?.id, preferredStatusPhotoUrl, profile, selectedVehicle?.listingPrice]);

  const stepVehicle = (delta: -1 | 1) => {
    const list = filteredVehicles.length > 0 ? filteredVehicles : publishedVehicles;
    if (list.length <= 1 || !selectedVehicle) return;
    const idx = list.findIndex((v) => v.id === selectedVehicle.id);
    const nextIdx = ((idx === -1 ? 0 : idx) + delta + list.length) % list.length;
    setSelectedVehicleId(list[nextIdx].id);
  };

  const goToNextUnpostedVehicle = () => {
    const list = filteredVehicles.length > 0 ? filteredVehicles : publishedVehicles;
    if (list.length === 0 || !selectedVehicle) return;
    const currentIdx = list.findIndex((v) => v.id === selectedVehicle.id);
    // Look ahead for next vehicle not posted today
    for (let offset = 1; offset <= list.length; offset++) {
      const candidate = list[(Math.max(0, currentIdx) + offset) % list.length];
      if (!hasAnyPublishToday(publishLog[candidate.id])) {
        setSelectedVehicleId(candidate.id);
        return;
      }
    }
    stepVehicle(1);
  };

  const ensureHydratedVehicle = async (vehicle: Vehicle): Promise<Vehicle> => {
    if (
      onEnsureVehiclePhotos &&
      !vehicle.cloudGalleryLoaded &&
      (vehicle.hasCloudGallery || (vehicle.photos?.length ?? 0) <= 1)
    ) {
      try {
        const hydrated = await onEnsureVehiclePhotos(vehicle.id);
        if (hydrated && typeof hydrated === 'object' && 'id' in hydrated) {
          return hydrated as Vehicle;
        }
      } catch {
        // Fallback to existing vehicle object
      }
    }
    return vehicle;
  };

  const handleCopyText = async (text: string, key: 'caption' | 'link' | 'fb_title') => {
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2200);
    }
  };

  // ============================================================================
  // ACTION 1: WHATSAPP STATUS (0ms FIRST-TAP NATIVE SHARE WHEN PRE-WARMED!)
  // ============================================================================
  const handleQuickWhatsAppStatus = async () => {
    if (!selectedVehicle || busyAction) return;
    setFeedback(null);
    setPendingShare(null);
    const title = `${selectedVehicle.brand} ${selectedVehicle.model} ${selectedVehicle.year}`.trim();

    // Fast 0ms path: File is already pre-rendered in memory!
    if (readyStatusFile) {
      if (canUseNativeFileShare([readyStatusFile])) {
        const res = await shareFilesNatively([readyStatusFile]);
        if (res === 'shared') {
          onMarkPublished([selectedVehicle.id], 'status');
          setFeedback({
            tone: 'success',
            message: `✓ ${title} enviado! Escolha WhatsApp → Meu Status para concluir.`,
          });
          return;
        }
        if (res === 'cancelled') return;
        if (res === 'needs_tap') {
          setPendingShare({
            channel: 'status',
            title,
            files: [readyStatusFile],
            vehicleIds: [selectedVehicle.id],
          });
          return;
        }
      }

      // Desktop / unsupported share browser: instant download
      triggerBlobDownload(readyStatusFile, readyStatusFile.name);
      onMarkPublished([selectedVehicle.id], 'status');
      setFeedback({
        tone: 'success',
        message: `✓ Foto lateral de Status (${title}) baixada! Suba no WhatsApp Web ou celular.`,
      });
      return;
    }

    // Fallback if user tapped before background render completed
    setBusyAction('status');
    setActionProgress('Montando foto lateral...');
    try {
      const hydrated = await ensureHydratedVehicle(selectedVehicle);
      const url = preferredStatusPhotoUrl || pickLateralVehiclePhoto(hydrated)?.url || hydrated.imageUrl;
      const built = await buildStatusLateralImageFile({
        vehicle: hydrated,
        profile,
        photoUrl: url,
      });
      setReadyStatusFile(built.file);
      setReadyStatusPreview(built.dataUrl);

      if (canUseNativeFileShare([built.file])) {
        const res = await shareFilesNatively([built.file]);
        if (res === 'shared') {
          onMarkPublished([selectedVehicle.id], 'status');
          setFeedback({
            tone: 'success',
            message: `✓ ${title} enviado para o Status!`,
          });
          return;
        }
        if (res === 'cancelled') return;
        setPendingShare({
          channel: 'status',
          title,
          files: [built.file],
          vehicleIds: [selectedVehicle.id],
        });
        return;
      }

      triggerBlobDownload(built.file, built.file.name);
      onMarkPublished([selectedVehicle.id], 'status');
      setFeedback({
        tone: 'success',
        message: `✓ Foto lateral de Status (${title}) baixada!`,
      });
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Não foi possível montar a imagem de Status agora. Tente novamente.',
      });
    } finally {
      setBusyAction(null);
      setActionProgress(null);
    }
  };

  // ============================================================================
  // ACTION 2: INSTAGRAM (AUTO CAPTION + CAROUSEL/STORIES + DIRECT API OR SHARE)
  // ============================================================================
  const handleQuickInstagram = async () => {
    if (!selectedVehicle || busyAction) return;
    setBusyAction('instagram');
    setFeedback(null);
    setPendingShare(null);
    setActionProgress('Preparando fotos do Instagram...');

    try {
      const hydrated = await ensureHydratedVehicle(selectedVehicle);
      const photos = getPublicVehiclePhotos(hydrated);
      const coverUrl =
        manualPhotoUrl && photos.some((p) => p.url === manualPhotoUrl)
          ? manualPhotoUrl
          : photos[0]?.url || hydrated.imageUrl;

      const format: InstagramFormat = igQuickMode === 'stories' ? 'stories_1920' : 'carousel_1080';
      const mode: 'single' | 'carousel' =
        igQuickMode === 'single' || photos.length <= 1 ? 'single' : 'carousel';

      const adCopy = generateVehicleAdCopy(hydrated, profile, {
        channel: 'instagram',
        includeFinancingHook: true,
        includeCardDownPayment: true,
        includeZeroDownOption: false,
      });

      const built = await buildInstagramPostFiles({
        vehicle: hydrated,
        profile,
        coverPhotoUrl: coverUrl,
        format,
        mode,
        maxCarouselSlides: 10,
        onProgress: (done, total) => setActionProgress(`Montando arte ${done}/${total}...`),
      });

      // 1. If Meta Graph API is configured on server + session unlocked, publish automatically!
      if (igApiStatus?.configured && brokerSessionToken) {
        setActionProgress('Publicando direto no Instagram...');
        const published = await publishInstagramCarouselViaApi({
          files: built.files,
          caption: adCopy.body,
          brokerSessionToken,
          postType: format === 'stories_1920' ? 'story' : 'feed',
        });
        onMarkPublished([hydrated.id], 'instagram');
        setFeedback({
          tone: 'success',
          message: `✓ Publicado automaticamente no Instagram (${published.publishedCount} foto${published.publishedCount > 1 ? 's' : ''})!`,
          extraLinks: published.permalink
            ? [{ label: 'Ver publicação no Instagram', href: published.permalink }]
            : undefined,
        });
        return;
      }

      // 2. Mobile native share (if supported)
      if (canUseNativeFileShare(built.files)) {
        await copyTextSafely(adCopy.body);
        const res = await shareFilesNatively(built.files);
        if (res === 'shared') {
          onMarkPublished([hydrated.id], 'instagram');
          setFeedback({
            tone: 'success',
            message: `✓ Legenda copiada e ${built.files.length} foto(s) enviadas! No Instagram, basta colar a legenda.`,
          });
          return;
        }
        if (res === 'cancelled') return;
        // Gesture expired while building multi-slide canvas: show 0ms tap button!
        setPendingShare({
          channel: 'instagram',
          title: `${hydrated.brand} ${hydrated.model} ${hydrated.year}`,
          files: built.files,
          caption: adCopy.body,
          vehicleIds: [hydrated.id],
        });
        return;
      }

      // 3. Desktop: save organized folder/zip + copy caption + show direct Instagram / Meta links
      await copyTextSafely(adCopy.body);
      const pickedDir = await tryPickDesktopDirectory();
      if (pickedDir.cancelled) {
        setFeedback({
          tone: 'info',
          message: 'Download cancelado. A legenda já foi copiada para colar no Instagram.',
        });
        return;
      }
      const saved = await saveInstagramFilesToVehicleFolder({
        files: built.files,
        vehicle: hydrated,
        format,
        caption: adCopy.body,
        directoryHandle: pickedDir.handle,
      });
      onMarkPublished([hydrated.id], 'instagram');
      setFeedback({
        tone: 'success',
        message:
          saved.mode === 'directory'
            ? `✓ Pasta "${saved.folderName}" salva (${saved.fileCount} fotos) e legenda copiada! Agora abra o Instagram para postar.`
            : `✓ ${saved.fileCount} foto(s) salvas e legenda copiada! Clique abaixo para abrir o Instagram ou Meta Business Suite.`,
        extraLinks: [
          { label: 'Abrir Instagram', href: 'https://www.instagram.com/' },
          { label: 'Meta Business Suite', href: 'https://business.facebook.com/latest/composer' },
        ],
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível preparar a postagem do Instagram agora.',
      });
    } finally {
      setBusyAction(null);
      setActionProgress(null);
    }
  };

  // ============================================================================
  // ACTION 3: FACEBOOK MARKETPLACE / FEED (CLEAN PHOTOS + AUTO COPY + OPEN LINK)
  // ============================================================================
  const handleQuickFacebook = async () => {
    if (!selectedVehicle || busyAction) return;
    setBusyAction('facebook');
    setFeedback(null);
    setPendingShare(null);
    setActionProgress('Preparando fotos limpas...');

    try {
      const hydrated = await ensureHydratedVehicle(selectedVehicle);
      const adCopy = generateVehicleAdCopy(hydrated, profile, {
        channel: 'marketplace',
        includeFinancingHook: true,
        includeCardDownPayment: true,
        includeZeroDownOption: false,
        includeVehicleLink: false,
      });

      const files = await buildCleanMarketplacePhotoFiles({
        vehicle: hydrated,
        maxPhotos: 10,
      });

      if (files.length === 0) {
        setFeedback({
          tone: 'error',
          message: 'Este veículo não possui fotos carregadas para o Facebook.',
        });
        return;
      }

      await copyTextSafely(adCopy.body);

      if (canUseNativeFileShare(files)) {
        const res = await shareFilesNatively(files);
        if (res === 'shared') {
          onMarkPublished([hydrated.id], 'facebook');
          setFeedback({
            tone: 'success',
            message: `✓ Descrição copiada e ${files.length} fotos enviadas! Cole a descrição no Facebook.`,
            copyTitle: adCopy.title,
            extraLinks: [
              {
                label: 'Abrir Facebook Marketplace',
                href: 'https://www.facebook.com/marketplace/create/vehicle',
              },
            ],
          });
          return;
        }
        if (res === 'cancelled') return;
        setPendingShare({
          channel: 'facebook',
          title: `${hydrated.brand} ${hydrated.model} ${hydrated.year}`,
          files,
          caption: adCopy.body,
          copyTitle: adCopy.title,
          openUrl: 'https://www.facebook.com/marketplace/create/vehicle',
          openUrlLabel: 'Abrir Facebook Marketplace',
          vehicleIds: [hydrated.id],
        });
        return;
      }

      // Desktop flow
      const pickedDir = await tryPickDesktopDirectory();
      if (pickedDir.cancelled) {
        setFeedback({
          tone: 'info',
          message: 'Download cancelado. A descrição já está copiada.',
          copyTitle: adCopy.title,
        });
        return;
      }

      const fullPackText = `TÍTULO:\n${adCopy.title}\n\nDESCRIÇÃO:\n${adCopy.body}`;
      const saved = await saveInstagramFilesToVehicleFolder({
        files,
        vehicle: hydrated,
        format: 'marketplace',
        caption: fullPackText,
        captionFileName: 'anuncio-facebook.txt',
        directoryHandle: pickedDir.handle,
      });
      onMarkPublished([hydrated.id], 'facebook');
      setFeedback({
        tone: 'success',
        message:
          saved.mode === 'directory'
            ? `✓ Pasta "${saved.folderName}" salva (${saved.fileCount} fotos limpas) e descrição copiada! Abra o Marketplace abaixo.`
            : `✓ ${saved.fileCount} fotos limpas baixadas e descrição copiada! Abra o Marketplace abaixo e cole.`,
        copyTitle: adCopy.title,
        extraLinks: [
          {
            label: 'Abrir Facebook Marketplace',
            href: 'https://www.facebook.com/marketplace/create/vehicle',
          },
          {
            label: 'Meta Business Suite',
            href: 'https://business.facebook.com/latest/composer',
          },
        ],
      });
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Não foi possível preparar as fotos do Facebook agora. Tente novamente.',
      });
    } finally {
      setBusyAction(null);
      setActionProgress(null);
    }
  };

  // ============================================================================
  // ACTION 4: WHATSAPP GRUPOS / CLIENTE (DIRECT LINK TO AVOID POPUP BLOCKERS)
  // ============================================================================
  const handleMarkWhatsAppGroupClick = () => {
    if (!selectedVehicle) return;
    onMarkPublished([selectedVehicle.id], 'grupos');
    setFeedback({
      tone: 'success',
      message: `✓ WhatsApp aberto com texto e link de ${selectedVehicle.brand} ${selectedVehicle.model}!`,
    });
  };

  // ============================================================================
  // ACTION 5: 0ms SYNCHRONOUS NATIVE SHARE TRIGGER (WHEN GESTURE EXPIRED)
  // ============================================================================
  const handleTriggerPendingShare = async () => {
    if (!pendingShare) return;
    const current = pendingShare;
    const res = await shareFilesNatively(current.files);
    if (res === 'shared') {
      onMarkPublished(current.vehicleIds, current.channel);
      setPendingShare(null);
      setFeedback({
        tone: 'success',
        message:
          current.channel === 'status'
            ? `✓ ${current.title} enviado! Escolha WhatsApp → Meu Status.`
            : `✓ ${current.files.length} foto(s) enviadas! A legenda já está copiada para colar.`,
        copyTitle: current.copyTitle,
        extraLinks: current.openUrl
          ? [{ label: current.openUrlLabel || 'Abrir aplicativo', href: current.openUrl }]
          : undefined,
      });
    } else if (res === 'unsupported') {
      triggerBlobDownload(current.files[0], current.files[0].name);
      onMarkPublished(current.vehicleIds, current.channel);
      setPendingShare(null);
    }
  };

  // ============================================================================
  // BATCH ACTION: PREPARE NEXT N UNPOSTED VEHICLES FOR DIRECT STATUS UPLOAD
  // ============================================================================
  const handlePrepareBatchStatus = async (batchSize: number | 'all_zip') => {
    if (busyAction) return;
    setFeedback(null);
    setBatchReady(null);

    const pool = filteredVehicles.length > 0 ? filteredVehicles : publishedVehicles;
    const unpostedStatus = pool.filter((v) => !isPublishedToday(publishLog[v.id]?.status));
    const sourceList = unpostedStatus.length > 0 ? unpostedStatus : pool;

    if (sourceList.length === 0) {
      setFeedback({
        tone: 'info',
        message: 'Nenhum veículo disponível no filtro atual.',
      });
      return;
    }

    setBusyAction('batch');

    try {
      if (batchSize === 'all_zip') {
        setActionProgress(`Gerando pacote .zip (${sourceList.length} veículos)...`);
        const result = await buildBatchWhatsAppStatusZip({
          vehicles: sourceList,
          profile,
          onEnsureVehiclePhotos,
          onProgress: (done, total, currentTitle) => {
            setActionProgress(`Preparando ${done}/${total} · ${currentTitle}`);
          },
        });
        if (result.count === 0) {
          setFeedback({
            tone: 'error',
            message: 'Não foi possível gerar as imagens agora.',
          });
          return;
        }
        triggerBlobDownload(result.zipBlob, result.zipFileName);
        setFeedback({
          tone: 'success',
          message: `✓ Pacote .zip baixado com ${result.count} fotos laterais de Status!`,
        });
        return;
      }

      const slice = sourceList.slice(0, batchSize);
      setActionProgress(`Preparando lote de ${slice.length} fotos laterais...`);
      const result = await buildBatchWhatsAppStatusFiles({
        vehicles: slice,
        profile,
        onEnsureVehiclePhotos,
        onProgress: (done, total, currentTitle) => {
          setActionProgress(`Preparando ${done}/${total} · ${currentTitle}`);
        },
      });

      if (result.count === 0) {
        setFeedback({
          tone: 'error',
          message: 'Nenhuma foto pôde ser montada neste lote.',
        });
        return;
      }

      const previews = result.files.map((f) => URL.createObjectURL(f));
      setBatchReady({
        files: result.files,
        vehicleIds: result.vehicleIds,
        previews,
      });
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Não foi possível preparar o lote de Status agora.',
      });
    } finally {
      setBusyAction(null);
      setActionProgress(null);
    }
  };

  // Cleanup object URLs for batch previews
  useEffect(() => {
    return () => {
      batchReady?.previews.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [batchReady]);

  const handleSendPreparedBatchDirectly = async () => {
    if (!batchReady) return;
    if (canUseNativeFileShare(batchReady.files)) {
      const res = await shareFilesNatively(batchReady.files);
      if (res === 'shared') {
        onMarkPublished(batchReady.vehicleIds, 'status');
        const count = batchReady.files.length;
        setBatchReady(null);
        setFeedback({
          tone: 'success',
          message: `✓ ${count} fotos enviadas direto! Escolha WhatsApp → Meu Status para publicar todas juntas.`,
        });
        return;
      }
      if (res === 'cancelled') return;
    }

    // Desktop fallback: download each or zip
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    batchReady.files.forEach((f) => zip.file(f.name, f));
    const blob = await zip.generateAsync({ type: 'blob' });
    triggerBlobDownload(blob, `status-lote-${batchReady.files.length}-veiculos.zip`);
    onMarkPublished(batchReady.vehicleIds, 'status');
    const count = batchReady.files.length;
    setBatchReady(null);
    setFeedback({
      tone: 'success',
      message: `✓ Lote com ${count} fotos baixado em .zip e marcado como postado hoje!`,
    });
  };

  if (!selectedVehicle) {
    return (
      <div className="bg-[#121215] border border-zinc-800 rounded-xl p-10 text-center space-y-2">
        <p className="text-sm font-semibold text-white">Nenhum veículo disponível para publicar</p>
        <p className="text-xs text-zinc-400">
          Cadastre ou aprove veículos na aba Estoque para liberar a publicação rápida.
        </p>
      </div>
    );
  }

  const listingPrice = calculateListingPrice(selectedVehicle);
  const activeRecord = publishLog[selectedVehicle.id];
  const postedStatusToday = isPublishedToday(activeRecord?.status);
  const postedIgToday = isPublishedToday(activeRecord?.instagram);
  const postedFbToday = isPublishedToday(activeRecord?.facebook);
  const postedGroupToday = isPublishedToday(activeRecord?.grupos);

  const visibleQueueList = showAllQueueItems ? filteredVehicles : filteredVehicles.slice(0, 12);
  const unpostedStatusCount = publishedVehicles.filter(
    (v) => !isPublishedToday(publishLog[v.id]?.status)
  ).length;

  return (
    <div className="space-y-5">
      {/* Top Bar: Daily Progress + Fast Batch Status Upload */}
      <div className="bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-bold text-white">
                Publicação Rápida
              </h2>
              {onBackToInventory && (
                <button
                  type="button"
                  onClick={onBackToInventory}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Estoque
                </button>
              )}
            </div>
            <p className="text-xs text-zinc-400 font-mono tabular-nums">
              {dailyStats.total} veículos · Hoje: {dailyStats.statusCount} Status · {dailyStats.igCount} Instagram · {dailyStats.fbCount} Facebook
            </p>
          </div>

          {/* Batch Status Action Strip */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={Boolean(busyAction) || publishedVehicles.length === 0}
              onClick={() => handlePrepareBatchStatus(5)}
              title="Prepara as próximas 5 fotos laterais ainda não postadas hoje para enviar direto de uma vez no WhatsApp Status"
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {busyAction === 'batch' ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Layers className="w-4 h-4 shrink-0" />
              )}
              Subir 5 Status juntos
            </button>
            <button
              type="button"
              disabled={Boolean(busyAction) || publishedVehicles.length === 0}
              onClick={() => handlePrepareBatchStatus(10)}
              title="Prepara as próximas 10 fotos laterais para enviar juntas no WhatsApp Status"
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-emerald-200 bg-emerald-950/70 hover:bg-emerald-900/70 border border-emerald-700/80 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Subir 10 juntos
            </button>
            <button
              type="button"
              disabled={Boolean(busyAction) || publishedVehicles.length === 0}
              onClick={() => handlePrepareBatchStatus('all_zip')}
              title="Baixar um único arquivo .zip com 1 foto lateral de cada veículo"
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              Baixar lote (.zip · {unpostedStatusCount > 0 ? unpostedStatusCount : dailyStats.total})
            </button>
          </div>
        </div>

        {/* Live Batch Progress */}
        {busyAction === 'batch' && actionProgress && (
          <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-400 shrink-0" />
            <span className="truncate">{actionProgress}</span>
          </div>
        )}

        {/* Prepared Batch Ready to Send in 1 Synchronous Tap (0ms) */}
        {batchReady && (
          <div className="p-4 rounded-xl bg-emerald-950/50 border border-emerald-700/80 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-white">
                  {batchReady.files.length} fotos laterais de Status prontas!
                </p>
                <p className="text-xs text-emerald-200 mt-0.5">
                  Toque no botão abaixo para enviar todas juntas para o WhatsApp Status sem precisar descompactar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBatchReady(null)}
                aria-label="Fechar lote pronto"
                className="p-1.5 text-emerald-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {batchReady.previews.map((src, idx) => (
                <div
                  key={`${src}-${idx}`}
                  className="w-14 aspect-[9/16] rounded-md overflow-hidden border border-emerald-700/70 bg-black shrink-0"
                >
                  <img
                    src={src}
                    alt={`Status ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSendPreparedBatchDirectly}
                className="min-h-[46px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                {canUseNativeFileShare(batchReady.files)
                  ? `Abrir WhatsApp e postar ${batchReady.files.length} Status agora`
                  : `Baixar as ${batchReady.files.length} fotos (.zip)`}
              </button>
            </div>
          </div>
        )}

        {/* Queue Filters */}
        <div className="pt-3 border-t border-zinc-800 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 bg-zinc-900 border border-zinc-800 rounded-lg">
              {(
                [
                  { id: 'pending', label: `Falta postar (${dailyStats.pendingCount})` },
                  { id: 'all', label: `Todos (${dailyStats.total})` },
                  { id: 'posted', label: `Postados hoje (${dailyStats.anyCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setQueueFilter(tab.id)}
                  className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    queueFilter === tab.id
                      ? 'bg-zinc-700 text-white'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center p-1 bg-zinc-900 border border-zinc-800 rounded-lg">
              {(
                [
                  { id: 'all', label: 'Tudo' },
                  { id: 'cars', label: 'Carros' },
                  { id: 'motos', label: 'Motos' },
                ] as const
              ).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setKindFilter(k.id)}
                  className={`min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    kindFilter === k.id
                      ? 'bg-zinc-700 text-white'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {k.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar modelo ou ano..."
              className="w-full min-h-[38px] pl-8 pr-8 py-1.5 text-xs bg-zinc-900 border border-zinc-800 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpar busca"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Focused Vehicle Posting Card */}
      <div
        ref={cardTopRef}
        className="bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-6 space-y-5"
      >
        {/* Vehicle Header + Prev/Next Navigation */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-800">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400">
              <span className="font-mono tabular-nums text-zinc-200 font-semibold">
                {selectedVehicle.year}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatMileage(selectedVehicle.mileage)}</span>
              <span aria-hidden="true">·</span>
              <span>{selectedVehicle.transmission}</span>
              <span aria-hidden="true">·</span>
              <span>{selectedVehicle.fuel}</span>
              {selectedVehicle.color && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{selectedVehicle.color}</span>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h3 className="font-display text-xl sm:text-2xl font-bold text-white leading-tight">
                {selectedVehicle.brand} {selectedVehicle.model}
              </h3>
              <span className="font-mono tabular-nums text-lg sm:text-xl font-bold text-emerald-400">
                {formatListingPrice(listingPrice)}
              </span>
            </div>
            {selectedVehicle.version && (
              <p className="text-xs text-zinc-400 truncate">{selectedVehicle.version}</p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => stepVehicle(-1)}
              className="min-h-[42px] inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              Anterior
            </button>
            <span className="font-mono tabular-nums text-xs text-zinc-400 px-2">
              {currentIndexInQueue >= 0 ? currentIndexInQueue + 1 : 1}/
              {Math.max(1, filteredVehicles.length)}
            </span>
            <button
              type="button"
              onClick={() => stepVehicle(1)}
              className="min-h-[42px] inline-flex items-center gap-1 px-3.5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors cursor-pointer"
            >
              Próximo
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 2-Column Content: Ready Lateral Preview + 1-Tap Channel Buttons */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Ready Status Art Preview + Photo Strip */}
          <div className="lg:col-span-5 space-y-3">
            <div className="relative w-full max-w-[240px] mx-auto aspect-[9/16] rounded-xl overflow-hidden bg-slate-950 border border-zinc-800">
              {readyStatusPreview ? (
                <img
                  src={readyStatusPreview}
                  alt={`Prévia Status ${selectedVehicle.brand} ${selectedVehicle.model}`}
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-zinc-400 text-xs px-4 text-center">
                  <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
                  <span>Preparando foto lateral...</span>
                </div>
              )}

              {isPreparingStatus && readyStatusPreview && (
                <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
                </div>
              )}
            </div>

            {publicPhotos.length > 1 && (
              <div className="space-y-1.5">
                <p className="text-[11px] text-zinc-400 text-center">
                  Foto lateral escolhida automaticamente · toque para trocar ({publicPhotos.length} fotos)
                </p>
                <div className="grid grid-cols-5 gap-1.5 max-w-[320px] mx-auto">
                  {publicPhotos.slice(0, 10).map((photo, idx) => {
                    const isSelected = photo.url === preferredStatusPhotoUrl;
                    return (
                      <button
                        key={`${photo.url}-${idx}`}
                        type="button"
                        onClick={() => setManualPhotoUrl(photo.url)}
                        title={photo.label}
                        className={`aspect-[4/3] rounded-md overflow-hidden border-2 bg-black transition-all cursor-pointer ${
                          isSelected
                            ? 'border-emerald-500 ring-1 ring-emerald-400'
                            : 'border-zinc-800 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={photo.url}
                          alt={photo.label}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right: 4 Big One-Tap Publish Buttons */}
          <div className="lg:col-span-7 space-y-4">
            {/* Posted-today quick checklist (clickable to toggle) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <span className="text-xs font-semibold text-zinc-300">
                Toque no canal para postar agora:
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'status', label: 'Status', done: postedStatusToday },
                    { id: 'instagram', label: 'Insta', done: postedIgToday },
                    { id: 'facebook', label: 'Face', done: postedFbToday },
                    { id: 'grupos', label: 'Grupos', done: postedGroupToday },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onTogglePublished(selectedVehicle.id, item.id)}
                    title={item.done ? 'Postado hoje (toque para desmarcar)' : 'Marcar como postado hoje'}
                    className={`px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer inline-flex items-center gap-1 ${
                      item.done
                        ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    {item.done && <Check className="w-3 h-3" />}
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Instant 0ms Pending Share Banner (if mobile gesture expired while rendering multi-photo slides) */}
            {pendingShare && (
              <div className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-600 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-white">
                      {pendingShare.files.length} foto{pendingShare.files.length > 1 ? 's' : ''} pronta{pendingShare.files.length > 1 ? 's' : ''}!
                    </p>
                    <p className="text-xs text-emerald-200 mt-0.5">
                      {pendingShare.caption
                        ? 'A legenda já foi copiada. Toque abaixo para abrir o app agora.'
                        : 'Toque abaixo para abrir o WhatsApp direto sem baixar.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingShare(null)}
                    aria-label="Fechar"
                    className="p-1 text-emerald-300 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTriggerPendingShare}
                    className="min-h-[46px] flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl cursor-pointer"
                  >
                    <Send className="w-4 h-4 shrink-0" />
                    Abrir app e postar agora
                  </button>
                  {pendingShare.copyTitle && (
                    <button
                      type="button"
                      onClick={() => handleCopyText(pendingShare.copyTitle!, 'fb_title')}
                      className="min-h-[46px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-zinc-100 bg-zinc-900 border border-zinc-700 hover:bg-zinc-800 rounded-xl cursor-pointer"
                    >
                      {copiedKey === 'fb_title' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      {copiedKey === 'fb_title' ? 'Título copiado!' : 'Copiar título'}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* 1. WHATSAPP STATUS */}
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={handleQuickWhatsAppStatus}
              className="w-full min-h-[56px] flex items-center justify-between gap-3 px-4 py-3 text-left bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                {busyAction === 'status' ? (
                  <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                ) : (
                  <MessageCircle className="w-5 h-5 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-bold leading-tight">
                    1. WhatsApp Status (1 toque)
                  </p>
                  <p className="text-[11px] text-emerald-100 truncate mt-0.5">
                    Foto lateral pronta com ano, km, valor e seu WhatsApp
                  </p>
                </div>
              </div>
              <span className="text-xs font-bold shrink-0">
                {postedStatusToday ? 'Postado ✓' : readyStatusFile ? 'Enviar ›' : 'Preparando...'}
              </span>
            </button>

            {/* 2. INSTAGRAM */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 space-y-2.5">
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={handleQuickInstagram}
                className="w-full min-h-[52px] flex items-center justify-between gap-3 px-4 py-3 text-left bg-gradient-to-r from-pink-600 via-rose-600 to-amber-500 hover:from-pink-500 hover:via-rose-500 hover:to-amber-400 disabled:opacity-60 text-white rounded-xl transition-all cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {busyAction === 'instagram' ? (
                    <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                  ) : (
                    <Instagram className="w-5 h-5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-bold leading-tight">
                      2. Instagram {igApiStatus?.configured ? '(Direto)' : '(Fotos + Legenda)'}
                    </p>
                    <p className="text-[11px] text-pink-100 truncate mt-0.5">
                      {busyAction === 'instagram' && actionProgress
                        ? actionProgress
                        : 'Copia a legenda pronta e envia as artes do veículo'}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-bold shrink-0">
                  {postedIgToday ? 'Postado ✓' : 'Postar ›'}
                </span>
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <span className="text-[11px] text-zinc-400">Formato:</span>
                <div className="inline-flex items-center gap-1">
                  {(
                    [
                      { id: 'carousel', label: `Carrossel (${Math.min(10, publicPhotos.length)})` },
                      { id: 'stories', label: 'Stories' },
                      { id: 'single', label: '1 Foto' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setIgQuickMode(opt.id)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                        igQuickMode === opt.id
                          ? 'bg-zinc-700 text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 3. FACEBOOK MARKETPLACE & FEED */}
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={handleQuickFacebook}
              className="w-full min-h-[56px] flex items-center justify-between gap-3 px-4 py-3 text-left bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white rounded-xl transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                {busyAction === 'facebook' ? (
                  <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                ) : (
                  <Store className="w-5 h-5 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-bold leading-tight">
                    3. Facebook Marketplace e Feed
                  </p>
                  <p className="text-[11px] text-blue-100 truncate mt-0.5">
                    {busyAction === 'facebook' && actionProgress
                      ? actionProgress
                      : 'Separa as fotos limpas + copia a descrição pronta'}
                  </p>
                </div>
              </div>
              <span className="text-xs font-bold shrink-0">
                {postedFbToday ? 'Postado ✓' : 'Postar ›'}
              </span>
            </button>

            {/* 4. WHATSAPP GRUPOS / CLIENTE */}
            <a
              href={buildWhatsAppShareHref(buildVehicleShareMessage(selectedVehicle, profile))}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleMarkWhatsAppGroupClick}
              className="w-full min-h-[52px] flex items-center justify-between gap-3 px-4 py-3 text-left bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 rounded-xl transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Send className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-bold leading-tight">
                    4. Enviar em Grupos / Chat do WhatsApp
                  </p>
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                    Abre o WhatsApp com mensagem curta e link direto deste carro
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-emerald-400 shrink-0">
                {postedGroupToday ? 'Enviado ✓' : 'Abrir ›'}
              </span>
            </a>

            {/* Feedback Notice */}
            {feedback && (
              <div
                className={`p-3.5 rounded-xl text-xs leading-relaxed border space-y-2.5 ${
                  feedback.tone === 'success'
                    ? 'bg-emerald-950/50 border-emerald-800/80 text-emerald-100'
                    : feedback.tone === 'error'
                      ? 'bg-red-950/60 border-red-800/80 text-red-200'
                      : 'bg-blue-950/50 border-blue-800/80 text-blue-100'
                }`}
              >
                <p>{feedback.message}</p>
                {(feedback.copyTitle || (feedback.extraLinks && feedback.extraLinks.length > 0)) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {feedback.copyTitle && (
                      <button
                        type="button"
                        onClick={() => handleCopyText(feedback.copyTitle!, 'fb_title')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg cursor-pointer"
                      >
                        {copiedKey === 'fb_title' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedKey === 'fb_title' ? 'Título copiado!' : 'Copiar título'}
                      </button>
                    )}
                    {feedback.extraLinks?.map((link) => (
                      <a
                        key={link.href}
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors"
                      >
                        {link.label}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Bottom Utility Bar */}
            <div className="pt-2 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const text = generateVehicleAdCopy(selectedVehicle, profile, {
                      channel: 'instagram',
                      includeFinancingHook: true,
                      includeCardDownPayment: true,
                      includeZeroDownOption: false,
                    }).body;
                    void handleCopyText(text, 'caption');
                  }}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
                >
                  {copiedKey === 'caption' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedKey === 'caption' ? 'Legenda copiada!' : 'Copiar legenda'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleCopyText(buildVehicleShareUrl(selectedVehicle.id), 'link')
                  }
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
                >
                  {copiedKey === 'link' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5 text-blue-400" />
                  )}
                  {copiedKey === 'link' ? 'Link copiado!' : 'Copiar link'}
                </button>

                <button
                  type="button"
                  onClick={() => onOpenAdvancedStudio(selectedVehicle.id, 'instagram')}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-zinc-400 hover:text-white bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Editar texto / PDF
                </button>
              </div>

              <button
                type="button"
                onClick={goToNextUnpostedVehicle}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg transition-colors cursor-pointer"
              >
                Próximo sem postar
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Fast Visual Queue Strip (Jump to any vehicle in 1 tap) */}
      <div className="bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-zinc-300">
            Fila de veículos ({filteredVehicles.length}) · toque em qualquer um para postar
          </p>
          {filteredVehicles.length > 12 && (
            <button
              type="button"
              onClick={() => setShowAllQueueItems((prev) => !prev)}
              className="text-xs font-semibold text-blue-400 hover:text-blue-300 cursor-pointer"
            >
              {showAllQueueItems ? 'Mostrar menos' : `Ver todos (${filteredVehicles.length})`}
            </button>
          )}
        </div>

        {filteredVehicles.length === 0 ? (
          <p className="text-xs text-zinc-400 py-4 text-center">
            {queueFilter === 'pending'
              ? 'Parabéns! Todos os veículos deste filtro já foram postados hoje.'
              : 'Nenhum veículo encontrado com esse filtro.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {visibleQueueList.map((v) => {
              const isSelected = v.id === selectedVehicle.id;
              const rec = publishLog[v.id];
              const doneParts: string[] = [];
              if (isPublishedToday(rec?.status)) doneParts.push('Status');
              if (isPublishedToday(rec?.instagram)) doneParts.push('Insta');
              if (isPublishedToday(rec?.facebook)) doneParts.push('Face');
              if (isPublishedToday(rec?.grupos)) doneParts.push('Grupos');

              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    setSelectedVehicleId(v.id);
                    cardTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                  }}
                  className={`flex items-center gap-3 p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-zinc-900 border-blue-500'
                      : 'bg-[#0E0E11] border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <div className="w-16 h-12 rounded-md overflow-hidden bg-black shrink-0">
                    <VehicleImage
                      src={v.photos?.[0]?.dataUrl || v.imageUrl}
                      alt={`${v.brand} ${v.model}`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white truncate">
                      {v.brand} {v.model} {v.year}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-zinc-300">
                      {formatListingPrice(calculateListingPrice(v))}
                    </p>
                    <p
                      className={`text-[10px] truncate mt-0.5 ${
                        doneParts.length > 0 ? 'text-emerald-400 font-medium' : 'text-zinc-500'
                      }`}
                    >
                      {doneParts.length > 0 ? `Hoje: ${doneParts.join(' · ')}` : 'Falta postar'}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
