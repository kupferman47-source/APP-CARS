import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Images,
  Instagram,
  Link2,
  Loader2,
  MessageCircle,
  RotateCcw,
  Search,
  Send,
  Store,
} from 'lucide-react';
import type { BrokerProfile, Vehicle } from '../types';
import {
  buildVehicleShareMessage,
  buildVehicleShareUrl,
  buildWhatsAppShareHref,
  calculateCommissionAmount,
  calculateListingPrice,
  calculateOwnerNetPrice,
  copyTextSafely,
  formatBRL,
  formatListingPrice,
  formatMileage,
  generateVehicleAdCopy,
  inferVehicleCompleteness,
  type AdChannel,
} from '../utils/formatters';
import {
  buildCleanMarketplacePhotoFiles,
  buildInstagramPostFiles,
  buildStatusLateralImageFile,
  fetchInstagramApiStatus,
  getPublicVehiclePhotos,
  pickLateralVehiclePhoto,
  publishInstagramCarouselViaApi,
  saveInstagramFilesToVehicleFolder,
  shareOrDownloadInstagramFiles,
  triggerBlobDownload,
  tryPickDesktopDirectory,
  type InstagramApiStatus,
  type InstagramFormat,
} from '../utils/instagramPost';
import { buildVehicleCatalogPdf } from '../utils/catalogPdf';
import { CatalogPdfPreviewModal } from './CatalogPdfPreviewModal';

interface BrokerAdStudioProps {
  vehicles: Vehicle[];
  profile: BrokerProfile;
  initialVehicleId?: string | null;
  initialChannel?: AdChannel | null;
  brokerSessionToken?: string | null;
  onEnsureVehiclePhotos?: (vehicleId: string) => void | Promise<unknown>;
  onUpdateCatalogPhotos?: (vehicleId: string, slotIds: string[], locked: boolean) => void;
  onBackToInventory?: () => void;
}

const CHANNELS: { id: AdChannel; label: string; tip: string }[] = [
  {
    id: 'instagram',
    label: 'Instagram (Feed + Stories)',
    tip: 'Escolha entre Carrossel 1080×1080 ou Stories 1080×1920. Use "Subir direto para o Instagram" para publicar ou abrir no app, ou "Baixar todas as imagens" para salvar todos os slides.',
  },
  {
    id: 'marketplace',
    label: 'Facebook Marketplace',
    tip: 'Texto limpo (Completo/Básico + 2 a 3 destaques). Baixe as fotos limpas, copie título/texto em 1 clique e use Anterior/Próximo para avançar nos 100+ veículos.',
  },
  {
    id: 'whatsapp_grupo',
    label: 'Grupos de WhatsApp',
    tip: 'Envie apenas 1 foto principal nítida junto com este texto curto para não poluir o grupo.',
  },
  {
    id: 'whatsapp_status',
    label: 'WhatsApp Status',
    tip: 'Poste em sequência de 3 telas: foto externa, vídeo rápido do interior e tela final convidando para consulta de aprovação no CPF.',
  },
];

export function BrokerAdStudio({
  vehicles,
  profile,
  initialVehicleId,
  initialChannel,
  brokerSessionToken,
  onEnsureVehiclePhotos,
  onUpdateCatalogPhotos,
  onBackToInventory,
}: BrokerAdStudioProps) {
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(
    initialVehicleId || vehicles[0]?.id || ''
  );
  const [vehicleSearch, setVehicleSearch] = useState('');
  const [channel, setChannel] = useState<AdChannel>(initialChannel || 'instagram');
  const [includeFinancingHook, setIncludeFinancingHook] = useState(true);
  const [includeCardDownPayment, setIncludeCardDownPayment] = useState(true);
  const [includeZeroDownOption, setIncludeZeroDownOption] = useState(false);
  const [completenessMode, setCompletenessMode] = useState<'auto' | 'completo' | 'basico'>('auto');
  const [includeVehicleLink, setIncludeVehicleLink] = useState<boolean>(
    (initialChannel || 'instagram') === 'whatsapp_grupo'
  );
  const userToggledLinkRef = useRef(false);
  const [isDownloadingMarketplace, setIsDownloadingMarketplace] = useState(false);
  const [marketplaceFeedback, setMarketplaceFeedback] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{ done: number; total: number } | null>(null);
  const [pdfFeedback, setPdfFeedback] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);
  const [catalogPreviewOpen, setCatalogPreviewOpen] = useState(false);
  const [customText, setCustomText] = useState('');
  const [copiedField, setCopiedField] = useState<'title' | 'body' | 'link' | null>(null);

  // Instagram Art Versions (Carrossel 1080x1080 & Stories 1080x1920)
  const [igFormat, setIgFormat] = useState<InstagramFormat>('carousel_1080');
  const [igMode, setIgMode] = useState<'single' | 'carousel'>(() => {
    const startVehicle = vehicles.find((v) => v.id === (initialVehicleId || vehicles[0]?.id)) ?? vehicles[0];
    return startVehicle && getPublicVehiclePhotos(startVehicle).length > 1 ? 'carousel' : 'single';
  });
  const userPickedIgModeForIdRef = useRef<string | null>(null);
  const [selectedCoverUrl, setSelectedCoverUrl] = useState<string>('');
  const [igPreviewUrl, setIgPreviewUrl] = useState<string | null>(null);
  const [igReadyFiles, setIgReadyFiles] = useState<File[]>([]);
  const [isBuildingIg, setIsBuildingIg] = useState(false);
  const [buildProgress, setBuildProgress] = useState<{ done: number; total: number } | null>(null);
  const [isSharingIg, setIsSharingIg] = useState(false);
  const [isDownloadingAll, setIsDownloadingAll] = useState(false);
  const [isPublishingApi, setIsPublishingApi] = useState(false);
  const [igApiStatus, setIgApiStatus] = useState<InstagramApiStatus | null>(null);
  const [showMetaGuide, setShowMetaGuide] = useState(false);
  const [igFeedback, setIgFeedback] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
    showWebLinks?: boolean;
    publishedPermalink?: string | null;
  } | null>(null);

  // Single 1080x1920 Lateral Status Card (WhatsApp Status & Instagram Stories)
  const [statusPhotoUrl, setStatusPhotoUrl] = useState<string>('');
  const userPickedStatusPhotoForIdRef = useRef<string | null>(null);
  const [statusPreviewUrl, setStatusPreviewUrl] = useState<string | null>(null);
  const [statusReadyFile, setStatusReadyFile] = useState<File | null>(null);
  const [isBuildingStatus, setIsBuildingStatus] = useState(false);
  const [isSharingStatus, setIsSharingStatus] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (channel !== 'instagram') return;
    let active = true;
    fetchInstagramApiStatus().then((status) => {
      if (active) setIgApiStatus(status);
    });
    return () => {
      active = false;
    };
  }, [channel]);

  useEffect(() => {
    if (initialVehicleId && vehicles.some((v) => v.id === initialVehicleId)) {
      setSelectedVehicleId(initialVehicleId);
    }
  }, [initialVehicleId, vehicles]);

  useEffect(() => {
    if (initialChannel) {
      setChannel(initialChannel);
      if (!userToggledLinkRef.current) {
        setIncludeVehicleLink(initialChannel === 'whatsapp_grupo');
      }
    }
  }, [initialChannel]);

  const filteredVehicles = useMemo(() => {
    const q = vehicleSearch
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (!q) return vehicles;
    return vehicles.filter((v) => {
      const hay = `${v.brand} ${v.model} ${v.version} ${v.year} ${v.color}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return hay.includes(q);
    });
  }, [vehicles, vehicleSearch]);

  const selectedVehicle =
    vehicles.find((v) => v.id === selectedVehicleId) ?? filteredVehicles[0] ?? vehicles[0] ?? null;

  const currentFilteredIndex = selectedVehicle
    ? filteredVehicles.findIndex((v) => v.id === selectedVehicle.id)
    : -1;

  const stepVehicle = (delta: -1 | 1) => {
    const list = filteredVehicles.length > 0 ? filteredVehicles : vehicles;
    if (list.length <= 1 || !selectedVehicle) return;
    const idx = list.findIndex((v) => v.id === selectedVehicle.id);
    const baseIdx = idx === -1 ? 0 : idx;
    const nextIdx = (baseIdx + delta + list.length) % list.length;
    setSelectedVehicleId(list[nextIdx].id);
  };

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
    selectedVehicle?.hasCloudGallery,
    selectedVehicle?.cloudGalleryLoaded,
    selectedVehicle?.photos?.length,
    onEnsureVehiclePhotos,
  ]);

  const publicPhotos = useMemo(
    () => (selectedVehicle ? getPublicVehiclePhotos(selectedVehicle) : []),
    [selectedVehicle]
  );

  // Reset feedback & default to all photos (carousel) when switching vehicle
  useEffect(() => {
    setIgFeedback(null);
    setMarketplaceFeedback(null);
    setCompletenessMode('auto');
    userPickedIgModeForIdRef.current = null;
    const firstPhoto = publicPhotos[0]?.url || selectedVehicle?.imageUrl || '';
    setSelectedCoverUrl(firstPhoto);
    setIgMode(publicPhotos.length > 1 ? 'carousel' : 'single');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedVehicle?.id]);

  // Automatically upgrade to carousel when cloud gallery finishes hydrating multi-photo vehicles
  useEffect(() => {
    if (!selectedVehicle) return;
    if (userPickedIgModeForIdRef.current === selectedVehicle.id) return;
    if (publicPhotos.length > 1 && igMode !== 'carousel') {
      setIgMode('carousel');
    } else if (publicPhotos.length <= 1 && !selectedVehicle.hasCloudGallery && igMode !== 'single') {
      setIgMode('single');
    }
  }, [selectedVehicle, publicPhotos.length, igMode]);

  useEffect(() => {
    if (publicPhotos.length === 0) return;
    if (!selectedCoverUrl || !publicPhotos.some((p) => p.url === selectedCoverUrl)) {
      setSelectedCoverUrl(publicPhotos[0].url);
    }
  }, [publicPhotos, selectedCoverUrl]);

  const activeCoverUrl = selectedCoverUrl || publicPhotos[0]?.url || selectedVehicle?.imageUrl || '';
  const carouselSlideCount = Math.min(10, Math.max(1, publicPhotos.length));
  const formatDimensionsLabel = igFormat === 'stories_1920' ? '1080×1920' : '1080×1080';
  const formatNameLabel = igFormat === 'stories_1920' ? 'Stories' : 'Carrossel';

  useEffect(() => {
    if (!selectedVehicle) return;
    setStatusFeedback(null);
    userPickedStatusPhotoForIdRef.current = null;
    const lateral = pickLateralVehiclePhoto(selectedVehicle);
    setStatusPhotoUrl(lateral?.url || selectedVehicle.imageUrl || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedVehicle?.id]);

  useEffect(() => {
    if (!selectedVehicle) return;
    if (userPickedStatusPhotoForIdRef.current === selectedVehicle.id) return;
    const lateral = pickLateralVehiclePhoto(selectedVehicle);
    if (lateral?.url && lateral.url !== statusPhotoUrl) {
      setStatusPhotoUrl(lateral.url);
    }
  }, [selectedVehicle, publicPhotos.length, statusPhotoUrl]);

  const activeStatusPhotoUrl =
    statusPhotoUrl ||
    (selectedVehicle ? pickLateralVehiclePhoto(selectedVehicle)?.url : '') ||
    activeCoverUrl;

  // Pre-build single 1080x1920 Status image for instant 1-tap share on WhatsApp Status / Instagram Stories
  useEffect(() => {
    if (!selectedVehicle || !activeStatusPhotoUrl) return;
    if (channel !== 'whatsapp_status' && channel !== 'instagram') return;

    let cancelled = false;
    setIsBuildingStatus(true);

    buildStatusLateralImageFile({
      vehicle: selectedVehicle,
      profile,
      photoUrl: activeStatusPhotoUrl,
    })
      .then(({ file, dataUrl }) => {
        if (cancelled) return;
        setStatusReadyFile(file);
        setStatusPreviewUrl(dataUrl);
      })
      .catch(() => {
        if (cancelled) return;
        setStatusReadyFile(null);
      })
      .finally(() => {
        if (!cancelled) setIsBuildingStatus(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    selectedVehicle,
    activeStatusPhotoUrl,
    channel,
    profile.brandName,
    profile.whatsappNumber,
    profile.city,
  ]);

  // Pre-build Instagram JPEG File(s) & preview so 1-click native share runs synchronously inside tap gesture
  useEffect(() => {
    if (!selectedVehicle || !activeCoverUrl || channel !== 'instagram') return;

    let cancelled = false;
    setIsBuildingIg(true);
    setBuildProgress(null);

    buildInstagramPostFiles({
      vehicle: selectedVehicle,
      profile,
      coverPhotoUrl: activeCoverUrl,
      mode: igMode,
      format: igFormat,
      maxCarouselSlides: 10,
      onProgress: (done, total) => {
        if (!cancelled) setBuildProgress({ done, total });
      },
    })
      .then(({ files, coverDataUrl }) => {
        if (cancelled) return;
        setIgReadyFiles(files);
        setIgPreviewUrl(coverDataUrl);
      })
      .catch(() => {
        if (cancelled) return;
        setIgReadyFiles([]);
      })
      .finally(() => {
        if (!cancelled) {
          setIsBuildingIg(false);
          setBuildProgress(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    selectedVehicle,
    activeCoverUrl,
    igMode,
    igFormat,
    channel,
    profile.brandName,
    profile.whatsappNumber,
    profile.city,
  ]);

  const generated = selectedVehicle
    ? generateVehicleAdCopy(selectedVehicle, profile, {
        channel,
        includeFinancingHook,
        includeCardDownPayment,
        includeZeroDownOption,
        completeness: completenessMode,
        includeVehicleLink,
      })
    : { title: '', body: '' };

  useEffect(() => {
    setCustomText(generated.body);
  }, [
    selectedVehicle?.id,
    channel,
    includeFinancingHook,
    includeCardDownPayment,
    includeZeroDownOption,
    completenessMode,
    includeVehicleLink,
    profile.brandName,
    profile.brokerName,
    profile.whatsappNumber,
    profile.partnerBanks,
    generated.body,
  ]);

  const handleCopy = async (text: string, field: 'title' | 'body' | 'link') => {
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedField(field);
      setTimeout(() => setCopiedField((curr) => (curr === field ? null : curr)), 2200);
    }
  };

  const handleSendToInstagram = async () => {
    if (!selectedVehicle) return;
    setIsSharingIg(true);
    setIgFeedback(null);

    try {
      let effectiveVehicle = selectedVehicle;
      if (
        onEnsureVehiclePhotos &&
        !effectiveVehicle.cloudGalleryLoaded &&
        (effectiveVehicle.hasCloudGallery || (effectiveVehicle.photos?.length ?? 0) <= 1)
      ) {
        const hydrated = await onEnsureVehiclePhotos(effectiveVehicle.id);
        if (hydrated && typeof hydrated === 'object' && 'id' in hydrated) {
          effectiveVehicle = hydrated as Vehicle;
        }
      }

      const effectivePhotos = getPublicVehiclePhotos(effectiveVehicle);
      const userExplicitSingle =
        userPickedIgModeForIdRef.current === effectiveVehicle.id && igMode === 'single';
      const targetMode: 'single' | 'carousel' =
        !userExplicitSingle && effectivePhotos.length > 1 ? 'carousel' : igMode;
      const effectiveCover =
        effectivePhotos.some((p) => p.url === activeCoverUrl)
          ? activeCoverUrl
          : effectivePhotos[0]?.url || effectiveVehicle.imageUrl || activeCoverUrl;

      let files = igReadyFiles;
      const needsRebuild =
        files.length === 0 ||
        (targetMode === 'carousel' && effectivePhotos.length > 1 && files.length <= 1);

      if (needsRebuild) {
        if (targetMode !== igMode) {
          setIgMode(targetMode);
        }
        const built = await buildInstagramPostFiles({
          vehicle: effectiveVehicle,
          profile,
          coverPhotoUrl: effectiveCover,
          mode: targetMode,
          format: igFormat,
          maxCarouselSlides: 10,
          onProgress: (done, total) => setBuildProgress({ done, total }),
        });
        files = built.files;
        setIgReadyFiles(built.files);
        setIgPreviewUrl(built.coverDataUrl);
      }

      const result = await shareOrDownloadInstagramFiles({
        files,
        caption: customText,
        title: `${effectiveVehicle.brand} ${effectiveVehicle.model} ${effectiveVehicle.year}`,
      });

      if (result.mode === 'shared') {
        setIgFeedback({
          tone: 'success',
          message:
            files.length > 1
              ? `${files.length} imagens (${formatDimensionsLabel}) prontas e legenda copiada! Salve na galeria e toque em "Abrir Instagram" abaixo para postar no ${formatNameLabel}.`
              : `Compartilhamento aberto (${formatNameLabel} ${formatDimensionsLabel}) e legenda copiada! Escolha o Instagram para postar agora.`,
          showWebLinks: files.length > 1 || igFormat === 'stories_1920',
        });
      } else if (result.mode === 'needs_tap') {
        setIgFeedback({
          tone: 'info',
          message: `As ${files.length} imagens (${formatDimensionsLabel}) já estão prontas! Toque novamente no botão acima para abrir o compartilhamento do celular.`,
        });
      } else if (result.mode === 'downloaded') {
        setIgFeedback({
          tone: 'success',
          message:
            files.length > 1
              ? `${files.length} imagens (${formatDimensionsLabel}) baixadas e legenda copiada! Clique em "Abrir Instagram" ou "Meta Business Suite" abaixo para subir.`
              : `Imagem ${formatNameLabel} (${formatDimensionsLabel}) baixada e legenda copiada! Clique em "Abrir Instagram" ou "Meta Business Suite" abaixo para subir.`,
          showWebLinks: true,
        });
      }
    } catch {
      setIgFeedback({
        tone: 'error',
        message: 'Não foi possível preparar a arte agora. Tente baixar novamente ou copie a legenda abaixo.',
      });
    } finally {
      setIsSharingIg(false);
      setBuildProgress(null);
    }
  };

  const handleDownloadAllImages = async () => {
    if (!selectedVehicle) return;
    setIsDownloadingAll(true);
    setIgFeedback(null);

    try {
      const pickedDir = await tryPickDesktopDirectory();
      if (pickedDir.cancelled) {
        setIgFeedback({
          tone: 'info',
          message: 'Download cancelado: selecione uma pasta no computador para salvar as imagens do veículo.',
        });
        return;
      }

      let effectiveVehicle = selectedVehicle;
      if (
        onEnsureVehiclePhotos &&
        !effectiveVehicle.cloudGalleryLoaded &&
        (effectiveVehicle.hasCloudGallery || (effectiveVehicle.photos?.length ?? 0) <= 1)
      ) {
        const hydrated = await onEnsureVehiclePhotos(effectiveVehicle.id);
        if (hydrated && typeof hydrated === 'object' && 'id' in hydrated) {
          effectiveVehicle = hydrated as Vehicle;
        }
      }
      const effectivePhotos = getPublicVehiclePhotos(effectiveVehicle);
      const effectiveCoverUrl = effectivePhotos[0]?.url || activeCoverUrl;
      const targetMode: 'single' | 'carousel' = effectivePhotos.length > 1 ? 'carousel' : 'single';
      let files: File[];

      if (
        igMode === targetMode &&
        igReadyFiles.length > 0 &&
        igReadyFiles.length >= Math.min(10, effectivePhotos.length)
      ) {
        files = igReadyFiles;
      } else {
        const built = await buildInstagramPostFiles({
          vehicle: effectiveVehicle,
          profile,
          coverPhotoUrl: effectiveCoverUrl,
          mode: targetMode,
          format: igFormat,
          maxCarouselSlides: 10,
          onProgress: (done, total) => setBuildProgress({ done, total }),
        });
        files = built.files;
        if (igMode === targetMode) {
          setIgReadyFiles(built.files);
          setIgPreviewUrl(built.coverDataUrl);
        }
      }

      await copyTextSafely(customText);
      const saved = await saveInstagramFilesToVehicleFolder({
        files,
        vehicle: effectiveVehicle,
        format: igFormat,
        caption: customText,
        directoryHandle: pickedDir.handle,
      });

      setIgFeedback({
        tone: 'success',
        message:
          saved.mode === 'directory'
            ? `Pasta "${saved.folderName}" criada no seu computador com ${saved.fileCount} imagem(ns) e legenda!`
            : saved.mode === 'zip'
              ? `Arquivo "${saved.folderName}.zip" baixado com a pasta "${saved.folderName}" (${saved.fileCount} imagem(ns) + legenda) para não misturar os veículos!`
              : files.length > 1
                ? `Todas as ${files.length} imagens na versão ${formatNameLabel} (${formatDimensionsLabel}) foram baixadas e a legenda foi copiada!`
                : `Imagem ${formatNameLabel} (${formatDimensionsLabel}) baixada e legenda copiada!`,
        showWebLinks: true,
      });
    } catch {
      setIgFeedback({
        tone: 'error',
        message: 'Não foi possível baixar todas as imagens. Tente novamente.',
      });
    } finally {
      setIsDownloadingAll(false);
      setBuildProgress(null);
    }
  };

  const handleAutoPublishViaMeta = async () => {
    if (!selectedVehicle) return;
    if (!brokerSessionToken) {
      setIgFeedback({
        tone: 'error',
        message: 'Bloqueie e entre novamente no Painel do Corretor com seu PIN para autorizar o envio direto pela API.',
      });
      return;
    }

    setIsPublishingApi(true);
    setIgFeedback(null);

    try {
      let effectiveVehicle = selectedVehicle;
      if (
        onEnsureVehiclePhotos &&
        !effectiveVehicle.cloudGalleryLoaded &&
        (effectiveVehicle.hasCloudGallery || (effectiveVehicle.photos?.length ?? 0) <= 1)
      ) {
        const hydrated = await onEnsureVehiclePhotos(effectiveVehicle.id);
        if (hydrated && typeof hydrated === 'object' && 'id' in hydrated) {
          effectiveVehicle = hydrated as Vehicle;
        }
      }

      const effectivePhotos = getPublicVehiclePhotos(effectiveVehicle);
      const userExplicitSingle =
        userPickedIgModeForIdRef.current === effectiveVehicle.id && igMode === 'single';
      const targetMode: 'single' | 'carousel' =
        !userExplicitSingle && effectivePhotos.length > 1 ? 'carousel' : igMode;
      const postType = igFormat === 'stories_1920' ? 'story' : 'feed';

      let files =
        igMode === targetMode &&
        igReadyFiles.length > 0 &&
        !(targetMode === 'carousel' && effectivePhotos.length > 1 && igReadyFiles.length <= 1)
          ? igReadyFiles
          : [];

      if (files.length === 0) {
        const built = await buildInstagramPostFiles({
          vehicle: effectiveVehicle,
          profile,
          coverPhotoUrl:
            effectivePhotos.some((p) => p.url === activeCoverUrl)
              ? activeCoverUrl
              : effectivePhotos[0]?.url || activeCoverUrl,
          mode: targetMode,
          format: igFormat,
          maxCarouselSlides: 10,
          onProgress: (done, total) => setBuildProgress({ done, total }),
        });
        files = built.files;
      }

      const published = await publishInstagramCarouselViaApi({
        files,
        caption: customText,
        brokerSessionToken,
        postType,
      });

      setIgFeedback({
        tone: 'success',
        message:
          postType === 'story'
            ? published.publishedCount > 1
              ? `${published.publishedCount} Stories (1080×1920) publicados diretamente no seu Instagram!`
              : 'Story (1080×1920) publicado diretamente no seu Instagram!'
            : published.publishedCount > 1
              ? `Carrossel 1080×1080 com ${published.publishedCount} fotos publicado diretamente no Feed do Instagram!`
              : 'Publicação 1080×1080 enviada diretamente para o Feed do Instagram!',
        publishedPermalink: published.permalink,
      });
    } catch (err) {
      setIgFeedback({
        tone: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível subir direto pela API da Meta.',
      });
    } finally {
      setIsPublishingApi(false);
      setBuildProgress(null);
    }
  };

  const handleDirectUploadToInstagram = async () => {
    if (igApiStatus?.configured) {
      await handleAutoPublishViaMeta();
      return;
    }
    await handleSendToInstagram();
  };

  const handleShareStatusCard = async (mode: 'share' | 'download') => {
    if (!selectedVehicle) return;
    setIsSharingStatus(true);
    setStatusFeedback(null);
    if (channel === 'instagram') setIgFeedback(null);

    try {
      let effectiveVehicle = selectedVehicle;
      if (
        onEnsureVehiclePhotos &&
        !effectiveVehicle.cloudGalleryLoaded &&
        (effectiveVehicle.hasCloudGallery || (effectiveVehicle.photos?.length ?? 0) <= 1)
      ) {
        const hydrated = await onEnsureVehiclePhotos(effectiveVehicle.id);
        if (hydrated && typeof hydrated === 'object' && 'id' in hydrated) {
          effectiveVehicle = hydrated as Vehicle;
        }
      }

      const preferredUrl =
        userPickedStatusPhotoForIdRef.current === effectiveVehicle.id && statusPhotoUrl
          ? statusPhotoUrl
          : pickLateralVehiclePhoto(effectiveVehicle)?.url || activeStatusPhotoUrl;

      let file = statusReadyFile;
      if (!file) {
        const built = await buildStatusLateralImageFile({
          vehicle: effectiveVehicle,
          profile,
          photoUrl: preferredUrl,
        });
        file = built.file;
        setStatusReadyFile(built.file);
        setStatusPreviewUrl(built.dataUrl);
      }

      const caption = `${effectiveVehicle.brand} ${effectiveVehicle.model} ${effectiveVehicle.year} — ${formatListingPrice(calculateListingPrice(effectiveVehicle))}\nWhatsApp: ${profile.whatsappNumber}`;

      if (mode === 'download') {
        await copyTextSafely(caption);
        triggerBlobDownload(file, file.name);
        const msg = 'Imagem Status (1080×1920) com foto lateral, valor e seu WhatsApp baixada!';
        setStatusFeedback({ tone: 'success', message: msg });
        if (channel === 'instagram') setIgFeedback({ tone: 'success', message: msg });
        return;
      }

      const res = await shareOrDownloadInstagramFiles({
        files: [file],
        caption,
        title: `${effectiveVehicle.brand} ${effectiveVehicle.model} ${effectiveVehicle.year}`,
      });

      if (res.mode === 'shared') {
        const msg = 'Imagem Status pronta! Escolha WhatsApp Status ou Instagram Stories para publicar agora.';
        setStatusFeedback({ tone: 'success', message: msg });
        if (channel === 'instagram') setIgFeedback({ tone: 'success', message: msg });
      } else if (res.mode === 'needs_tap') {
        const msg = 'Arte Status (1080×1920) pronta! Toque mais uma vez para abrir o WhatsApp ou Instagram.';
        setStatusFeedback({ tone: 'info', message: msg });
        if (channel === 'instagram') setIgFeedback({ tone: 'info', message: msg });
      } else if (res.mode === 'downloaded') {
        const msg = 'Imagem Status (1080×1920) com foto lateral baixada! Poste direto no WhatsApp Status ou Stories.';
        setStatusFeedback({ tone: 'success', message: msg });
        if (channel === 'instagram') setIgFeedback({ tone: 'success', message: msg });
      }
    } catch {
      const msg = 'Não foi possível gerar a imagem de Status agora. Tente novamente.';
      setStatusFeedback({ tone: 'error', message: msg });
      if (channel === 'instagram') setIgFeedback({ tone: 'error', message: msg });
    } finally {
      setIsSharingStatus(false);
    }
  };

  const handleDownloadMarketplacePack = async () => {
    if (!selectedVehicle) return;
    setIsDownloadingMarketplace(true);
    setMarketplaceFeedback(null);

    try {
      const pickedDir = await tryPickDesktopDirectory();
      if (pickedDir.cancelled) {
        setMarketplaceFeedback({
          tone: 'info',
          message: 'Download cancelado: selecione uma pasta para salvar as fotos do Marketplace.',
        });
        return;
      }

      let effectiveVehicle = selectedVehicle;
      if (
        onEnsureVehiclePhotos &&
        !effectiveVehicle.cloudGalleryLoaded &&
        (effectiveVehicle.hasCloudGallery || (effectiveVehicle.photos?.length ?? 0) <= 1)
      ) {
        const hydrated = await onEnsureVehiclePhotos(effectiveVehicle.id);
        if (hydrated && typeof hydrated === 'object' && 'id' in hydrated) {
          effectiveVehicle = hydrated as Vehicle;
        }
      }

      const files = await buildCleanMarketplacePhotoFiles({
        vehicle: effectiveVehicle,
        maxPhotos: 10,
      });
      if (files.length === 0) {
        setMarketplaceFeedback({
          tone: 'error',
          message: 'Não há fotos disponíveis para baixar deste veículo.',
        });
        return;
      }

      const fullPackText = `TÍTULO:\n${generated.title}\n\nDESCRIÇÃO:\n${customText}`;
      await copyTextSafely(customText);

      const saved = await saveInstagramFilesToVehicleFolder({
        files,
        vehicle: effectiveVehicle,
        format: 'marketplace',
        caption: fullPackText,
        captionFileName: 'anuncio-marketplace.txt',
        directoryHandle: pickedDir.handle,
      });

      setMarketplaceFeedback({
        tone: 'success',
        message:
          saved.mode === 'directory'
            ? `Pasta "${saved.folderName}" criada com ${saved.fileCount} fotos limpas e descrição copiada!`
            : saved.mode === 'zip'
              ? `ZIP "${saved.folderName}.zip" baixado com ${saved.fileCount} fotos limpas + descrição copiada!`
              : `${saved.fileCount} fotos limpas baixadas e descrição curta copiada! Agora abra o Marketplace para colar.`,
      });
    } catch {
      setMarketplaceFeedback({
        tone: 'error',
        message: 'Não foi possível preparar as fotos do Marketplace agora. Tente novamente.',
      });
    } finally {
      setIsDownloadingMarketplace(false);
    }
  };

  const handleShareCatalogPdf = async (mode: 'share' | 'download') => {
    const published = vehicles.filter((v) => v.status === 'published');
    const targetList = published.length > 0 ? published : vehicles.filter((v) => v.status !== 'sold');
    if (targetList.length === 0) {
      setPdfFeedback({
        tone: 'error',
        message: 'Nenhum veículo disponível no estoque para gerar o PDF.',
      });
      return;
    }

    setIsGeneratingPdf(true);
    setPdfProgress({ done: 0, total: targetList.length });
    setPdfFeedback(null);

    try {
      const { file, pageCount, vehicleCount } = await buildVehicleCatalogPdf({
        vehicles: targetList,
        profile,
        onEnsureVehiclePhotos,
        onProgress: (done, total) => setPdfProgress({ done, total }),
      });

      if (mode === 'download') {
        triggerBlobDownload(file, file.name);
        setPdfFeedback({
          tone: 'success',
          message: `Catálogo em PDF baixado (${vehicleCount} veículos · ${pageCount} páginas) com fotos, descrições e botão WhatsApp clicável!`,
        });
        return;
      }

      const res = await shareOrDownloadInstagramFiles({
        files: [file],
        caption: `Confira nosso catálogo atualizado (${vehicleCount} veículos). Clique no botão verde de qualquer veículo para falar no WhatsApp: ${profile.whatsappNumber}`,
        title: `Catálogo de Veículos — ${profile.brandName}`,
      });

      setPdfFeedback({
        tone: 'success',
        message:
          res.mode === 'shared'
            ? `Catálogo em PDF (${vehicleCount} veículos · ${pageCount} páginas) pronto para enviar no WhatsApp ou grupos!`
            : `Catálogo em PDF baixado (${vehicleCount} veículos · ${pageCount} páginas)! Envie nos grupos de WhatsApp ou Facebook.`,
      });
    } catch {
      setPdfFeedback({
        tone: 'error',
        message: 'Não foi possível gerar o catálogo em PDF agora. Tente novamente.',
      });
    } finally {
      setIsGeneratingPdf(false);
      setPdfProgress(null);
    }
  };

  if (!selectedVehicle) {
    return (
      <div className="bg-[#121215] border border-zinc-800 rounded-xl p-10 text-center">
        <p className="text-sm font-semibold text-zinc-100">
          Nenhum veículo cadastrado no estoque ainda
        </p>
        <p className="text-xs text-zinc-400 mt-1">
          Cadastre ou aprove um veículo na aba Estoque e Comissões para gerar textos prontos de anúncio.
        </p>
      </div>
    );
  }

  const activeChannelMeta = CHANNELS.find((c) => c.id === channel)!;
  const listingPrice = calculateListingPrice(selectedVehicle);
  const commission = calculateCommissionAmount(
    listingPrice,
    selectedVehicle.commissionType,
    selectedVehicle.commissionValue
  );
  const ownerNetPrice = calculateOwnerNetPrice(selectedVehicle);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Configuration Column */}
      <div className="lg:col-span-5 bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Configurar anúncio pronto
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              O texto e a arte saem com o valor anunciado, placa protegida e chamada para simulação.
            </p>
          </div>
          {onBackToInventory && (
            <button
              type="button"
              onClick={onBackToInventory}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-zinc-300 bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Estoque
            </button>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="ad-vehicle" className="block text-xs font-semibold text-zinc-300">
              Veículo do estoque ({vehicles.length})
            </label>
            {filteredVehicles.length > 1 && selectedVehicle && (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => stepVehicle(-1)}
                  title="Veículo anterior"
                  className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-semibold text-zinc-300 bg-zinc-900 hover:bg-zinc-800 rounded-md transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Ant.
                </button>
                <span className="text-[11px] font-mono tabular-nums text-zinc-400 px-1">
                  {currentFilteredIndex >= 0 ? currentFilteredIndex + 1 : 1}/{filteredVehicles.length}
                </span>
                <button
                  type="button"
                  onClick={() => stepVehicle(1)}
                  title="Próximo veículo"
                  className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-semibold text-zinc-300 bg-zinc-900 hover:bg-zinc-800 rounded-md transition-colors cursor-pointer"
                >
                  Próx.
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
          {vehicles.length > 8 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={vehicleSearch}
                onChange={(e) => setVehicleSearch(e.target.value)}
                placeholder="Buscar rápido (ex: Onix, Corolla, 2021)..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-zinc-900/80 border border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:bg-[#121215]"
              />
            </div>
          )}
          <select
            id="ad-vehicle"
            value={selectedVehicle.id}
            onChange={(e) => setSelectedVehicleId(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-[#121215] border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
          >
            {(filteredVehicles.length > 0 ? filteredVehicles : vehicles).map((v) => (
              <option key={v.id} value={v.id}>
                {v.brand} {v.model} {v.year} — {formatListingPrice(calculateListingPrice(v))}
              </option>
            ))}
          </select>
        </div>

        <div className="py-3 border-y border-zinc-800 grid grid-cols-3 gap-3 text-xs">
          <div>
            <p className="text-zinc-400">FIPE / Anúncio</p>
            <p className="font-mono tabular-nums font-semibold text-blue-400 mt-0.5">
              {formatListingPrice(listingPrice)}
            </p>
            {selectedVehicle.fipePrice > 0 && listingPrice !== selectedVehicle.fipePrice && (
              <p className="font-mono tabular-nums text-[11px] text-slate-400">
                FIPE {formatBRL(selectedVehicle.fipePrice)}
              </p>
            )}
          </div>
          <div>
            <p className="text-zinc-400">Sua comissão</p>
            <p className="font-mono tabular-nums font-semibold text-emerald-400 mt-0.5">
              {formatBRL(commission)}
            </p>
          </div>
          <div>
            <p className="text-zinc-400">Líquido dono</p>
            <p className="font-mono tabular-nums font-semibold text-zinc-100 mt-0.5">
              {formatBRL(ownerNetPrice)}
            </p>
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold text-zinc-300 mb-2">Canal de publicação</p>
          <div className="grid grid-cols-1 min-[440px]:grid-cols-2 gap-2">
            {CHANNELS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setChannel(item.id);
                  if (!userToggledLinkRef.current) {
                    setIncludeVehicleLink(item.id === 'whatsapp_grupo');
                  }
                }}
                className={`min-h-[42px] px-3 py-2 text-xs font-semibold rounded-lg border text-left transition-colors cursor-pointer flex items-center gap-1.5 ${
                  channel === item.id
                    ? 'bg-blue-600 text-white border-blue-500'
                    : 'bg-[#121215] text-zinc-300 border-zinc-800 hover:bg-zinc-900/80'
                }`}
              >
                {item.id === 'instagram' && <Instagram className="w-3.5 h-3.5 shrink-0" />}
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        {channel === 'marketplace' && (
          <div className="pt-1 space-y-2">
            <p className="text-xs font-semibold text-zinc-300">
              Equipamento do veículo no título limpo
            </p>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-zinc-900 rounded-xl border border-zinc-800">
              {(
                [
                  {
                    id: 'auto',
                    label: `Auto (${inferVehicleCompleteness(selectedVehicle) === 'completo' ? 'Completo' : 'Básico'})`,
                  },
                  { id: 'completo', label: 'Completo' },
                  { id: 'basico', label: 'Básico' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCompletenessMode(opt.id)}
                  className={`px-2 py-1.5 text-[11px] font-bold rounded-lg transition-colors cursor-pointer truncate ${
                    completenessMode === opt.id
                      ? 'bg-slate-950 text-white shadow-xs'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Compliant Financing Hooks & Optional Direct Link */}
        <div className="pt-2 space-y-3">
          <p className="text-xs font-semibold text-zinc-300">
            Argumentos de financiamento no anúncio
          </p>
          <label className="flex items-start gap-2.5 text-xs text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              checked={includeFinancingHook}
              onChange={(e) => setIncludeFinancingHook(e.target.checked)}
              className="mt-0.5 rounded border-zinc-700 text-blue-400 focus:ring-blue-700"
            />
            <span>Destacar financiamento em até 60x com consulta real no CPF</span>
          </label>

          {includeFinancingHook && (
            <div className="space-y-2.5 pl-6">
              <label className="flex items-start gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeCardDownPayment}
                  onChange={(e) => setIncludeCardDownPayment(e.target.checked)}
                  className="mt-0.5 rounded border-zinc-700 text-blue-400 focus:ring-blue-700"
                />
                <span>Mencionar entrada facilitada no cartão de crédito</span>
              </label>
              <label className="flex items-start gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeZeroDownOption}
                  onChange={(e) => setIncludeZeroDownOption(e.target.checked)}
                  className="mt-0.5 rounded border-zinc-700 text-blue-400 focus:ring-blue-700"
                />
                <span>Mencionar possibilidade de financiar sem entrada (conforme score)</span>
              </label>
            </div>
          )}

          {(channel === 'marketplace' || channel === 'whatsapp_grupo') && (
            <div className="pt-1 space-y-1.5">
              <label className="flex items-start gap-2.5 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeVehicleLink}
                  onChange={(e) => {
                    userToggledLinkRef.current = true;
                    setIncludeVehicleLink(e.target.checked);
                  }}
                  className="mt-0.5 rounded border-zinc-700 text-blue-400 focus:ring-blue-700"
                />
                <span>Incluir link direto do veículo na descrição</span>
              </label>
              <p className="text-[11px] text-zinc-400 pl-6 leading-relaxed">
                {channel === 'marketplace'
                  ? 'Atenção: no Facebook Marketplace links na descrição não ficam clicáveis (viram texto comum). No WhatsApp o link abre com 1 toque.'
                  : 'No WhatsApp o link fica clicável e abre direto a página do carro com todas as fotos e simulação.'}
              </p>
            </div>
          )}
        </div>

        <p className="text-xs text-zinc-400 pt-3 border-t border-zinc-800 leading-relaxed">
          <strong className="text-zinc-100">Dica de conversão:</strong> {activeChannelMeta.tip}
        </p>
      </div>

      {/* Right: Channel Quick Action Card + Editable Copy */}
      <div className="lg:col-span-7 space-y-6">
        {channel === 'marketplace' && (
          <div className="bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Store className="w-4 h-4 text-blue-400" />
                <h3 className="font-display text-base font-bold text-white">
                  Atalho rápido — Facebook Marketplace
                </h3>
              </div>
              {filteredVehicles.length > 1 && (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => stepVehicle(-1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-zinc-300 bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Anterior
                  </button>
                  <button
                    type="button"
                    onClick={() => stepVehicle(1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                  >
                    Próximo veículo
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Quick-reference fields for Facebook Marketplace dropdowns */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-lg bg-zinc-900/80 border border-zinc-800 text-xs">
              <div>
                <p className="text-[11px] text-zinc-400">Marca / Modelo</p>
                <p className="font-semibold text-zinc-100 truncate">
                  {selectedVehicle.brand} {selectedVehicle.model}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-zinc-400">Ano / Km</p>
                <p className="font-mono tabular-nums font-semibold text-zinc-100">
                  {selectedVehicle.year} · {formatMileage(selectedVehicle.mileage)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-zinc-400">Câmbio / Comb.</p>
                <p className="font-semibold text-zinc-100 truncate">
                  {selectedVehicle.transmission} · {selectedVehicle.fuel}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-zinc-400">Cor / Preço</p>
                <p className="font-semibold text-blue-400 truncate">
                  {selectedVehicle.color || 'Padrão'} · {formatListingPrice(listingPrice)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleDownloadMarketplacePack}
                disabled={isDownloadingMarketplace}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
              >
                {isDownloadingMarketplace ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    Preparando fotos...
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    1. Baixar fotos + copiar
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleCopy(generated.title, 'title')}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-zinc-100 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-xl transition-colors cursor-pointer"
              >
                {copiedField === 'title' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    Título copiado!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    2. Copiar título
                  </>
                )}
              </button>

              <a
                href="https://www.facebook.com/marketplace/create/vehicle"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                3. Abrir Marketplace
              </a>
            </div>

            {marketplaceFeedback && (
              <p
                className={`p-3 rounded-lg text-xs leading-relaxed border ${
                  marketplaceFeedback.tone === 'success'
                    ? 'bg-emerald-950/60 border-emerald-800/80 text-emerald-200'
                    : marketplaceFeedback.tone === 'error'
                      ? 'bg-red-950/60 border-red-800/80 text-red-200'
                      : 'bg-blue-950/60 border-blue-800/80 text-blue-200'
                }`}
              >
                {marketplaceFeedback.message}
              </p>
            )}
          </div>
        )}

        {channel === 'instagram' && (
          <div className="bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-6 space-y-5">
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Instagram className="w-4 h-4 text-pink-600" />
                    <h3 className="font-display text-base font-bold text-white">
                      Arte pronta para Instagram ({formatNameLabel} · {formatDimensionsLabel})
                    </h3>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">
                    {igFormat === 'stories_1920'
                      ? 'Versão vertical Stories 1080×1920 com margem segura para topo e botões do Instagram.'
                      : 'Versão quadrada Carrossel / Feed 1080×1080 sem cortar o veículo e com chamada para simulação.'}
                  </p>
                </div>

                {igApiStatus?.configured && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-950/60 border border-emerald-800/80 text-[11px] font-bold text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    API Meta conectada{igApiStatus.username ? ` (@${igApiStatus.username})` : ''}
                  </span>
                )}
              </div>

              {/* Format Switcher (Carrossel 1080x1080 vs Stories 1080x1920) + Slide Count */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                <div className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-zinc-900 rounded-xl border border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setIgFormat('carousel_1080')}
                    className={`px-3 py-2 sm:py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                      igFormat === 'carousel_1080'
                        ? 'bg-slate-950 text-white shadow-xs'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Carrossel (1080×1080)
                  </button>
                  <button
                    type="button"
                    onClick={() => setIgFormat('stories_1920')}
                    className={`px-3 py-2 sm:py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                      igFormat === 'stories_1920'
                        ? 'bg-slate-950 text-white shadow-xs'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Stories (1080×1920)
                  </button>
                </div>

                {publicPhotos.length > 1 && (
                  <div className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-zinc-900 rounded-xl border border-zinc-800">
                    <button
                      type="button"
                      onClick={() => {
                        userPickedIgModeForIdRef.current = selectedVehicle?.id || null;
                        setIgMode('single');
                      }}
                      className={`px-3 py-2 sm:py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        igMode === 'single'
                          ? 'bg-zinc-700 text-white'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      1 Foto (Capa)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        userPickedIgModeForIdRef.current = selectedVehicle?.id || null;
                        setIgMode('carousel');
                      }}
                      className={`inline-flex items-center justify-center gap-1 px-3 py-2 sm:py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        igMode === 'carousel'
                          ? 'bg-zinc-700 text-white'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      <Images className="w-3.5 h-3.5" />
                      Todas ({carouselSlideCount} fotos)
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
              {/* Live Dynamic Aspect Preview (1080x1080 square or 1080x1920 9:16 story) */}
              <div className="md:col-span-6">
                <div
                  className={`relative w-full mx-auto rounded-xl overflow-hidden bg-slate-950 border border-zinc-800 shadow-sm ${
                    igFormat === 'stories_1920'
                      ? 'aspect-[9/16] max-w-[260px]'
                      : 'aspect-square max-w-[340px]'
                  }`}
                >
                  {igPreviewUrl ? (
                    <img
                      src={igPreviewUrl}
                      alt={`Prévia ${formatNameLabel} (${formatDimensionsLabel}) — ${selectedVehicle.brand} ${selectedVehicle.model}`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
                      <Loader2 className="w-5 h-5 animate-spin text-emerald-500" />
                      <span>
                        {buildProgress
                          ? `Montando ${buildProgress.done}/${buildProgress.total} fotos...`
                          : `Montando arte ${formatDimensionsLabel}...`}
                      </span>
                    </div>
                  )}

                  {isBuildingIg && igPreviewUrl && (
                    <div className="absolute inset-0 bg-slate-950/45 flex items-center justify-center">
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-950/90 text-white text-xs font-semibold">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                        {buildProgress
                          ? `Preparando ${buildProgress.done}/${buildProgress.total}...`
                          : 'Atualizando...'}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Actions + Cover Photo Selector */}
              <div className="md:col-span-6 flex flex-col justify-between space-y-4">
                <div className="space-y-2.5">
                  {igApiStatus?.configured && igApiStatus.tokenWarning && (
                    <p className="text-[11px] text-amber-300 bg-amber-950/50 border border-amber-800/80 rounded-lg px-3 py-2">
                      {igApiStatus.tokenWarning}
                    </p>
                  )}

                  {/* Primary Action 1: Subir direto para o Instagram */}
                  <button
                    type="button"
                    onClick={handleDirectUploadToInstagram}
                    disabled={isPublishingApi || isSharingIg || isDownloadingAll || isBuildingIg}
                    className={`w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-white disabled:opacity-60 rounded-xl shadow-sm transition-all cursor-pointer ${
                      igApiStatus?.configured
                        ? 'bg-emerald-700 hover:bg-emerald-800'
                        : 'bg-gradient-to-r from-pink-600 via-rose-600 to-amber-500 hover:from-pink-700 hover:via-rose-700 hover:to-amber-600'
                    }`}
                  >
                    {isPublishingApi || isSharingIg ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {buildProgress
                          ? `Subindo ${buildProgress.done}/${buildProgress.total}...`
                          : igApiStatus?.configured
                            ? `Publicando ${formatNameLabel} no Instagram...`
                            : 'Abrindo Instagram...'}
                      </>
                    ) : isBuildingIg ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {buildProgress
                          ? `Montando ${buildProgress.done}/${buildProgress.total} fotos...`
                          : `Montando ${formatDimensionsLabel}...`}
                      </>
                    ) : (
                      <>
                        {igApiStatus?.configured ? (
                          <Send className="w-4 h-4" />
                        ) : (
                          <Instagram className="w-4 h-4" />
                        )}
                        Subir direto para o Instagram ({formatNameLabel}
                        {igMode === 'carousel' && carouselSlideCount > 1
                          ? ` · ${carouselSlideCount} fotos`
                          : ''}
                        )
                      </>
                    )}
                  </button>

                  {/* Primary Action 2: Baixar todas as imagens */}
                  <button
                    type="button"
                    onClick={handleDownloadAllImages}
                    disabled={isDownloadingAll || isSharingIg || isPublishingApi || isBuildingIg}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-white bg-zinc-900 hover:bg-zinc-800 disabled:opacity-60 border border-zinc-700 rounded-xl transition-colors cursor-pointer"
                  >
                    {isDownloadingAll ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {buildProgress
                          ? `Baixando ${buildProgress.done}/${buildProgress.total}...`
                          : 'Gerando imagens...'}
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4" />
                        {carouselSlideCount > 1
                          ? `Baixar todas as imagens (${carouselSlideCount} · ${formatDimensionsLabel})`
                          : `Baixar imagem (${formatDimensionsLabel})`}
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleShareStatusCard('share')}
                    disabled={isSharingStatus || isBuildingStatus || isDownloadingAll || isSharingIg || isPublishingApi}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-bold text-emerald-100 bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-700/80 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
                  >
                    {isSharingStatus ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Preparando Status...
                      </>
                    ) : (
                      <>
                        <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                        1 Foto Status Whats / Insta (Lateral · 1080×1920)
                      </>
                    )}
                  </button>

                  {igApiStatus?.configured && (
                    <button
                      type="button"
                      onClick={handleSendToInstagram}
                      disabled={isSharingIg || isBuildingIg || isPublishingApi || isDownloadingAll}
                      className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-pink-700 bg-pink-50 hover:bg-pink-100 border border-pink-200 rounded-xl transition-colors cursor-pointer"
                    >
                      <Instagram className="w-3.5 h-3.5" />
                      Enviar pelo aplicativo do celular
                    </button>
                  )}

                  {!igApiStatus?.configured && igMode === 'carousel' && carouselSlideCount > 1 && (
                    <p className="text-[11px] text-emerald-100 bg-emerald-950/60 border border-emerald-800/80 rounded-lg px-3 py-2 leading-relaxed">
                      <strong>Envio completo ativo:</strong> serão enviadas todas as <strong>{carouselSlideCount} fotos</strong> do veículo com legenda copiada automaticamente.
                    </p>
                  )}

                  {/* Quick Copy Caption */}
                  <button
                    type="button"
                    onClick={() => handleCopy(customText, 'body')}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors cursor-pointer"
                  >
                    {copiedField === 'body' ? (
                      <>
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        Legenda copiada!
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 shrink-0" />
                        Copiar legenda completa
                      </>
                    )}
                  </button>

                  {/* Quick Reply Link (for "Comente QUERO") & WhatsApp Share */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(buildVehicleShareUrl(selectedVehicle.id), 'link')
                      }
                      title="Copiar link direto deste veículo para enviar a quem comentar QUERO"
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-200 bg-[#121215] hover:bg-zinc-900/80 border border-zinc-700 rounded-xl transition-colors cursor-pointer"
                    >
                      {copiedField === 'link' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          Link copiado!
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                          Link p/ "QUERO"
                        </>
                      )}
                    </button>
                    <a
                      href={buildWhatsAppShareHref(
                        buildVehicleShareMessage(selectedVehicle, profile)
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-800/80 rounded-xl transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      Enviar no WhatsApp
                    </a>
                  </div>

                  {igFeedback && (
                    <div
                      className={`p-3 rounded-lg text-xs leading-relaxed border space-y-2.5 ${
                        igFeedback.tone === 'success'
                          ? 'bg-emerald-950/60 border-emerald-800/80 text-emerald-200'
                          : igFeedback.tone === 'error'
                            ? 'bg-red-950/60 border-red-800/80 text-red-200'
                            : 'bg-blue-950/60 border-blue-800/80 text-blue-200'
                      }`}
                    >
                      <p>{igFeedback.message}</p>
                      {igFeedback.publishedPermalink && (
                        <div className="pt-0.5">
                          <a
                            href={igFeedback.publishedPermalink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors"
                          >
                            <Instagram className="w-3.5 h-3.5" />
                            Ver publicação no Instagram
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}
                      {igFeedback.showWebLinks && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <a
                            href="https://www.instagram.com/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white bg-pink-600 hover:bg-pink-700 rounded-md transition-colors"
                          >
                            <Instagram className="w-3.5 h-3.5" />
                            Abrir Instagram
                            <ExternalLink className="w-3 h-3" />
                          </a>
                          <a
                            href="https://business.facebook.com/latest/composer"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-zinc-200 bg-[#121215] hover:bg-zinc-900/80 border border-zinc-700 rounded-md transition-colors"
                          >
                            Meta Business Suite
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Cover Photo Picker */}
                {publicPhotos.length > 1 && (
                  <div className="pt-3 border-t border-zinc-800 space-y-2">
                    <p className="text-xs font-semibold text-zinc-300">
                      Escolher foto de capa ({publicPhotos.length} disponíveis)
                    </p>
                    <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                      {publicPhotos.slice(0, 10).map((photo, idx) => {
                        const isSelected = photo.url === activeCoverUrl;
                        return (
                          <button
                            key={`${photo.url}-${idx}`}
                            type="button"
                            onClick={() => setSelectedCoverUrl(photo.url)}
                            title={`Usar foto: ${photo.label}`}
                            className={`relative aspect-video rounded-md overflow-hidden border-2 bg-slate-900 transition-all cursor-pointer ${
                              isSelected
                                ? 'border-pink-600 ring-2 ring-pink-200'
                                : 'border-zinc-800 hover:border-zinc-500 opacity-80 hover:opacity-100'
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

                {!igApiStatus?.configured && (
                  <div className="p-3 rounded-lg bg-zinc-900/80 border border-zinc-800 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-zinc-300">
                        Publicação automática (API Meta)
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowMetaGuide((prev) => !prev)}
                        className="text-[11px] font-semibold text-blue-400 hover:underline cursor-pointer"
                      >
                        {showMetaGuide ? 'Ocultar' : 'Como ativar (opcional)'}
                      </button>
                    </div>
                    {showMetaGuide && (
                      <ol className="text-[11px] text-zinc-300 space-y-1 list-decimal list-inside leading-relaxed pt-1">
                        <li>
                          No <strong>Meta for Developers</strong>, crie um app (tipo <em>Business</em>) e adicione o produto <strong>Instagram</strong>.
                        </li>
                        <li>
                          Gere um token com <code className="font-mono text-[10px] bg-[#121215] px-1 rounded border border-zinc-800">instagram_basic</code>, <code className="font-mono text-[10px] bg-[#121215] px-1 rounded border border-zinc-800">instagram_content_publish</code> e <code className="font-mono text-[10px] bg-[#121215] px-1 rounded border border-zinc-800">pages_show_list</code>, e pegue o ID da conta profissional.
                        </li>
                        <li>
                          Adicione <code className="font-mono text-[10px] bg-[#121215] px-1 rounded border border-zinc-800">META_INSTAGRAM_ACCESS_TOKEN</code> e <code className="font-mono text-[10px] bg-[#121215] px-1 rounded border border-zinc-800">META_INSTAGRAM_ACCOUNT_ID</code> nos segredos do servidor.
                        </li>
                      </ol>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {channel === 'whatsapp_status' && (
          <div className="bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-6 space-y-5">
            <div>
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-emerald-400" />
                <h3 className="font-display text-base font-bold text-white">
                  Arte pronta para Status (WhatsApp / Instagram · 1080×1920)
                </h3>
              </div>
              <p className="text-xs text-zinc-400 mt-1">
                Seleciona automaticamente 1 foto lateral com nome do carro, modelo, ano, valor e seu WhatsApp ({profile.whatsappNumber}).
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
              <div className="md:col-span-5">
                <div className="relative w-full mx-auto rounded-xl overflow-hidden bg-slate-950 border border-zinc-800 shadow-sm aspect-[9/16] max-w-[250px]">
                  {statusPreviewUrl ? (
                    <img
                      src={statusPreviewUrl}
                      alt={`Status 1080×1920 — ${selectedVehicle.brand} ${selectedVehicle.model}`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
                      <Loader2 className="w-5 h-5 animate-spin text-emerald-500" />
                      <span>Montando Status 1080×1920...</span>
                    </div>
                  )}
                  {isBuildingStatus && statusPreviewUrl && (
                    <div className="absolute inset-0 bg-slate-950/45 flex items-center justify-center">
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-950/90 text-white text-xs font-semibold">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                        Atualizando...
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="md:col-span-7 space-y-3">
                <button
                  type="button"
                  onClick={() => handleShareStatusCard('share')}
                  disabled={isSharingStatus || isBuildingStatus}
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-xl shadow-sm transition-colors cursor-pointer"
                >
                  {isSharingStatus ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Preparando Status...
                    </>
                  ) : (
                    <>
                      <MessageCircle className="w-4 h-4" />
                      Enviar p/ Status (WhatsApp / Insta)
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleShareStatusCard('download')}
                  disabled={isSharingStatus || isBuildingStatus}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Baixar imagem Status (1080×1920)
                </button>

                {statusFeedback && (
                  <p
                    className={`p-3 rounded-lg text-xs leading-relaxed border ${
                      statusFeedback.tone === 'success'
                        ? 'bg-emerald-950/60 border-emerald-800/80 text-emerald-200'
                        : statusFeedback.tone === 'error'
                          ? 'bg-red-950/60 border-red-800/80 text-red-200'
                          : 'bg-blue-950/60 border-blue-800/80 text-blue-200'
                    }`}
                  >
                    {statusFeedback.message}
                  </p>
                )}

                {publicPhotos.length > 1 && (
                  <div className="pt-3 border-t border-zinc-800 space-y-2">
                    <p className="text-xs font-semibold text-zinc-300">
                      Foto usada no Status (selecionada automaticamente pela lateral — toque para trocar)
                    </p>
                    <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                      {publicPhotos.slice(0, 10).map((photo, idx) => {
                        const isSelected = photo.url === activeStatusPhotoUrl;
                        return (
                          <button
                            key={`${photo.url}-status-${idx}`}
                            type="button"
                            onClick={() => {
                              userPickedStatusPhotoForIdRef.current = selectedVehicle.id;
                              setStatusPhotoUrl(photo.url);
                            }}
                            title={`Usar foto: ${photo.label}`}
                            className={`relative aspect-video rounded-md overflow-hidden border-2 bg-slate-900 transition-all cursor-pointer ${
                              isSelected
                                ? 'border-emerald-600 ring-2 ring-emerald-200'
                                : 'border-zinc-800 hover:border-zinc-500 opacity-80 hover:opacity-100'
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
            </div>
          </div>
        )}

        {channel === 'whatsapp_grupo' && (
          <div className="bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-emerald-400" />
                  <h3 className="font-display text-base font-bold text-white">
                    Catálogo do Estoque em PDF (WhatsApp / Grupos do Facebook)
                  </h3>
                </div>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                  Gera 1 arquivo PDF leve com apenas fotos, descrições públicas e botão clicável de WhatsApp em cada veículo ({vehicles.filter((v) => v.status === 'published').length} veículos).
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setCatalogPreviewOpen(true)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors cursor-pointer"
              >
                <Eye className="w-4 h-4 shrink-0" />
                Ver Catálogo
              </button>
              <button
                type="button"
                disabled={isGeneratingPdf}
                onClick={() => handleShareCatalogPdf('share')}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
              >
                {isGeneratingPdf ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    {pdfProgress
                      ? `Gerando PDF (${pdfProgress.done}/${pdfProgress.total})...`
                      : 'Gerando PDF...'}
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    Compartilhar Catálogo PDF
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={isGeneratingPdf}
                onClick={() => handleShareCatalogPdf('download')}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-zinc-100 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                Baixar Catálogo PDF
              </button>
            </div>

            {pdfFeedback && (
              <p
                className={`p-3 rounded-lg text-xs leading-relaxed border ${
                  pdfFeedback.tone === 'success'
                    ? 'bg-emerald-950/60 border-emerald-800/80 text-emerald-200'
                    : pdfFeedback.tone === 'error'
                      ? 'bg-red-950/60 border-red-800/80 text-red-200'
                      : 'bg-blue-950/60 border-blue-800/80 text-blue-200'
                }`}
              >
                {pdfFeedback.message}
              </p>
            )}
          </div>
        )}

        {/* Editable Copy Preview + 1-Click Copy */}
        <div className="bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-800">
            <div>
              <p className="text-xs text-zinc-400">{activeChannelMeta.label}</p>
              <h3 className="font-display text-base font-bold text-white">
                {generated.title}
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {channel !== 'instagram' && (
                <>
                  <button
                    type="button"
                    onClick={() => setChannel('instagram')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-pink-700 bg-pink-50 border border-pink-200 hover:bg-pink-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Instagram className="w-3.5 h-3.5" />
                    Postar no Instagram
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(buildVehicleShareUrl(selectedVehicle.id), 'link')
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-300 bg-[#121215] border border-zinc-700 hover:bg-zinc-900/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {copiedField === 'link' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        Link copiado!
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3.5 h-3.5" />
                        Copiar link
                      </>
                    )}
                  </button>
                  <a
                    href={buildWhatsAppShareHref(
                      buildVehicleShareMessage(selectedVehicle, profile)
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-800/80 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Enviar no WhatsApp
                  </a>
                </>
              )}
              {channel === 'marketplace' && (
                <button
                  type="button"
                  onClick={() => handleCopy(generated.title, 'title')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-300 bg-[#121215] border border-zinc-700 hover:bg-zinc-900/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {copiedField === 'title' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Título copiado!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copiar título
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => handleCopy(customText, 'body')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {copiedField === 'body' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Legenda copiada!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    {channel === 'instagram' ? 'Copiar legenda' : 'Copiar texto completo'}
                  </>
                )}
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="ad-textarea" className="text-xs font-medium text-zinc-400">
                Você pode ajustar qualquer detalhe antes de enviar ou copiar:
              </label>
              <button
                type="button"
                onClick={() => setCustomText(generated.body)}
                className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Restaurar modelo
              </button>
            </div>
            <textarea
              id="ad-textarea"
              rows={channel === 'instagram' ? 12 : 17}
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              className="w-full p-4 text-sm font-sans leading-relaxed text-zinc-100 bg-zinc-900/80 border border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:bg-[#121215]"
            />
          </div>
        </div>
      </div>
      <CatalogPdfPreviewModal
        isOpen={catalogPreviewOpen}
        vehicles={
          vehicles.filter((v) => v.status === 'published').length > 0
            ? vehicles.filter((v) => v.status === 'published')
            : vehicles.filter((v) => v.status !== 'sold')
        }
        profile={profile}
        onEnsureVehiclePhotos={onEnsureVehiclePhotos}
        onUpdateCatalogPhotos={onUpdateCatalogPhotos}
        onClose={() => setCatalogPreviewOpen(false)}
      />
    </div>
  );
}
