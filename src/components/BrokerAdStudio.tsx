import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Images,
  Instagram,
  Link2,
  Loader2,
  MessageCircle,
  RotateCcw,
  Send,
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
  generateVehicleAdCopy,
  type AdChannel,
} from '../utils/formatters';
import {
  buildInstagramPostFiles,
  fetchInstagramApiStatus,
  getPublicVehiclePhotos,
  publishInstagramCarouselViaApi,
  shareOrDownloadInstagramFiles,
  triggerFilesDownload,
  type InstagramApiStatus,
  type InstagramFormat,
} from '../utils/instagramPost';

interface BrokerAdStudioProps {
  vehicles: Vehicle[];
  profile: BrokerProfile;
  initialVehicleId?: string | null;
  initialChannel?: AdChannel | null;
  brokerSessionToken?: string | null;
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
    tip: 'Use título exato de busca (Marca + Modelo + Versão + Ano + Câmbio) e convide o interessado para consultar a aprovação real no CPF pelo WhatsApp.',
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
  onBackToInventory,
}: BrokerAdStudioProps) {
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(
    initialVehicleId || vehicles[0]?.id || ''
  );
  const [channel, setChannel] = useState<AdChannel>(initialChannel || 'instagram');
  const [includeFinancingHook, setIncludeFinancingHook] = useState(true);
  const [includeCardDownPayment, setIncludeCardDownPayment] = useState(true);
  const [includeZeroDownOption, setIncludeZeroDownOption] = useState(false);
  const [customText, setCustomText] = useState('');
  const [copiedField, setCopiedField] = useState<'title' | 'body' | 'link' | null>(null);

  // Instagram Art Versions (Carrossel 1080x1080 & Stories 1080x1920)
  const [igFormat, setIgFormat] = useState<InstagramFormat>('carousel_1080');
  const [igMode, setIgMode] = useState<'single' | 'carousel'>('single');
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
    }
  }, [initialChannel]);

  const selectedVehicle =
    vehicles.find((v) => v.id === selectedVehicleId) ?? vehicles[0] ?? null;

  const publicPhotos = useMemo(
    () => (selectedVehicle ? getPublicVehiclePhotos(selectedVehicle) : []),
    [selectedVehicle]
  );

  // Reset selected cover photo & feedback only when the selected vehicle changes
  useEffect(() => {
    const firstPhoto = publicPhotos[0]?.url || selectedVehicle?.imageUrl || '';
    setSelectedCoverUrl(firstPhoto);
    setIgFeedback(null);
    if (publicPhotos.length <= 1) {
      setIgMode('single');
    }
  }, [selectedVehicle?.id, publicPhotos, selectedVehicle?.imageUrl]);

  const activeCoverUrl = selectedCoverUrl || publicPhotos[0]?.url || selectedVehicle?.imageUrl || '';
  const carouselSlideCount = Math.min(10, Math.max(1, publicPhotos.length));
  const formatDimensionsLabel = igFormat === 'stories_1920' ? '1080×1920' : '1080×1080';
  const formatNameLabel = igFormat === 'stories_1920' ? 'Stories' : 'Carrossel';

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
      let files = igReadyFiles;
      if (files.length === 0) {
        const built = await buildInstagramPostFiles({
          vehicle: selectedVehicle,
          profile,
          coverPhotoUrl: activeCoverUrl,
          mode: igMode,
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
        title: `${selectedVehicle.brand} ${selectedVehicle.model} ${selectedVehicle.year}`,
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
      const targetMode: 'single' | 'carousel' = publicPhotos.length > 1 ? 'carousel' : 'single';
      let files: File[];

      if (igMode === targetMode && igReadyFiles.length > 0) {
        files = igReadyFiles;
      } else {
        const built = await buildInstagramPostFiles({
          vehicle: selectedVehicle,
          profile,
          coverPhotoUrl: activeCoverUrl,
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
      triggerFilesDownload(files);

      setIgFeedback({
        tone: 'success',
        message:
          files.length > 1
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
      const targetMode: 'single' | 'carousel' =
        publicPhotos.length > 1 && (igMode === 'carousel' || igFormat === 'carousel_1080')
          ? 'carousel'
          : 'single';
      const postType = igFormat === 'stories_1920' ? 'story' : 'feed';

      let files =
        igMode === targetMode && igReadyFiles.length > 0 ? igReadyFiles : [];

      if (files.length === 0) {
        const built = await buildInstagramPostFiles({
          vehicle: selectedVehicle,
          profile,
          coverPhotoUrl: activeCoverUrl,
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

  if (!selectedVehicle) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
        <p className="text-sm font-semibold text-slate-900">
          Nenhum veículo cadastrado no estoque ainda
        </p>
        <p className="text-xs text-slate-500 mt-1">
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
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-950">
              Configurar anúncio pronto
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              O texto e a arte saem com o valor anunciado, placa protegida e chamada para simulação.
            </p>
          </div>
          {onBackToInventory && (
            <button
              type="button"
              onClick={onBackToInventory}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Estoque
            </button>
          )}
        </div>

        <div>
          <label htmlFor="ad-vehicle" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Veículo do estoque
          </label>
          <select
            id="ad-vehicle"
            value={selectedVehicle.id}
            onChange={(e) => setSelectedVehicleId(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
          >
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.brand} {v.model} {v.year} — {formatListingPrice(calculateListingPrice(v))}
              </option>
            ))}
          </select>
        </div>

        <div className="py-3 border-y border-slate-200 grid grid-cols-3 gap-3 text-xs">
          <div>
            <p className="text-slate-500">FIPE / Anúncio</p>
            <p className="font-mono tabular-nums font-semibold text-blue-700 mt-0.5">
              {formatListingPrice(listingPrice)}
            </p>
            {selectedVehicle.fipePrice > 0 && listingPrice !== selectedVehicle.fipePrice && (
              <p className="font-mono tabular-nums text-[11px] text-slate-400">
                FIPE {formatBRL(selectedVehicle.fipePrice)}
              </p>
            )}
          </div>
          <div>
            <p className="text-slate-500">Sua comissão</p>
            <p className="font-mono tabular-nums font-semibold text-emerald-700 mt-0.5">
              {formatBRL(commission)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Líquido dono</p>
            <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
              {formatBRL(ownerNetPrice)}
            </p>
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold text-slate-700 mb-2">Canal de publicação</p>
          <div className="grid grid-cols-1 min-[440px]:grid-cols-2 gap-2">
            {CHANNELS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setChannel(item.id)}
                className={`min-h-[42px] px-3 py-2 text-xs font-semibold rounded-lg border text-left transition-colors cursor-pointer flex items-center gap-1.5 ${
                  channel === item.id
                    ? 'bg-slate-950 text-white border-slate-950'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {item.id === 'instagram' && <Instagram className="w-3.5 h-3.5 shrink-0" />}
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Compliant Financing Hooks (No Fake Fixed Installments) */}
        <div className="pt-2 space-y-3">
          <p className="text-xs font-semibold text-slate-700">
            Argumentos de financiamento no anúncio
          </p>
          <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={includeFinancingHook}
              onChange={(e) => setIncludeFinancingHook(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
            />
            <span>Destacar financiamento em até 60x com consulta real no CPF</span>
          </label>

          {includeFinancingHook && (
            <div className="space-y-2.5 pl-6">
              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeCardDownPayment}
                  onChange={(e) => setIncludeCardDownPayment(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                />
                <span>Mencionar entrada facilitada no cartão de crédito</span>
              </label>
              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeZeroDownOption}
                  onChange={(e) => setIncludeZeroDownOption(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                />
                <span>Mencionar possibilidade de financiar sem entrada (conforme score)</span>
              </label>
            </div>
          )}
        </div>

        <p className="text-xs text-slate-600 pt-3 border-t border-slate-200 leading-relaxed">
          <strong className="text-slate-900">Dica de conversão:</strong> {activeChannelMeta.tip}
        </p>
      </div>

      {/* Right: Instagram 1-Click Visual Card + Editable Copy */}
      <div className="lg:col-span-7 space-y-6">
        {channel === 'instagram' && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Instagram className="w-4 h-4 text-pink-600" />
                    <h3 className="font-display text-base font-bold text-slate-950">
                      Arte pronta para Instagram ({formatNameLabel} · {formatDimensionsLabel})
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {igFormat === 'stories_1920'
                      ? 'Versão vertical Stories 1080×1920 com margem segura para topo e botões do Instagram.'
                      : 'Versão quadrada Carrossel / Feed 1080×1080 sem cortar o veículo e com chamada para simulação.'}
                  </p>
                </div>

                {igApiStatus?.configured && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    API Meta conectada{igApiStatus.username ? ` (@${igApiStatus.username})` : ''}
                  </span>
                )}
              </div>

              {/* Format Switcher (Carrossel 1080x1080 vs Stories 1080x1920) + Slide Count */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                <div className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setIgFormat('carousel_1080')}
                    className={`px-3 py-2 sm:py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                      igFormat === 'carousel_1080'
                        ? 'bg-slate-950 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-950'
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
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    Stories (1080×1920)
                  </button>
                </div>

                {publicPhotos.length > 1 && (
                  <div className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setIgMode('single')}
                      className={`px-3 py-2 sm:py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        igMode === 'single'
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      1 Foto (Capa)
                    </button>
                    <button
                      type="button"
                      onClick={() => setIgMode('carousel')}
                      className={`inline-flex items-center justify-center gap-1 px-3 py-2 sm:py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        igMode === 'carousel'
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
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
                  className={`relative w-full mx-auto rounded-xl overflow-hidden bg-slate-950 border border-slate-200 shadow-sm ${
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
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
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
                        Subir direto para o Instagram ({formatNameLabel})
                      </>
                    )}
                  </button>

                  {/* Primary Action 2: Baixar todas as imagens */}
                  <button
                    type="button"
                    onClick={handleDownloadAllImages}
                    disabled={isDownloadingAll || isSharingIg || isPublishingApi || isBuildingIg}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-slate-950 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 border border-slate-300 rounded-xl transition-colors cursor-pointer"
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
                    <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 leading-relaxed">
                      <strong>Dica no celular:</strong> para enviar 1 imagem direto para o app do Instagram selecione <strong>1 Foto (Capa)</strong>, ou toque em <strong>Baixar todas as imagens</strong> para subir o carrossel completo.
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
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl transition-colors cursor-pointer"
                    >
                      {copiedField === 'link' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          Link copiado!
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3.5 h-3.5 text-blue-700 shrink-0" />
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
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      Enviar no WhatsApp
                    </a>
                  </div>

                  {igFeedback && (
                    <div
                      className={`p-3 rounded-lg text-xs leading-relaxed border space-y-2.5 ${
                        igFeedback.tone === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : igFeedback.tone === 'error'
                            ? 'bg-red-50 border-red-200 text-red-900'
                            : 'bg-blue-50 border-blue-200 text-blue-900'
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
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-md transition-colors"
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
                  <div className="pt-3 border-t border-slate-200 space-y-2">
                    <p className="text-xs font-semibold text-slate-700">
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
                                : 'border-slate-200 hover:border-slate-400 opacity-80 hover:opacity-100'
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
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-700">
                        Publicação automática (API Meta)
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowMetaGuide((prev) => !prev)}
                        className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        {showMetaGuide ? 'Ocultar' : 'Como ativar (opcional)'}
                      </button>
                    </div>
                    {showMetaGuide && (
                      <ol className="text-[11px] text-slate-700 space-y-1 list-decimal list-inside leading-relaxed pt-1">
                        <li>
                          No <strong>Meta for Developers</strong>, crie um app (tipo <em>Business</em>) e adicione o produto <strong>Instagram</strong>.
                        </li>
                        <li>
                          Gere um token com <code className="font-mono text-[10px] bg-white px-1 rounded border border-slate-200">instagram_basic</code>, <code className="font-mono text-[10px] bg-white px-1 rounded border border-slate-200">instagram_content_publish</code> e <code className="font-mono text-[10px] bg-white px-1 rounded border border-slate-200">pages_show_list</code>, e pegue o ID da conta profissional.
                        </li>
                        <li>
                          Adicione <code className="font-mono text-[10px] bg-white px-1 rounded border border-slate-200">META_INSTAGRAM_ACCESS_TOKEN</code> e <code className="font-mono text-[10px] bg-white px-1 rounded border border-slate-200">META_INSTAGRAM_ACCOUNT_ID</code> nos segredos do servidor.
                        </li>
                      </ol>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Editable Copy Preview + 1-Click Copy */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <p className="text-xs text-slate-500">{activeChannelMeta.label}</p>
              <h3 className="font-display text-base font-bold text-slate-950">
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
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {copiedField === 'link' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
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
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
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
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {copiedField === 'title' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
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
              <label htmlFor="ad-textarea" className="text-xs font-medium text-slate-600">
                Você pode ajustar qualquer detalhe antes de enviar ou copiar:
              </label>
              <button
                type="button"
                onClick={() => setCustomText(generated.body)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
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
              className="w-full p-4 text-sm font-sans leading-relaxed text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:bg-white"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
