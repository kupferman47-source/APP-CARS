import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { AlertCircle, Bike, Car, Check, ChevronLeft, ChevronRight, Loader2, Maximize2, MessageCircle, ShieldCheck, UserPlus, X } from 'lucide-react';
import type { BrokerProfile, BuyerLead, BuyerTradeInKind, IncomeProfile, Vehicle } from '../types';
import {
  buildWhatsAppHref,
  calculateListingPrice,
  downloadBrokerVCard,
  formatBRL,
  formatCPFInput,
  formatDateInput,
  formatListingPrice,
  formatMileage,
  formatNegotiationSummary,
  formatPhoneInput,
} from '../utils/formatters';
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
  const [incomeProfile, setIncomeProfile] = useState<IncomeProfile | ''>('');
  const [hasTradeIn, setHasTradeIn] = useState(false);
  const [tradeInKind, setTradeInKind] = useState<BuyerTradeInKind>('Moto');
  const [tradeInValue, setTradeInValue] = useState('');

  // Required real bank simulation fields
  const [buyerName, setBuyerName] = useState('');
  const [buyerCpf, setBuyerCpf] = useState('');
  const [buyerBirthDate, setBuyerBirthDate] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<
    'name' | 'phone' | 'income' | 'cpf' | 'dob' | 'tradeIn' | null
  >(null);
  const [submitted, setSubmitted] = useState(false);
  const [contactSaved, setContactSaved] = useState(false);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [isLoadingGallery, setIsLoadingGallery] = useState(false);
  const capturedSignatureRef = useRef<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);
  const incomeSelectRef = useRef<HTMLSelectElement | null>(null);
  const cpfInputRef = useRef<HTMLInputElement | null>(null);
  const dobInputRef = useRef<HTMLInputElement | null>(null);
  const tradeInInputRef = useRef<HTMLInputElement | null>(null);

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
      let active = true;
      setIsLoadingGallery(true);
      Promise.resolve(onEnsureVehiclePhotos(vehicle.id)).finally(() => {
        if (active) setIsLoadingGallery(false);
      });
      return () => {
        active = false;
      };
    }
    setIsLoadingGallery(false);
  }, [vehicle?.id, vehicle?.hasCloudGallery, vehicle?.cloudGalleryLoaded, vehicle?.photos?.length, onEnsureVehiclePhotos]);

  useEffect(() => {
    if (vehicle) {
      const price = calculateListingPrice(vehicle);
      setDownPayment(Math.round((price * 0.3) / 500) * 500);
      setMonths(48);
      setHasCnh(true);
      setIncomeProfile('');
      setHasTradeIn(false);
      setTradeInKind('Moto');
      setTradeInValue('');
      setBuyerName('');
      setBuyerCpf('');
      setBuyerBirthDate('');
      setBuyerPhone('');
      setFormError(null);
      setInvalidField(null);
      setSubmitted(false);
      setContactSaved(false);
      setActivePhotoIndex(0);
      setLightboxOpen(false);
      capturedSignatureRef.current = null;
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

  const validateSimulationFields = (): IncomeProfile | null => {
    const cleanName = buyerName.trim();
    const phoneDigits = buyerPhone.replace(/\D/g, '');
    const cpfDigits = buyerCpf.replace(/\D/g, '');
    const dobDigits = buyerBirthDate.replace(/\D/g, '');

    if (cleanName.length < 2) {
      setFormError('Preencha seu nome completo para fazer a simulação.');
      setInvalidField('name');
      nameInputRef.current?.focus();
      nameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return null;
    }
    if (phoneDigits.length < 10) {
      setFormError('Preencha seu WhatsApp com DDD para receber o resultado da simulação.');
      setInvalidField('phone');
      phoneInputRef.current?.focus();
      phoneInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return null;
    }
    if (!incomeProfile) {
      setFormError('Selecione seu perfil de renda (CLT, Autônomo, Empresário ou Aposentado).');
      setInvalidField('income');
      incomeSelectRef.current?.focus();
      incomeSelectRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return null;
    }
    if (cpfDigits.length < 11) {
      setFormError('Preencha os 11 números do seu CPF para a simulação.');
      setInvalidField('cpf');
      cpfInputRef.current?.focus();
      cpfInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return null;
    }
    if (dobDigits.length < 8) {
      setFormError('Preencha sua data de nascimento completa (DD/MM/AAAA).');
      setInvalidField('dob');
      dobInputRef.current?.focus();
      dobInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return null;
    }
    const day = Number(dobDigits.slice(0, 2));
    const month = Number(dobDigits.slice(2, 4));
    const year = Number(dobDigits.slice(4, 8));
    if (day < 1 || day > 31 || month < 1 || month > 12 || year < 1900 || year > new Date().getFullYear()) {
      setFormError('Informe uma data de nascimento válida (DD/MM/AAAA).');
      setInvalidField('dob');
      dobInputRef.current?.focus();
      dobInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return null;
    }
    if (hasTradeIn && parsedTradeInValue <= 0) {
      setFormError(
        `Informe o valor estimado ${tradeInKind === 'Moto' ? 'da sua moto' : 'do seu carro'} para dar de entrada.`
      );
      setInvalidField('tradeIn');
      tradeInInputRef.current?.focus();
      tradeInInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return null;
    }

    setFormError(null);
    setInvalidField(null);
    return incomeProfile;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const validIncome = validateSimulationFields();
    if (!validIncome) return;

    const phoneDigits = buyerPhone.replace(/\D/g, '');
    const sig = `${vehicle.id}:${phoneDigits}:form`;
    capturedSignatureRef.current = sig;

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
      incomeProfile: validIncome,
      hasTradeIn,
      tradeInKind: hasTradeIn ? tradeInKind : undefined,
      tradeInValue: hasTradeIn && parsedTradeInValue > 0 ? parsedTradeInValue : undefined,
      captureChannel: 'formulario_vitrine',
      capturedAt: new Date().toISOString(),
      notes: `${hasTradeIn ? `Entrada com ${tradeInSummaryText}. ` : ''}Ficha enviada na vitrine (${months}x · entrada ${downPaymentPercent}% · ${hasCnh ? 'com CNH' : 'sem CNH'} · ${validIncome}).${isBelowRecommended ? ' Entrada abaixo de 30% — avaliar aprovação ou oferecer outro carro compatível.' : ' Entrada dentro da base de 30%+.'}`,
    });
    setSubmitted(true);
  };

  const handleWhatsAppSimulationClick = (e: MouseEvent<HTMLAnchorElement>) => {
    const validIncome = validateSimulationFields();
    if (!validIncome) {
      e.preventDefault();
      return;
    }

    const phoneDigits = buyerPhone.replace(/\D/g, '');
    const sig = `${vehicle.id}:${phoneDigits}`;
    if (!capturedSignatureRef.current || !capturedSignatureRef.current.startsWith(sig)) {
      capturedSignatureRef.current = `${sig}:wa`;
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
        incomeProfile: validIncome,
        hasTradeIn,
        tradeInKind: hasTradeIn ? tradeInKind : undefined,
        tradeInValue: hasTradeIn && parsedTradeInValue > 0 ? parsedTradeInValue : undefined,
        captureChannel: 'whatsapp_vitrine',
        capturedAt: new Date().toISOString(),
        notes: `${hasTradeIn ? `Entrada com ${tradeInSummaryText}. ` : ''}Simulação enviada pelo WhatsApp na vitrine (${months}x · entrada ${downPaymentPercent}% · ${hasCnh ? 'com CNH' : 'sem CNH'} · ${validIncome}).`,
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vehicle-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 lg:p-6 bg-black/80 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-3xl lg:max-w-5xl bg-[#111114] text-zinc-100 rounded-t-2xl sm:rounded-xl border-t sm:border border-zinc-800 shadow-2xl overflow-hidden sm:my-auto max-h-[94dvh] sm:max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-zinc-800 bg-[#111114] shrink-0">
          <div className="min-w-0">
            <p className="text-xs font-medium text-zinc-400 truncate">
              {vehicle.brand} · {vehicle.bodyType} · {vehicle.city}
            </p>
            <h2
              id="vehicle-modal-title"
              className="font-display text-base sm:text-xl font-bold text-white truncate"
            >
              {vehicle.brand} {vehicle.model} {vehicle.version}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar detalhes do veículo"
            className="w-11 h-11 sm:w-10 sm:h-10 rounded-lg border border-zinc-800 flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-zinc-800 pb-safe">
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
                className="relative aspect-video rounded-lg overflow-hidden bg-black border border-zinc-800 cursor-zoom-in group/photo"
              >
                <VehicleImage
                  src={currentPhoto.dataUrl}
                  fallbackSrcs={galleryPhotos.map((p) => p.dataUrl)}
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
                  className="absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/80 hover:bg-black border border-white/10 text-white text-[11px] font-medium transition-colors cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Ampliar</span>
                </button>
                {isLoadingGallery && !hasMultiplePhotos && (
                  <div className="absolute bottom-2.5 left-2.5 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/85 border border-white/10 text-zinc-200 text-[11px] font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                    <span>Carregando mais fotos...</span>
                  </div>
                )}
                {!isLoadingGallery && !hasMultiplePhotos && vehicle.hasCloudGallery && onEnsureVehiclePhotos && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsLoadingGallery(true);
                      Promise.resolve(onEnsureVehiclePhotos(vehicle.id)).finally(() => {
                        setIsLoadingGallery(false);
                      });
                    }}
                    className="absolute bottom-2.5 left-2.5 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600/90 hover:bg-blue-500 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    Carregar mais fotos
                  </button>
                )}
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
                      className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/75 hover:bg-black border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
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
                      className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/75 hover:bg-black border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <div className="absolute bottom-2 left-2 right-2 z-20 flex items-center justify-between text-[11px] text-white pointer-events-none">
                      <span className="px-2 py-0.5 rounded bg-black/80 font-medium truncate max-w-[75%]">
                        {currentPhoto.label}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-black/80 font-mono tabular-nums">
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
                      key={`${photo.slotId}-${idx}`}
                      type="button"
                      onClick={() => setActivePhotoIndex(idx)}
                      aria-label={`Ver foto ${idx + 1}: ${photo.label}`}
                      className={`relative w-16 h-12 rounded-md overflow-hidden border bg-black shrink-0 transition-all cursor-pointer ${
                        idx === safePhotoIndex
                          ? 'border-blue-500 ring-2 ring-blue-500/40 opacity-100'
                          : 'border-zinc-800 opacity-70 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={photo.dataUrl}
                        alt={photo.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-zinc-800">
              <div>
                <p className="text-xs text-zinc-400">Ano</p>
                <p className="font-mono tabular-nums text-sm font-semibold text-white mt-0.5">
                  {vehicle.year}
                </p>
              </div>
              <div>
                <p className="text-xs text-zinc-400">Quilometragem</p>
                <p className="font-mono tabular-nums text-sm font-semibold text-white mt-0.5">
                  {formatMileage(vehicle.mileage)}
                </p>
              </div>
              <div>
                <p className="text-xs text-zinc-400">Câmbio</p>
                <p className="text-sm font-semibold text-white mt-0.5">
                  {vehicle.transmission}
                </p>
              </div>
              <div>
                <p className="text-xs text-zinc-400">Combustível</p>
                <p className="text-sm font-semibold text-white mt-0.5">
                  {vehicle.fuel}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-white">
                Destaques e procedência
              </h3>
              <ul className="space-y-2">
                {vehicle.highlights.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-zinc-300">
                    <Check className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-4 border-t border-zinc-800 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-400">
              {vehicle.hasInspection && (
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-400">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Laudo cautelar aprovado
                </span>
              )}
              <span>Cor: {vehicle.color}</span>
              <span className="font-medium text-zinc-200">
                {formatNegotiationSummary(vehicle)}
              </span>
              <span>Bancos: {profile.partnerBanks}</span>
            </div>
          </div>

          {/* Right Column: Real Simulation Data Intake (No Installment Shown) */}
          <div className="lg:col-span-6 p-4 sm:p-6 bg-[#0D0D10] space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-zinc-400">
                {!hasFixedPrice
                  ? 'Valor de negociação'
                  : vehicle.fipePrice > 0 && listingPrice < vehicle.fipePrice
                    ? `Valor pedido (abaixo da Tabela FIPE de ${formatBRL(vehicle.fipePrice)})`
                    : vehicle.fipePrice > 0 && listingPrice === vehicle.fipePrice
                      ? 'Valor pedido — Preço Tabela FIPE'
                      : 'Valor pedido'}
              </p>
              <p className="font-mono tabular-nums text-3xl font-bold text-white">
                {formatListingPrice(listingPrice)}
              </p>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {hasFixedPrice ? 'Valor para compra à vista ou financiada. ' : ''}
                <span className="text-zinc-400">
                  {vehicle.acceptsTradeIn
                    ? `${formatNegotiationSummary(vehicle)} — em trocas, avaliamos a diferença ou volta adequada.`
                    : `${formatNegotiationSummary(vehicle)}.`}
                </span>
              </p>
              {hasFixedPrice && (
                <p className="text-xs text-zinc-400 pt-0.5">
                  Base sugerida pelos bancos:{' '}
                  <strong className="font-mono tabular-nums text-zinc-200">
                    30% ({formatBRL(recommendedDownPayment)})
                  </strong>{' '}
                  · a simulação real é feita diretamente no seu CPF
                </p>
              )}
            </div>

            {submitted ? (
              <div className="pt-4 border-t border-zinc-800 space-y-4">
                <div className="p-4 rounded-lg bg-emerald-950/60 border border-emerald-800 text-emerald-100 space-y-1.5">
                  <p className="text-sm font-semibold">
                    Dados enviados para simulação nos bancos
                  </p>
                  <p className="text-xs text-emerald-200 leading-relaxed">
                    Recebemos sua ficha completa (nome, CPF, data de nascimento e telefone) com entrada de{' '}
                    <strong className="font-mono tabular-nums">{formatBRL(clampedDownPayment)}</strong>. Nossa equipe fará a simulação real nos bancos parceiros e enviará o resultado para o seu WhatsApp.
                  </p>
                </div>
                <a
                  href={buildWhatsAppHref(profile.whatsappNumber, whatsappMessage)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors"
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
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-blue-300 bg-blue-950/60 hover:bg-blue-900/70 border border-blue-800 rounded-lg transition-colors cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  {contactSaved
                    ? 'Contato baixado — toque para salvar'
                    : 'Salvar nosso contato para ver ofertas no Status'}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="pt-4 border-t border-zinc-800 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Solicitar simulação real de financiamento
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                    Preencha os dados abaixo para rodarmos a simulação nos bancos e te enviar o resultado real no WhatsApp.
                  </p>
                </div>

                {/* Custom Down Payment / Offer Input + Slider */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <label htmlFor="modal-downpayment-input" className="text-zinc-300 font-medium">
                      {hasFixedPrice
                        ? 'Quanto você deseja dar de entrada?'
                        : 'Sua proposta à vista ou valor de entrada'}
                    </label>
                    {hasFixedPrice && (
                      <button
                        type="button"
                        onClick={() => setDownPayment(recommendedDownPayment)}
                        className="px-2.5 py-1 text-xs font-semibold text-blue-300 bg-blue-950/60 hover:bg-blue-900/70 border border-blue-800 rounded-md whitespace-nowrap cursor-pointer"
                      >
                        Usar base 30%
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-zinc-400">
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
                        className="w-full pl-9 pr-3 py-2 text-sm font-mono tabular-nums font-semibold bg-zinc-900 text-white border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    {hasFixedPrice && (
                      <span className="font-mono tabular-nums text-xs font-semibold text-zinc-300 shrink-0 w-12 text-right">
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
                        className="w-full accent-blue-500 cursor-pointer"
                      />

                      <div className="flex items-center justify-between text-xs text-zinc-400">
                        <span>Saldo aproximado a financiar:</span>
                        <span className="font-mono tabular-nums font-bold text-white">
                          {formatBRL(financedAmount)}
                        </span>
                      </div>

                      {isBelowRecommended && (
                        <p className="text-xs text-zinc-300 bg-zinc-900 border border-zinc-800 rounded-lg p-3 leading-relaxed">
                          Sua entrada está abaixo da base de 30% ({formatBRL(recommendedDownPayment)}) que os bancos costumam pedir, mas{' '}
                          <strong className="text-white">envie seus dados mesmo assim</strong>: verificamos aprovação no seu CPF ou opções de veículos compatíveis com a sua entrada.
                        </p>
                      )}
                    </>
                  )}
                </div>

                {/* Desired Term + CNH */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-zinc-400 font-medium mb-1.5">Prazo pretendido</p>
                    <div className="grid grid-cols-4 gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-lg">
                      {TERM_OPTIONS.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onClick={() => setMonths(term)}
                          className={`py-1.5 text-xs font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                            months === term
                              ? 'bg-zinc-700 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {term}x
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-zinc-400 mb-1.5">Possui CNH?</p>
                    <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setHasCnh(true)}
                        className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                          hasCnh ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Sim
                      </button>
                      <button
                        type="button"
                        onClick={() => setHasCnh(false)}
                        className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                          !hasCnh ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Não
                      </button>
                    </div>
                  </div>
                </div>

                {/* Required Personal Data for Real Bank Simulation */}
                <div className="pt-2 border-t border-zinc-800 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-zinc-200">
                      Dados obrigatórios para simulação bancária
                    </p>
                    <span className="text-[11px] text-zinc-400">* obrigatório</span>
                  </div>

                  <div>
                    <label htmlFor="lead-name" className="block text-xs font-medium text-zinc-300 mb-1">
                      Nome completo <span className="text-red-400">*</span>
                    </label>
                    <input
                      id="lead-name"
                      type="text"
                      required
                      aria-invalid={invalidField === 'name'}
                      ref={nameInputRef}
                      value={buyerName}
                      onChange={(e) => {
                        setBuyerName(e.target.value);
                        if (formError) setFormError(null);
                        if (invalidField === 'name') setInvalidField(null);
                      }}
                      placeholder="Nome completo conforme documento"
                      className={`w-full px-3 py-2 text-sm bg-zinc-900 text-white placeholder:text-zinc-500 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                        invalidField === 'name' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-zinc-700'
                      }`}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="lead-phone" className="block text-xs font-medium text-zinc-300 mb-1">
                        Telefone / WhatsApp <span className="text-red-400">*</span>
                      </label>
                      <input
                        id="lead-phone"
                        ref={phoneInputRef}
                        type="tel"
                        inputMode="tel"
                        required
                        aria-invalid={invalidField === 'phone'}
                        value={buyerPhone}
                        onChange={(e) => {
                          setBuyerPhone(formatPhoneInput(e.target.value));
                          if (formError) setFormError(null);
                          if (invalidField === 'phone') setInvalidField(null);
                        }}
                        placeholder="(63) 99999-0000"
                        className={`w-full px-3 py-2 text-sm font-mono tabular-nums bg-zinc-900 text-white placeholder:text-zinc-500 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                          invalidField === 'phone' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-zinc-700'
                        }`}
                      />
                    </div>
                    <div>
                      <label htmlFor="modal-income" className="block text-xs font-medium text-zinc-300 mb-1">
                        Perfil de renda (CLT / Autônomo) <span className="text-red-400">*</span>
                      </label>
                      <select
                        id="modal-income"
                        ref={incomeSelectRef}
                        required
                        aria-invalid={invalidField === 'income'}
                        value={incomeProfile}
                        onChange={(e) => {
                          setIncomeProfile(e.target.value as IncomeProfile);
                          if (formError) setFormError(null);
                          if (invalidField === 'income') setInvalidField(null);
                        }}
                        className={`w-full px-2.5 py-2 text-sm bg-zinc-900 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                          incomeProfile ? 'text-white' : 'text-zinc-400'
                        } ${
                          invalidField === 'income' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-zinc-700'
                        }`}
                      >
                        <option value="" disabled>
                          Selecione (obrigatório)...
                        </option>
                        {INCOME_OPTIONS.map((opt) => (
                          <option key={opt} value={opt} className="text-white bg-zinc-900">
                            {opt === 'CLT' ? 'CLT (Carteira assinada)' : opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="lead-cpf" className="block text-xs font-medium text-zinc-300 mb-1">
                        CPF <span className="text-red-400">*</span>
                      </label>
                      <input
                        id="lead-cpf"
                        ref={cpfInputRef}
                        type="text"
                        inputMode="numeric"
                        required
                        aria-invalid={invalidField === 'cpf'}
                        minLength={14}
                        maxLength={14}
                        value={buyerCpf}
                        onChange={(e) => {
                          setBuyerCpf(formatCPFInput(e.target.value));
                          if (formError) setFormError(null);
                          if (invalidField === 'cpf') setInvalidField(null);
                        }}
                        placeholder="000.000.000-00"
                        className={`w-full px-3 py-2 text-sm font-mono tabular-nums bg-zinc-900 text-white placeholder:text-zinc-500 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                          invalidField === 'cpf' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-zinc-700'
                        }`}
                      />
                    </div>
                    <div>
                      <label htmlFor="lead-dob" className="block text-xs font-medium text-zinc-300 mb-1">
                        Data de nascimento <span className="text-red-400">*</span>
                      </label>
                      <input
                        id="lead-dob"
                        ref={dobInputRef}
                        type="text"
                        inputMode="numeric"
                        required
                        aria-invalid={invalidField === 'dob'}
                        minLength={10}
                        maxLength={10}
                        value={buyerBirthDate}
                        onChange={(e) => {
                          setBuyerBirthDate(formatDateInput(e.target.value));
                          if (formError) setFormError(null);
                          if (invalidField === 'dob') setInvalidField(null);
                        }}
                        placeholder="DD/MM/AAAA"
                        className={`w-full px-3 py-2 text-sm font-mono tabular-nums bg-zinc-900 text-white placeholder:text-zinc-500 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                          invalidField === 'dob' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-zinc-700'
                        }`}
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-3 p-3.5 rounded-lg bg-zinc-900 border border-zinc-800">
                  <label className="flex items-center gap-2 text-xs font-semibold text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasTradeIn}
                      onChange={(e) => {
                        setHasTradeIn(e.target.checked);
                        if (formError) setFormError(null);
                      }}
                      className="rounded border-zinc-600 bg-zinc-800 text-blue-500 focus:ring-blue-500"
                    />
                    Tenho carro ou moto para dar de entrada
                  </label>

                  {hasTradeIn && (
                    <div className="space-y-3 pt-2 border-t border-zinc-800">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setTradeInKind('Carro')}
                          className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                            tradeInKind === 'Carro'
                              ? 'bg-blue-600 text-white border-blue-500'
                              : 'bg-zinc-950 text-zinc-300 border-zinc-700 hover:bg-zinc-800'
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
                              ? 'bg-blue-600 text-white border-blue-500'
                              : 'bg-zinc-950 text-zinc-300 border-zinc-700 hover:bg-zinc-800'
                          }`}
                        >
                          <Bike className="w-3.5 h-3.5" />
                          Moto
                        </button>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label htmlFor="modal-trade-value" className="text-xs font-semibold text-zinc-200">
                            Valor {tradeInKind === 'Moto' ? 'da moto' : 'do carro'} (R$) *
                          </label>
                          {parsedTradeInValue > 0 && (
                            <button
                              type="button"
                              onClick={() => setDownPayment(Math.min(parsedTradeInValue, maxDownPayment))}
                              className="px-2.5 py-1 text-[11px] font-semibold text-blue-300 bg-blue-950/60 hover:bg-blue-900/70 border border-blue-800 rounded-md whitespace-nowrap cursor-pointer"
                            >
                              Usar como entrada
                            </button>
                          )}
                        </div>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-zinc-400">
                            R$
                          </span>
                          <input
                            id="modal-trade-value"
                            ref={tradeInInputRef}
                            type="number"
                            inputMode="numeric"
                            min={1000}
                            step={500}
                            value={tradeInValue}
                            onChange={(e) => {
                              setTradeInValue(e.target.value);
                              if (formError) setFormError(null);
                              if (invalidField === 'tradeIn') setInvalidField(null);
                            }}
                            placeholder={tradeInKind === 'Moto' ? 'Ex.: 15000' : 'Ex.: 35000'}
                            className={`w-full pl-9 pr-3 py-2 text-sm font-mono tabular-nums font-semibold bg-zinc-950 text-white placeholder:text-zinc-500 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                              invalidField === 'tradeIn' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-zinc-700'
                            }`}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-red-950/70 border border-red-800 text-xs text-red-200 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="pt-1 space-y-2">
                  <button
                    type="submit"
                    className="w-full min-h-[46px] py-3 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors cursor-pointer"
                  >
                    Enviar dados para simulação
                  </button>
                  <a
                    href={buildWhatsAppHref(profile.whatsappNumber, whatsappMessage)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleWhatsAppSimulationClick}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    Enviar simulação no WhatsApp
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
          className="fixed inset-0 z-[60] bg-black/95 backdrop-blur-xs flex flex-col justify-between p-3 sm:p-6"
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
