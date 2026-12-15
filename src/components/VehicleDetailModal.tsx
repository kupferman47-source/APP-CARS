import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Bike, Car, Check, ChevronLeft, ChevronRight, Download, ExternalLink, Instagram, Link2, Loader2, Maximize2, MessageCircle, Share2, ShieldCheck, UserPlus, X } from 'lucide-react';
import type { BrokerProfile, BuyerLead, BuyerTradeInKind, IncomeProfile, Vehicle } from '../types';
import {
  buildVehicleShareMessage,
  buildVehicleShareUrl,
  buildWhatsAppHref,
  buildWhatsAppShareHref,
  calculateListingPrice,
  copyTextSafely,
  downloadBrokerVCard,
  formatBRL,
  formatCPFInput,
  formatDateInput,
  formatListingPrice,
  formatMileage,
  formatNegotiationSummary,
  formatPhoneInput,
  generateVehicleAdCopy,
} from '../utils/formatters';
import {
  buildInstagramPostFiles,
  buildStatusLateralImageFile,
  getPublicVehiclePhotos,
  pickLateralVehiclePhoto,
  saveInstagramFilesToVehicleFolder,
  shareOrDownloadInstagramFiles,
  tryPickDesktopDirectory,
  type InstagramFormat,
} from '../utils/instagramPost';
import { VehicleImage } from './VehicleImage';

interface VehicleDetailModalProps {
  vehicle: Vehicle | null;
  profile: BrokerProfile;
  onClose: () => void;
  onCreateLead: (lead: Omit<BuyerLead, 'id' | 'createdAt' | 'stage'>) => void;
  onEnsureVehiclePhotos?: (vehicleId: string) => void | Promise<unknown>;
}

const TERM_OPTIONS = [24, 36, 48, 60];
const INCOME_OPTIONS: IncomeProfile[] = [
  'CLT',
  'Autônomo / MEI',
  'Empresário',
  'Aposentado / Pensionista',
];

export function VehicleDetailModal({
  vehicle,
  profile,
  onClose,
  onCreateLead,
  onEnsureVehiclePhotos,
}: VehicleDetailModalProps) {
  const listingPrice = vehicle ? calculateListingPrice(vehicle) : 0;

  const [downPayment, setDownPayment] = useState(0);
  const [months, setMonths] = useState(48);
  const [hasCnh, setHasCnh] = useState(true);
  const [incomeProfile, setIncomeProfile] = useState<IncomeProfile>('CLT');
  const [hasTradeIn, setHasTradeIn] = useState(false);
  const [tradeInKind, setTradeInKind] = useState<BuyerTradeInKind>('Moto');
  const [tradeInValue, setTradeInValue] = useState('');

  // Required real bank simulation fields
  const [buyerName, setBuyerName] = useState('');
  const [buyerCpf, setBuyerCpf] = useState('');
  const [buyerBirthDate, setBuyerBirthDate] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [contactSaved, setContactSaved] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [igFormat, setIgFormat] = useState<InstagramFormat>('carousel_1080');
  const [postingIgMode, setPostingIgMode] = useState<'single' | 'download_all' | 'status_card' | null>(null);
  const [igBuildProgress, setIgBuildProgress] = useState<{ done: number; total: number } | null>(null);
  const [cachedIgFiles, setCachedIgFiles] = useState<{
    coverUrl: string;
    format: InstagramFormat;
    mode: 'single' | 'carousel';
    files: File[];
  } | null>(null);
  const [instagramStatus, setInstagramStatus] = useState<string | null>(null);

  const galleryPhotos = vehicle
    ? vehicle.photos && vehicle.photos.length > 0
      ? vehicle.photos
      : [{ slotId: 'cover', label: 'Foto principal', dataUrl: vehicle.imageUrl }]
    : [];
  const safePhotoIndex =
    galleryPhotos.length > 0 ? Math.min(activePhotoIndex, galleryPhotos.length - 1) : 0;
  const hasMultiplePhotos = galleryPhotos.length > 1;

  useEffect(() => {
    if (!vehicle || !onEnsureVehiclePhotos) return;
    if (
      !vehicle.cloudGalleryLoaded &&
      (vehicle.hasCloudGallery || (vehicle.photos?.length ?? 0) <= 1)
    ) {
      void onEnsureVehiclePhotos(vehicle.id);
    }
  }, [vehicle?.id, vehicle?.hasCloudGallery, vehicle?.cloudGalleryLoaded, vehicle?.photos?.length, onEnsureVehiclePhotos]);

  useEffect(() => {
    if (vehicle) {
      const price = calculateListingPrice(vehicle);
      setDownPayment(Math.round((price * 0.3) / 500) * 500);
      setMonths(48);
      setHasCnh(true);
      setIncomeProfile('CLT');
      setHasTradeIn(false);
      setTradeInKind('Moto');
      setTradeInValue('');
      setBuyerName('');
      setBuyerCpf('');
      setBuyerBirthDate('');
      setBuyerPhone('');
      setFormError(null);
      setSubmitted(false);
      setContactSaved(false);
      setLinkCopied(false);
      setActivePhotoIndex(0);
      setLightboxOpen(false);
      setIgFormat('carousel_1080');
      setPostingIgMode(null);
      setIgBuildProgress(null);
      setCachedIgFiles(null);
      setInstagramStatus(null);
    }
  }, [vehicle?.id]);

  useEffect(() => {
    if (!vehicle) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxOpen) {
          setLightboxOpen(false);
        } else {
          onClose();
        }
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (hasMultiplePhotos && e.key === 'ArrowLeft') {
        e.preventDefault();
        setActivePhotoIndex((prev) => (prev - 1 + galleryPhotos.length) % galleryPhotos.length);
      } else if (hasMultiplePhotos && e.key === 'ArrowRight') {
        e.preventDefault();
        setActivePhotoIndex((prev) => (prev + 1) % galleryPhotos.length);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [vehicle, onClose, lightboxOpen, hasMultiplePhotos, galleryPhotos.length]);

  if (!vehicle) return null;

  const currentPhoto = galleryPhotos[safePhotoIndex];

  const hasFixedPrice = listingPrice > 0;
  const recommendedDownPayment = hasFixedPrice
    ? Math.round((listingPrice * 0.3) / 500) * 500
    : 0;
  const maxDownPayment = hasFixedPrice ? Math.round((listingPrice * 0.8) / 500) * 500 : 0;
  const clampedDownPayment = hasFixedPrice
    ? Math.min(Math.max(downPayment, 0), maxDownPayment)
    : Math.max(0, downPayment);
  const downPaymentPercent =
    hasFixedPrice ? Math.round((clampedDownPayment / listingPrice) * 100) : 0;
  const isBelowRecommended = hasFixedPrice && clampedDownPayment < recommendedDownPayment;
  const financedAmount = hasFixedPrice ? Math.max(0, listingPrice - clampedDownPayment) : 0;

  const fullTitle = `${vehicle.brand} ${vehicle.model} ${vehicle.version} ${vehicle.year}`;

  const parsedTradeInValue = Math.max(0, Number(tradeInValue) || 0);
  const tradeInSummaryText = hasTradeIn
    ? `${tradeInKind}${parsedTradeInValue > 0 ? ` no valor de ${formatBRL(parsedTradeInValue)}` : ' (valor a informar)'}`
    : '';

  const whatsappMessage = hasFixedPrice
    ? `Olá! Gostaria de receber a simulação real de financiamento pela ${profile.brandName}:
- Veículo: ${fullTitle} (${formatBRL(listingPrice)})
- Entrada pretendida: ${clampedDownPayment > 0 ? `${formatBRL(clampedDownPayment)} (${downPaymentPercent}%)` : 'Sem entrada (0%)'}
- Valor aproximado a financiar: ${formatBRL(financedAmount)} (${months}x)
- Nome completo: ${buyerName || '(a informar)'}
- CPF: ${buyerCpf || '(a informar)'}
- Data de nascimento: ${buyerBirthDate || '(a informar)'}
- Telefone: ${buyerPhone || '(a informar)'}
- CNH: ${hasCnh ? 'Sim' : 'Não'} | Renda: ${incomeProfile}${hasTradeIn ? `\n- Veículo para dar de entrada: ${tradeInSummaryText}` : ''}`
    : `Olá! Tenho interesse neste veículo na ${profile.brandName}:
- Veículo: ${fullTitle} (Sob consulta · propostas à vista)
- Proposta / Entrada pretendida: ${clampedDownPayment > 0 ? formatBRL(clampedDownPayment) : 'A combinar'}
- Nome completo: ${buyerName || '(a informar)'}
- CPF: ${buyerCpf || '(a informar)'}
- Data de nascimento: ${buyerBirthDate || '(a informar)'}
- Telefone: ${buyerPhone || '(a informar)'}
- CNH: ${hasCnh ? 'Sim' : 'Não'} | Renda: ${incomeProfile}${hasTradeIn ? `\n- Veículo na negociação: ${tradeInSummaryText}` : ''}`;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!buyerName.trim()) {
      setFormError('Digite seu nome completo.');
      return;
    }
    if (buyerCpf.replace(/\D/g, '').length < 11) {
      setFormError('Digite os 11 números do seu CPF.');
      return;
    }
    if (buyerBirthDate.replace(/\D/g, '').length < 8) {
      setFormError('Digite sua data de nascimento completa (dia/mês/ano).');
      return;
    }
    if (buyerPhone.replace(/\D/g, '').length < 10) {
      setFormError('Digite seu WhatsApp com DDD.');
      return;
    }
    if (hasTradeIn && parsedTradeInValue <= 0) {
      setFormError(`Informe o valor estimado ${tradeInKind === 'Moto' ? 'da sua moto' : 'do seu carro'} para dar de entrada.`);
      return;
    }
    setFormError(null);

    onCreateLead({
      name: buyerName.trim(),
      cpf: buyerCpf.trim(),
      birthDate: buyerBirthDate.trim(),
      phone: buyerPhone.trim(),
      operationType: 'Financiamento',
      vehicleId: vehicle.id,
      vehicleTitle: fullTitle,
      vehiclePrice: listingPrice,
      downPayment: clampedDownPayment,
      financedAmount,
      months,
      hasCnh,
      incomeProfile,
      hasTradeIn,
      tradeInKind: hasTradeIn ? tradeInKind : undefined,
      tradeInValue: hasTradeIn && parsedTradeInValue > 0 ? parsedTradeInValue : undefined,
      notes: `${hasTradeIn ? `Entrada com ${tradeInSummaryText}. ` : ''}Ficha enviada na vitrine (${months}x · entrada ${downPaymentPercent}% · ${hasCnh ? 'com CNH' : 'sem CNH'} · ${incomeProfile}).${isBelowRecommended ? ' Entrada abaixo de 30% — avaliar aprovação ou oferecer outro carro compatível.' : ' Entrada dentro da base de 30%+.'}`,
    });
    setSubmitted(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vehicle-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 lg:p-6 bg-slate-950/60 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-3xl lg:max-w-5xl bg-white rounded-t-2xl sm:rounded-xl border-t sm:border border-slate-200 shadow-2xl overflow-hidden sm:my-auto max-h-[94dvh] sm:max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 bg-white shrink-0">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 truncate">
              {vehicle.brand} · {vehicle.bodyType} · {vehicle.city}
            </p>
            <h2
              id="vehicle-modal-title"
              className="font-display text-base sm:text-xl font-bold text-slate-950 truncate"
            >
              {vehicle.brand} {vehicle.model} {vehicle.version}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar detalhes do veículo"
            className="w-11 h-11 sm:w-10 sm:h-10 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:text-slate-950 hover:bg-slate-50 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 pb-safe">
          {/* Left Column: Photo Gallery + Technical Breakdown */}
          <div className="lg:col-span-6 p-4 sm:p-6 space-y-5 sm:space-y-6">
            <div className="space-y-2.5">
              <div
                onClick={() => setLightboxOpen(true)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setLightboxOpen(true);
                  }
                }}
                aria-label={`Ampliar foto: ${currentPhoto.label}`}
                className="relative aspect-video rounded-lg overflow-hidden bg-slate-900 border border-slate-200 cursor-zoom-in group/photo"
              >
                <VehicleImage
                  src={currentPhoto.dataUrl}
                  alt={`${fullTitle} — ${currentPhoto.label}`}
                  title={`${vehicle.brand} ${vehicle.model}`}
                  fit="contain"
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxOpen(true);
                  }}
                  aria-label="Ver foto em tela cheia"
                  className="absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-950/75 hover:bg-slate-950 text-white text-[11px] font-medium transition-colors cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Ampliar</span>
                </button>
                {hasMultiplePhotos && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActivePhotoIndex(
                          (safePhotoIndex - 1 + galleryPhotos.length) % galleryPhotos.length
                        );
                      }}
                      aria-label="Foto anterior"
                      className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-slate-950/75 hover:bg-slate-950 text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActivePhotoIndex((safePhotoIndex + 1) % galleryPhotos.length);
                      }}
                      aria-label="Próxima foto"
                      className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-slate-950/75 hover:bg-slate-950 text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <div className="absolute bottom-2 left-2 right-2 z-20 flex items-center justify-between text-[11px] text-white pointer-events-none">
                      <span className="px-2 py-0.5 rounded bg-slate-950/80 font-medium truncate max-w-[75%]">
                        {currentPhoto.label}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-950/80 font-mono tabular-nums">
                        {safePhotoIndex + 1}/{galleryPhotos.length}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {hasMultiplePhotos && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                  {galleryPhotos.map((photo, idx) => (
                    <button
                      key={photo.slotId}
                      type="button"
                      onClick={() => setActivePhotoIndex(idx)}
                      aria-label={`Ver foto ${idx + 1}: ${photo.label}`}
                      className={`relative w-16 h-12 rounded-md overflow-hidden border bg-slate-900 shrink-0 transition-all cursor-pointer ${
                        idx === safePhotoIndex
                          ? 'border-blue-700 ring-2 ring-blue-700/30 opacity-100'
                          : 'border-slate-200 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={photo.dataUrl}
                        alt={photo.label}
                        className="w-full h-full object-contain"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Ano</p>
                <p className="font-mono tabular-nums text-sm font-semibold text-slate-950 mt-0.5">
                  {vehicle.year}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Quilometragem</p>
                <p className="font-mono tabular-nums text-sm font-semibold text-slate-950 mt-0.5">
                  {formatMileage(vehicle.mileage)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Câmbio</p>
                <p className="text-sm font-semibold text-slate-950 mt-0.5">
                  {vehicle.transmission}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Combustível</p>
                <p className="text-sm font-semibold text-slate-950 mt-0.5">
                  {vehicle.fuel}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-950">
                Destaques e procedência
              </h3>
              <ul className="space-y-2">
                {vehicle.highlights.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-slate-700">
                    <Check className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
              {vehicle.hasInspection && (
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  Laudo cautelar aprovado
                </span>
              )}
              <span>Cor: {vehicle.color}</span>
              <span className="font-medium text-slate-800">
                {formatNegotiationSummary(vehicle)}
              </span>
              <span>Bancos: {profile.partnerBanks}</span>
            </div>

            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              {/* Instagram Format Selector: Carrossel 1080x1080 vs Stories 1080x1920 */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-600">
                  Versão Instagram:
                </span>
                <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      setIgFormat('carousel_1080');
                      setInstagramStatus(null);
                    }}
                    className={`px-2.5 py-1.5 text-[11px] font-bold rounded-md transition-colors cursor-pointer ${
                      igFormat === 'carousel_1080'
                        ? 'bg-slate-950 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    Carrossel (1080×1080)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIgFormat('stories_1920');
                      setInstagramStatus(null);
                    }}
                    className={`px-2.5 py-1.5 text-[11px] font-bold rounded-md transition-colors cursor-pointer ${
                      igFormat === 'stories_1920'
                        ? 'bg-slate-950 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    Stories (1080×1920)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 min-[440px]:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={postingIgMode !== null}
                  onClick={async () => {
                    setPostingIgMode('single');
                    setInstagramStatus(null);
                    const dimLabel = igFormat === 'stories_1920' ? '1080×1920' : '1080×1080';
                    const nameLabel = igFormat === 'stories_1920' ? 'Stories' : 'Carrossel';
                    try {
                      let effectiveVehicle = vehicle;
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
                      const effectiveTargetMode: 'single' | 'carousel' =
                        effectivePhotos.length > 1 ? 'carousel' : 'single';
                      const selectedUrl = currentPhoto?.dataUrl || effectiveVehicle.imageUrl;
                      const coverUrl = effectivePhotos.some((p) => p.url === selectedUrl)
                        ? selectedUrl
                        : effectivePhotos[0]?.url || effectiveVehicle.imageUrl;
                      let files: File[];

                      if (
                        cachedIgFiles &&
                        cachedIgFiles.coverUrl === coverUrl &&
                        cachedIgFiles.format === igFormat &&
                        cachedIgFiles.mode === effectiveTargetMode &&
                        cachedIgFiles.files.length >= Math.min(10, Math.max(1, effectivePhotos.length))
                      ) {
                        files = cachedIgFiles.files;
                      } else {
                        const built = await buildInstagramPostFiles({
                          vehicle: effectiveVehicle,
                          profile,
                          coverPhotoUrl: coverUrl,
                          mode: effectiveTargetMode,
                          format: igFormat,
                          maxCarouselSlides: 10,
                          onProgress: (done, total) => setIgBuildProgress({ done, total }),
                        });
                        files = built.files;
                        setCachedIgFiles({
                          coverUrl,
                          format: igFormat,
                          mode: effectiveTargetMode,
                          files,
                        });
                      }

                      const igCopy = generateVehicleAdCopy(effectiveVehicle, profile, {
                        channel: 'instagram',
                        includeFinancingHook: true,
                        includeCardDownPayment: true,
                        includeZeroDownOption: false,
                      });
                      const result = await shareOrDownloadInstagramFiles({
                        files,
                        caption: igCopy.body,
                        title: `${effectiveVehicle.brand} ${effectiveVehicle.model} ${effectiveVehicle.year}`,
                      });
                      if (result.mode === 'shared') {
                        setInstagramStatus(
                          files.length > 1
                            ? `${files.length} imagens (${nameLabel} ${dimLabel}) prontas e legenda copiada! Salve na galeria ou escolha o Instagram para publicar.`
                            : `Compartilhamento aberto (${nameLabel} ${dimLabel}) e legenda copiada! Escolha o Instagram e publique.`
                        );
                      } else if (result.mode === 'needs_tap') {
                        setInstagramStatus(
                          files.length > 1
                            ? `As ${files.length} imagens (${nameLabel} ${dimLabel}) já estão prontas! Toque mais uma vez em "Subir direto p/ Instagram" para abrir o compartilhamento.`
                            : `Arte ${nameLabel} (${dimLabel}) pronta! Toque mais uma vez em "Subir direto p/ Instagram" para abrir o app.`
                        );
                      } else if (result.mode === 'downloaded') {
                        setInstagramStatus(
                          files.length > 1
                            ? `Todas as ${files.length} imagens (${nameLabel} ${dimLabel}) baixadas e legenda copiada! Abra o Instagram ou Meta Business Suite abaixo para subir.`
                            : `Arte ${nameLabel} (${dimLabel}) baixada e legenda copiada! Abra o Instagram ou Meta Business Suite abaixo para subir.`
                        );
                      }
                    } catch {
                      setInstagramStatus('Não foi possível gerar a arte agora. Tente novamente.');
                    } finally {
                      setPostingIgMode(null);
                      setIgBuildProgress(null);
                    }
                  }}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-bold text-white bg-gradient-to-r from-pink-600 via-rose-600 to-amber-500 hover:from-pink-700 hover:via-rose-700 hover:to-amber-600 disabled:opacity-60 rounded-lg shadow-xs transition-all whitespace-nowrap cursor-pointer"
                >
                  {postingIgMode === 'single' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      {igBuildProgress
                        ? `Gerando ${igBuildProgress.done}/${igBuildProgress.total}...`
                        : `Gerando ${igFormat === 'stories_1920' ? '1080×1920' : '1080×1080'}...`}
                    </>
                  ) : (
                    <>
                      <Instagram className="w-3.5 h-3.5 shrink-0" />
                      {galleryPhotos.length > 1
                        ? `Subir p/ Instagram (${Math.min(10, galleryPhotos.length)} fotos)`
                        : 'Subir direto p/ Instagram'}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={postingIgMode !== null}
                  onClick={async () => {
                    setPostingIgMode('download_all');
                    setInstagramStatus(null);
                    const dimLabel = igFormat === 'stories_1920' ? '1080×1920' : '1080×1080';
                    const nameLabel = igFormat === 'stories_1920' ? 'Stories' : 'Carrossel';
                    try {
                      const pickedDir = await tryPickDesktopDirectory();
                      if (pickedDir.cancelled) {
                        setInstagramStatus(
                          'Download cancelado: selecione uma pasta no computador para salvar as imagens do veículo.'
                        );
                        return;
                      }

                      let effectiveVehicle = vehicle;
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
                      const effectiveTargetMode: 'single' | 'carousel' =
                        effectivePhotos.length > 1 ? 'carousel' : 'single';
                      const selectedUrl = currentPhoto?.dataUrl || effectiveVehicle.imageUrl;
                      const coverUrl = effectivePhotos.some((p) => p.url === selectedUrl)
                        ? selectedUrl
                        : effectivePhotos[0]?.url || effectiveVehicle.imageUrl;
                      let files: File[];

                      if (
                        cachedIgFiles &&
                        cachedIgFiles.coverUrl === coverUrl &&
                        cachedIgFiles.format === igFormat &&
                        cachedIgFiles.mode === effectiveTargetMode &&
                        cachedIgFiles.files.length >= Math.min(10, Math.max(1, effectivePhotos.length))
                      ) {
                        files = cachedIgFiles.files;
                      } else {
                        const built = await buildInstagramPostFiles({
                          vehicle: effectiveVehicle,
                          profile,
                          coverPhotoUrl: coverUrl,
                          mode: effectiveTargetMode,
                          format: igFormat,
                          maxCarouselSlides: 10,
                          onProgress: (done, total) => setIgBuildProgress({ done, total }),
                        });
                        files = built.files;
                        setCachedIgFiles({ coverUrl, format: igFormat, mode: effectiveTargetMode, files });
                      }

                      const igCopy = generateVehicleAdCopy(effectiveVehicle, profile, {
                        channel: 'instagram',
                        includeFinancingHook: true,
                        includeCardDownPayment: true,
                        includeZeroDownOption: false,
                      });
                      await copyTextSafely(igCopy.body);
                      const saved = await saveInstagramFilesToVehicleFolder({
                        files,
                        vehicle: effectiveVehicle,
                        format: igFormat,
                        caption: igCopy.body,
                        directoryHandle: pickedDir.handle,
                      });
                      setInstagramStatus(
                        saved.mode === 'directory'
                          ? `Pasta "${saved.folderName}" criada no seu computador com ${saved.fileCount} imagem(ns) e legenda!`
                          : saved.mode === 'zip'
                            ? `Arquivo "${saved.folderName}.zip" baixado com a pasta "${saved.folderName}" (${saved.fileCount} imagem(ns) + legenda)!`
                            : files.length > 1
                              ? `Todas as ${files.length} imagens (${nameLabel} ${dimLabel}) foram baixadas e a legenda foi copiada! Abra o Instagram abaixo para subir.`
                              : `Imagem ${nameLabel} (${dimLabel}) baixada e legenda copiada! Abra o Instagram abaixo para subir.`
                      );
                    } catch {
                      setInstagramStatus('Não foi possível baixar todas as imagens agora. Tente novamente.');
                    } finally {
                      setPostingIgMode(null);
                      setIgBuildProgress(null);
                    }
                  }}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-bold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {postingIgMode === 'download_all' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      {igBuildProgress
                        ? `Baixando ${igBuildProgress.done}/${igBuildProgress.total}...`
                        : 'Baixando imagens...'}
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      {galleryPhotos.length > 1
                        ? `Baixar todas (${Math.min(10, galleryPhotos.length)} imagens)`
                        : 'Baixar imagem pronta'}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={postingIgMode !== null}
                  onClick={async () => {
                    setPostingIgMode('status_card');
                    setInstagramStatus(null);
                    try {
                      let effectiveVehicle = vehicle;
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
                      const lateral = pickLateralVehiclePhoto(effectiveVehicle);
                      const { file } = await buildStatusLateralImageFile({
                        vehicle: effectiveVehicle,
                        profile,
                        photoUrl: lateral?.url,
                      });
                      const vehicleTitle = `${effectiveVehicle.brand} ${effectiveVehicle.model} ${effectiveVehicle.year}`;
                      const priceText = formatListingPrice(
                        calculateListingPrice(effectiveVehicle)
                      );
                      const statusCaption = `${vehicleTitle} — ${priceText}\nChama no WhatsApp: ${profile.whatsappNumber}`;
                      const result = await shareOrDownloadInstagramFiles({
                        files: [file],
                        caption: statusCaption,
                        title: `Status — ${vehicleTitle}`,
                      });
                      if (result.mode === 'shared') {
                        setInstagramStatus(
                          `Imagem única de Status (${lateral?.label || 'Lateral'} · 1080×1920) pronta para postar no WhatsApp Status ou Instagram Stories!`
                        );
                      } else if (result.mode === 'needs_tap') {
                        setInstagramStatus(
                          `Imagem única de Status (${lateral?.label || 'Lateral'} · 1080×1920) pronta! Toque novamente para abrir o compartilhamento.`
                        );
                      } else {
                        setInstagramStatus(
                          `Imagem única de Status (${lateral?.label || 'Lateral'} · 1080×1920) baixada com nome, modelo, ano, valor e seu WhatsApp (${profile.whatsappNumber})!`
                        );
                      }
                    } catch {
                      setInstagramStatus('Não foi possível gerar a imagem de Status agora. Tente novamente.');
                    } finally {
                      setPostingIgMode(null);
                    }
                  }}
                  className="min-[440px]:col-span-2 w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg shadow-xs transition-colors whitespace-nowrap cursor-pointer"
                >
                  {postingIgMode === 'status_card' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      Gerando Status 1080×1920 (foto lateral)...
                    </>
                  ) : (
                    <>
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      Status Whats / Insta (1 foto lateral · 1080×1920)
                    </>
                  )}
                </button>
                <a
                  href={buildWhatsAppShareHref(buildVehicleShareMessage(vehicle, profile))}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                  Enviar no WhatsApp
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    const shareUrl = buildVehicleShareUrl(vehicle.id);
                    const ok = await copyTextSafely(shareUrl);
                    if (ok) {
                      setLinkCopied(true);
                      setTimeout(() => setLinkCopied(false), 2200);
                    }
                  }}
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {linkCopied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      Link copiado!
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5 shrink-0" />
                      Copiar link
                    </>
                  )}
                </button>
              </div>
              {instagramStatus && (
                <div className="text-xs text-pink-950 bg-pink-50 border border-pink-200 rounded-lg px-3 py-2.5 space-y-2 leading-relaxed">
                  <p>{instagramStatus}</p>
                  <div className="flex flex-wrap items-center gap-2">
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
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Real Simulation Data Intake (No Installment Shown) */}
          <div className="lg:col-span-6 p-4 sm:p-6 bg-slate-50/70 space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-500">
                {!hasFixedPrice
                  ? 'Valor de negociação'
                  : vehicle.fipePrice > 0 && listingPrice < vehicle.fipePrice
                    ? `Valor pedido (abaixo da Tabela FIPE de ${formatBRL(vehicle.fipePrice)})`
                    : vehicle.fipePrice > 0 && listingPrice === vehicle.fipePrice
                      ? 'Valor pedido — Preço Tabela FIPE'
                      : 'Valor pedido'}
              </p>
              <p className="font-mono tabular-nums text-3xl font-bold text-slate-950">
                {formatListingPrice(listingPrice)}
              </p>
              <p className="text-xs text-slate-700 leading-relaxed">
                {hasFixedPrice ? 'Valor para compra à vista ou financiada. ' : ''}
                <span className="text-slate-600">
                  {vehicle.acceptsTradeIn
                    ? `${formatNegotiationSummary(vehicle)} — em trocas, avaliamos a diferença ou volta adequada.`
                    : `${formatNegotiationSummary(vehicle)}.`}
                </span>
              </p>
              {hasFixedPrice && (
                <p className="text-xs text-slate-500 pt-0.5">
                  Base sugerida pelos bancos:{' '}
                  <strong className="font-mono tabular-nums text-slate-800">
                    30% ({formatBRL(recommendedDownPayment)})
                  </strong>{' '}
                  · a simulação real é feita diretamente no seu CPF
                </p>
              )}
            </div>

            {submitted ? (
              <div className="pt-4 border-t border-slate-200 space-y-4">
                <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-1.5">
                  <p className="text-sm font-semibold">
                    Dados enviados para simulação nos bancos
                  </p>
                  <p className="text-xs text-emerald-800 leading-relaxed">
                    Recebemos sua ficha completa (nome, CPF, data de nascimento e telefone) com entrada de{' '}
                    <strong className="font-mono tabular-nums">{formatBRL(clampedDownPayment)}</strong>. Nossa equipe fará a simulação real nos bancos parceiros e enviará o resultado para o seu WhatsApp.
                  </p>
                </div>
                <a
                  href={buildWhatsAppHref(profile.whatsappNumber, whatsappMessage)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  Confirmar envio no WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => {
                    downloadBrokerVCard(profile);
                    setContactSaved(true);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  {contactSaved
                    ? 'Contato baixado — toque para salvar'
                    : 'Salvar nosso contato para ver ofertas no Status'}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="pt-4 border-t border-slate-200 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-950">
                    Solicitar simulação real de financiamento
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    Preencha os dados abaixo para rodarmos a simulação nos bancos e te enviar o resultado real no WhatsApp.
                  </p>
                </div>

                {/* Custom Down Payment / Offer Input + Slider */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <label htmlFor="modal-downpayment-input" className="text-slate-700 font-medium">
                      {hasFixedPrice
                        ? 'Quanto você deseja dar de entrada?'
                        : 'Sua proposta à vista ou valor de entrada'}
                    </label>
                    {hasFixedPrice && (
                      <button
                        type="button"
                        onClick={() => setDownPayment(recommendedDownPayment)}
                        className="px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md whitespace-nowrap cursor-pointer"
                      >
                        Usar base 30%
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-500">
                        R$
                      </span>
                      <input
                        id="modal-downpayment-input"
                        type="number"
                        min={0}
                        max={hasFixedPrice ? maxDownPayment : undefined}
                        step={500}
                        value={clampedDownPayment || ''}
                        placeholder={hasFixedPrice ? '0' : 'Informe sua proposta ou entrada'}
                        onChange={(e) => setDownPayment(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full pl-9 pr-3 py-2 text-sm font-mono tabular-nums font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                      />
                    </div>
                    {hasFixedPrice && (
                      <span className="font-mono tabular-nums text-xs font-semibold text-slate-600 shrink-0 w-12 text-right">
                        {downPaymentPercent}%
                      </span>
                    )}
                  </div>

                  {hasFixedPrice && (
                    <>
                      <input
                        aria-label="Ajustar valor de entrada"
                        type="range"
                        min={0}
                        max={maxDownPayment}
                        step={500}
                        value={clampedDownPayment}
                        onChange={(e) => setDownPayment(Number(e.target.value))}
                        className="w-full accent-blue-700 cursor-pointer"
                      />

                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span>Saldo aproximado a financiar:</span>
                        <span className="font-mono tabular-nums font-bold text-slate-950">
                          {formatBRL(financedAmount)}
                        </span>
                      </div>

                      {isBelowRecommended && (
                        <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg p-3 leading-relaxed">
                          Sua entrada está abaixo da base de 30% ({formatBRL(recommendedDownPayment)}) que os bancos costumam pedir, mas{' '}
                          <strong className="text-slate-900">envie seus dados mesmo assim</strong>: verificamos aprovação no seu CPF ou opções de veículos compatíveis com a sua entrada.
                        </p>
                      )}
                    </>
                  )}
                </div>

                {/* Desired Term + CNH */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-slate-600 font-medium mb-1.5">Prazo pretendido</p>
                    <div className="grid grid-cols-4 gap-1 p-1 bg-slate-200/70 rounded-lg">
                      {TERM_OPTIONS.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onClick={() => setMonths(term)}
                          className={`py-1.5 text-xs font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                            months === term
                              ? 'bg-white text-slate-950 shadow-xs'
                              : 'text-slate-600 hover:text-slate-950'
                          }`}
                        >
                          {term}x
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-slate-600 mb-1.5">Possui CNH?</p>
                    <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setHasCnh(true)}
                        className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                          hasCnh ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Sim
                      </button>
                      <button
                        type="button"
                        onClick={() => setHasCnh(false)}
                        className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                          !hasCnh ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Não
                      </button>
                    </div>
                  </div>
                </div>

                {/* Required Personal Data for Real Bank Simulation */}
                <div className="pt-2 border-t border-slate-200 space-y-3">
                  <p className="text-xs font-semibold text-slate-800">
                    Dados obrigatórios para simulação bancária
                  </p>

                  <div>
                    <label htmlFor="lead-name" className="block text-xs font-medium text-slate-600 mb-1">
                      Nome completo *
                    </label>
                    <input
                      id="lead-name"
                      type="text"
                      required
                      value={buyerName}
                      onChange={(e) => setBuyerName(e.target.value)}
                      placeholder="Nome completo conforme documento"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="lead-cpf" className="block text-xs font-medium text-slate-600 mb-1">
                        CPF *
                      </label>
                      <input
                        id="lead-cpf"
                        type="text"
                        inputMode="numeric"
                        required
                        minLength={14}
                        maxLength={14}
                        value={buyerCpf}
                        onChange={(e) => setBuyerCpf(formatCPFInput(e.target.value))}
                        placeholder="000.000.000-00"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                      />
                    </div>
                    <div>
                      <label htmlFor="lead-dob" className="block text-xs font-medium text-slate-600 mb-1">
                        Data de nascimento *
                      </label>
                      <input
                        id="lead-dob"
                        type="text"
                        inputMode="numeric"
                        required
                        minLength={10}
                        maxLength={10}
                        value={buyerBirthDate}
                        onChange={(e) => setBuyerBirthDate(formatDateInput(e.target.value))}
                        placeholder="DD/MM/AAAA"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="lead-phone" className="block text-xs font-medium text-slate-600 mb-1">
                        Telefone / WhatsApp *
                      </label>
                      <input
                        id="lead-phone"
                        type="tel"
                        inputMode="tel"
                        required
                        value={buyerPhone}
                        onChange={(e) => setBuyerPhone(formatPhoneInput(e.target.value))}
                        placeholder="(63) 99999-0000"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                      />
                    </div>
                    <div>
                      <label htmlFor="modal-income" className="block text-xs font-medium text-slate-600 mb-1">
                        Perfil de renda
                      </label>
                      <select
                        id="modal-income"
                        value={incomeProfile}
                        onChange={(e) => setIncomeProfile(e.target.value as IncomeProfile)}
                        className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                      >
                        {INCOME_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="space-y-3 p-3.5 rounded-lg bg-white border border-slate-200">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasTradeIn}
                      onChange={(e) => {
                        setHasTradeIn(e.target.checked);
                        if (formError) setFormError(null);
                      }}
                      className="rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                    />
                    Tenho carro ou moto para dar de entrada
                  </label>

                  {hasTradeIn && (
                    <div className="space-y-3 pt-2 border-t border-slate-200">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setTradeInKind('Carro')}
                          className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                            tradeInKind === 'Carro'
                              ? 'bg-blue-700 text-white border-blue-700'
                              : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          <Car className="w-3.5 h-3.5" />
                          Carro
                        </button>
                        <button
                          type="button"
                          onClick={() => setTradeInKind('Moto')}
                          className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                            tradeInKind === 'Moto'
                              ? 'bg-blue-700 text-white border-blue-700'
                              : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          <Bike className="w-3.5 h-3.5" />
                          Moto
                        </button>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label htmlFor="modal-trade-value" className="text-xs font-semibold text-slate-800">
                            Valor {tradeInKind === 'Moto' ? 'da moto' : 'do carro'} (R$) *
                          </label>
                          {parsedTradeInValue > 0 && (
                            <button
                              type="button"
                              onClick={() => setDownPayment(Math.min(parsedTradeInValue, maxDownPayment))}
                              className="px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md whitespace-nowrap cursor-pointer"
                            >
                              Usar como entrada
                            </button>
                          )}
                        </div>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-500">
                            R$
                          </span>
                          <input
                            id="modal-trade-value"
                            type="number"
                            inputMode="numeric"
                            min={1000}
                            step={500}
                            value={tradeInValue}
                            onChange={(e) => {
                              setTradeInValue(e.target.value);
                              if (formError) setFormError(null);
                            }}
                            placeholder={tradeInKind === 'Moto' ? 'Ex.: 15000' : 'Ex.: 35000'}
                            className="w-full pl-9 pr-3 py-2 text-sm font-mono tabular-nums font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="pt-1 space-y-2">
                  <button
                    type="submit"
                    className="w-full min-h-[46px] py-3 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
                  >
                    Enviar dados para simulação
                  </button>
                  <a
                    href={buildWhatsAppHref(profile.whatsappNumber, whatsappMessage)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    <MessageCircle className="w-4 h-4 text-emerald-700" />
                    Enviar ficha direto no WhatsApp
                  </a>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      {/* Fullscreen Lightbox Viewer */}
      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Visualização ampliada — ${fullTitle}`}
          className="fixed inset-0 z-[60] bg-slate-950/95 backdrop-blur-xs flex flex-col justify-between p-3 sm:p-6"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxOpen(false);
          }}
        >
          <div
            className="flex items-center justify-between gap-4 text-white max-w-6xl w-full mx-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold truncate">{fullTitle}</p>
              <p className="text-xs text-slate-300 truncate">
                {currentPhoto.label} · {safePhotoIndex + 1} de {galleryPhotos.length}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Fechar foto ampliada"
              className="w-10 h-10 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div
            className="relative flex-1 flex items-center justify-center my-3 min-h-0"
            onClick={(e) => e.stopPropagation()}
          >
            {hasMultiplePhotos && (
              <button
                type="button"
                onClick={() =>
                  setActivePhotoIndex(
                    (safePhotoIndex - 1 + galleryPhotos.length) % galleryPhotos.length
                  )
                }
                aria-label="Foto anterior"
                className="absolute left-1 sm:left-3 z-10 w-11 h-11 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            <img
              src={currentPhoto.dataUrl}
              alt={`${fullTitle} — ${currentPhoto.label}`}
              className="max-h-[78vh] max-w-[92vw] w-auto h-auto object-contain rounded-lg shadow-2xl select-none"
            />

            {hasMultiplePhotos && (
              <button
                type="button"
                onClick={() =>
                  setActivePhotoIndex((safePhotoIndex + 1) % galleryPhotos.length)
                }
                aria-label="Próxima foto"
                className="absolute right-1 sm:right-3 z-10 w-11 h-11 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>

          {hasMultiplePhotos && (
            <div
              className="flex items-center justify-center gap-2 overflow-x-auto no-scrollbar pb-safe max-w-4xl mx-auto w-full"
              onClick={(e) => e.stopPropagation()}
            >
              {galleryPhotos.map((photo, idx) => (
                <button
                  key={photo.slotId}
                  type="button"
                  onClick={() => setActivePhotoIndex(idx)}
                  aria-label={`Selecionar foto ${idx + 1}: ${photo.label}`}
                  className={`relative w-14 h-10 rounded overflow-hidden border bg-slate-900 shrink-0 transition-all cursor-pointer ${
                    idx === safePhotoIndex
                      ? 'border-white ring-2 ring-white/40 opacity-100'
                      : 'border-white/20 opacity-60 hover:opacity-100'
                  }`}
                >
                  <img
                    src={photo.dataUrl}
                    alt={photo.label}
                    className="w-full h-full object-contain"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
