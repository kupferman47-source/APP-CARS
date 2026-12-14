import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Images,
  Instagram,
  Loader2,
  RotateCcw,
  Send,
  Share2,
} from 'lucide-react';
import type { BrokerProfile, Vehicle } from '../types';
import {
  calculateCommissionAmount,
  calculateListingPrice,
  calculateOwnerNetPrice,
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
} from '../utils/instagramPost';

interface BrokerAdStudioProps {
  vehicles: Vehicle[];
  profile: BrokerProfile;
  initialVehicleId?: string | null;
  initialChannel?: AdChannel | null;
  brokerSessionToken?: string | null;
}

const CHANNELS: { id: AdChannel; label: string; tip: string }[] = [
  {
    id: 'instagram',
    label: 'Instagram Feed (1 clique)',
    tip: 'Clique em "Enviar para o Instagram": no celular o app já abre direto com a arte 4:5 pronta e a legenda copiada para colar no Feed.',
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
}: BrokerAdStudioProps) {
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(
    initialVehicleId || vehicles[0]?.id || ''
  );
  const [channel, setChannel] = useState<AdChannel>(initialChannel || 'instagram');
  const [includeFinancingHook, setIncludeFinancingHook] = useState(true);
  const [includeCardDownPayment, setIncludeCardDownPayment] = useState(true);
  const [includeZeroDownOption, setIncludeZeroDownOption] = useState(false);
  const [customText, setCustomText] = useState('');
  const [copiedField, setCopiedField] = useState<'title' | 'body' | null>(null);

  // Instagram 4:5 Art & 1-Click Share State (defaults to 1-photo cover so Instagram app icon always appears on mobile)
  const [igMode, setIgMode] = useState<'single' | 'carousel'>('single');
  const [selectedCoverUrl, setSelectedCoverUrl] = useState<string>('');
  const [igPreviewUrl, setIgPreviewUrl] = useState<string | null>(null);
  const [igReadyFiles, setIgReadyFiles] = useState<File[]>([]);
  const [isBuildingIg, setIsBuildingIg] = useState(false);
  const [buildProgress, setBuildProgress] = useState<{ done: number; total: number } | null>(null);
  const [isSharingIg, setIsSharingIg] = useState(false);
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

  // Pre-build 4:5 Instagram JPEG File(s) & preview so 1-click native share runs synchronously inside tap gesture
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

  const handleCopy = async (text: string, field: 'title' | 'body') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // Clipboard blocked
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
          maxCarouselSlides: 10,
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
              ? `${files.length} fotos prontas e legenda copiada! Toque em "Salvar ${files.length} Imagens" na galeria e depois clique em "Abrir Instagram" abaixo para selecionar todas juntas no carrossel (o Instagram bloqueia envio direto de várias fotos juntas).`
              : 'Compartilhamento aberto com a capa 4:5 e legenda copiada! Escolha o ícone do Instagram e cole a legenda no Feed.',
          showWebLinks: files.length > 1,
        });
      } else if (result.mode === 'needs_tap') {
        setIgFeedback({
          tone: 'info',
          message: `As ${files.length} imagens já estão prontas na memória! Toque novamente no botão acima para abrir o compartilhamento do celular.`,
        });
      } else if (result.mode === 'downloaded') {
        setIgFeedback({
          tone: 'success',
          message:
            files.length > 1
              ? `${files.length} imagens (4:5) baixadas e legenda copiada! Agora abra o Instagram ou Meta Business Suite abaixo, selecione todas as fotos e cole a legenda.`
              : 'Arte (4:5) baixada e legenda copiada! Agora abra o Instagram ou Meta Business Suite abaixo, selecione a imagem e cole a legenda.',
          showWebLinks: true,
        });
      }
    } catch {
      setIgFeedback({
        tone: 'error',
        message: 'Não foi possível preparar a arte agora. Tente baixar novamente ou copie o texto abaixo.',
      });
    } finally {
      setIsSharingIg(false);
    }
  };

  const handleDownloadInstagramArt = async () => {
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
          maxCarouselSlides: 10,
        });
        files = built.files;
        setIgReadyFiles(built.files);
        setIgPreviewUrl(built.coverDataUrl);
      }

      try {
        await navigator.clipboard.writeText(customText);
      } catch {
        // Ignore clipboard errors
      }

      triggerFilesDownload(files);
      setIgFeedback({
        tone: 'success',
        message:
          files.length > 1
            ? `${files.length} imagens do carrossel (4:5) baixadas e legenda copiada! Abra o Instagram ou Meta Business Suite abaixo para publicar.`
            : 'Arte 4:5 baixada e legenda copiada! Abra o Instagram ou Meta Business Suite abaixo para publicar.',
        showWebLinks: true,
      });
    } catch {
      setIgFeedback({
        tone: 'error',
        message: 'Não foi possível baixar a imagem. Tente novamente.',
      });
    } finally {
      setIsSharingIg(false);
    }
  };

  const handleAutoPublishViaMeta = async () => {
    if (!selectedVehicle) return;
    if (!brokerSessionToken) {
      setIgFeedback({
        tone: 'error',
        message: 'Bloqueie e entre novamente no Painel do Corretor com seu PIN para autorizar a publicação automática.',
      });
      return;
    }

    setIsPublishingApi(true);
    setIgFeedback(null);

    try {
      const targetMode: 'single' | 'carousel' =
        publicPhotos.length > 1 ? 'carousel' : 'single';
      let files =
        igMode === targetMode && igReadyFiles.length > 0 ? igReadyFiles : [];

      if (files.length === 0) {
        const built = await buildInstagramPostFiles({
          vehicle: selectedVehicle,
          profile,
          coverPhotoUrl: activeCoverUrl,
          mode: targetMode,
          maxCarouselSlides: 10,
          onProgress: (done, total) => setBuildProgress({ done, total }),
        });
        files = built.files;
      }

      const published = await publishInstagramCarouselViaApi({
        files,
        caption: customText,
        brokerSessionToken,
      });

      setIgFeedback({
        tone: 'success',
        message:
          published.publishedCount > 1
            ? `Carrossel com ${published.publishedCount} fotos publicado automaticamente no Feed do Instagram!`
            : 'Publicação enviada automaticamente para o Feed do Instagram!',
        publishedPermalink: published.permalink,
      });
    } catch (err) {
      setIgFeedback({
        tone: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível publicar automaticamente pela API da Meta.',
      });
    } finally {
      setIsPublishingApi(false);
      setBuildProgress(null);
    }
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
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-950">
            Configurar anúncio pronto
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            O texto e a arte saem com o valor anunciado, placa protegida pelo WhatsApp e chamada de financiamento no CPF.
          </p>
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
          <div className="grid grid-cols-2 gap-2">
            {CHANNELS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setChannel(item.id)}
                className={`px-3 py-2 text-xs font-semibold rounded-lg border text-left transition-colors cursor-pointer flex items-center gap-1.5 ${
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
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Instagram className="w-4 h-4 text-pink-600" />
                  <h3 className="font-display text-base font-bold text-slate-950">
                    Post pronto para o Feed do Instagram (4:5)
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Arte em alta resolução (1080×1350) sem cortar o veículo. Ao clicar, a legenda já vai copiada e o envio abre direto no celular.
                </p>
              </div>

              {publicPhotos.length > 1 && (
                <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setIgMode('single')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      igMode === 'single'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    1 Foto (Direto p/ Instagram)
                  </button>
                  <button
                    type="button"
                    onClick={() => setIgMode('carousel')}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      igMode === 'carousel'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Images className="w-3.5 h-3.5" />
                    Carrossel ({carouselSlideCount} fotos)
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
              {/* Live 4:5 Card Preview */}
              <div className="md:col-span-6">
                <div className="relative aspect-[4/5] w-full max-w-[320px] mx-auto rounded-xl overflow-hidden bg-slate-950 border border-slate-200 shadow-sm">
                  {igPreviewUrl ? (
                    <img
                      src={igPreviewUrl}
                      alt={`Prévia do post no Instagram — ${selectedVehicle.brand} ${selectedVehicle.model}`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
                      <Loader2 className="w-5 h-5 animate-spin text-emerald-500" />
                      <span>
                        {buildProgress
                          ? `Montando ${buildProgress.done}/${buildProgress.total} fotos...`
                          : 'Montando artes 4:5...'}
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
                <div className="space-y-3">
                  {/* Automatic Meta Graph API 1-Click Carousel Publisher */}
                  {igApiStatus?.configured ? (
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          API da Meta conectada
                          {igApiStatus.username ? ` (@${igApiStatus.username})` : ''}
                        </span>
                      </div>
                      {igApiStatus.tokenWarning && (
                        <p className="text-[11px] text-amber-800">{igApiStatus.tokenWarning}</p>
                      )}
                      <button
                        type="button"
                        onClick={handleAutoPublishViaMeta}
                        disabled={isPublishingApi || isSharingIg || isBuildingIg}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-xl shadow-xs transition-colors cursor-pointer"
                      >
                        {isPublishingApi ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            {buildProgress
                              ? `Montando ${buildProgress.done}/${buildProgress.total}...`
                              : 'Publicando no Feed do Instagram...'}
                          </>
                        ) : (
                          <>
                            <Send className="w-4 h-4" />
                            {carouselSlideCount > 1
                              ? `Publicar carrossel automático (${carouselSlideCount} fotos)`
                              : 'Publicar automático no Feed'}
                          </>
                        )}
                      </button>
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          Publicação automática de carrossel (API Meta)
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowMetaGuide((prev) => !prev)}
                          className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          {showMetaGuide ? 'Ocultar passos' : 'Como ativar (grátis)'}
                        </button>
                      </div>
                      {showMetaGuide ? (
                        <ol className="text-[11px] text-slate-700 space-y-1.5 list-decimal list-inside leading-relaxed">
                          <li>
                            No <strong>Meta for Developers</strong>, crie um app (tipo <em>Business</em>) e adicione o produto <strong>Instagram</strong>.
                          </li>
                          <li>
                            Gere um token permanente com permissões <code className="font-mono text-[10px] bg-white px-1 rounded border border-slate-200">instagram_basic</code>, <code className="font-mono text-[10px] bg-white px-1 rounded border border-slate-200">instagram_content_publish</code> e <code className="font-mono text-[10px] bg-white px-1 rounded border border-slate-200">pages_show_list</code>, e anote o <strong>ID numérico</strong> da conta profissional do Instagram.
                          </li>
                          <li>
                            Em <strong>Settings → Secrets</strong> no AI Studio, adicione <code className="font-mono text-[10px] bg-white px-1 rounded border border-slate-200">META_INSTAGRAM_ACCESS_TOKEN</code> e <code className="font-mono text-[10px] bg-white px-1 rounded border border-slate-200">META_INSTAGRAM_ACCOUNT_ID</code> (e opcionalmente <code className="font-mono text-[10px] bg-white px-1 rounded border border-slate-200">BROKER_PANEL_PIN</code>).
                          </li>
                        </ol>
                      ) : (
                        <p className="text-[11px] text-slate-600 leading-relaxed">
                          O servidor já está pronto para publicar até 10 fotos direto no Feed em 1 clique assim que você salvar o token da Meta em <strong>Settings → Secrets</strong>.
                        </p>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleSendToInstagram}
                    disabled={isSharingIg || isBuildingIg || isPublishingApi}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-white bg-gradient-to-r from-pink-600 via-rose-600 to-amber-500 hover:from-pink-700 hover:via-rose-700 hover:to-amber-600 disabled:opacity-60 rounded-xl shadow-sm transition-all cursor-pointer"
                  >
                    {isSharingIg ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Preparando envio...
                      </>
                    ) : isBuildingIg ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {buildProgress
                          ? `Montando ${buildProgress.done}/${buildProgress.total} fotos...`
                          : 'Montando fotos...'}
                      </>
                    ) : (
                      <>
                        <Share2 className="w-4 h-4" />
                        {igMode === 'carousel' && carouselSlideCount > 1
                          ? `Salvar carrossel (${carouselSlideCount} fotos) + copiar legenda`
                          : 'Enviar capa direto p/ Instagram'}
                      </>
                    )}
                  </button>

                  {igMode === 'carousel' && carouselSlideCount > 1 && (
                    <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 leading-relaxed">
                      <strong>Atenção no celular:</strong> o aplicativo do Instagram só aparece no compartilhamento quando envia <strong>1 foto</strong>. Para carrossel com {carouselSlideCount} fotos, toque acima, escolha <strong>Salvar {carouselSlideCount} Imagens</strong> e selecione todas juntas no Instagram.
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={handleDownloadInstagramArt}
                    disabled={isSharingIg || isBuildingIg || isPublishingApi}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 border border-slate-200 rounded-xl transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    {igMode === 'carousel' && carouselSlideCount > 1
                      ? `Baixar todas (${carouselSlideCount} fotos 4:5) + copiar legenda`
                      : 'Baixar capa (4:5) + copiar legenda'}
                  </button>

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
                    <div className="grid grid-cols-5 gap-1.5">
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

                <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                  <strong className="text-slate-800">Como funciona na prática:</strong> no celular, o botão abre o menu nativo de compartilhamento direto para o <strong>Feed do Instagram</strong> e já deixa a legenda copiada para você colar. No computador, baixa as fotos prontas em 4:5 e copia a legenda.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Editable Copy Preview + 1-Click Copy */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <p className="text-xs text-slate-500">{activeChannelMeta.label}</p>
              <h3 className="font-display text-base font-bold text-slate-950">
                {generated.title}
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {channel !== 'instagram' && (
                <button
                  type="button"
                  onClick={() => setChannel('instagram')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-pink-700 bg-pink-50 border border-pink-200 hover:bg-pink-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Instagram className="w-3.5 h-3.5" />
                  Postar no Instagram
                </button>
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
                      Título copiado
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
                    Legenda copiada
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
