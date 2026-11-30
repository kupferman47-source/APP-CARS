import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Bike, Car, Check, ChevronLeft, ChevronRight, MessageCircle, ShieldCheck, UserPlus, X } from 'lucide-react';
import type { BrokerProfile, BuyerLead, BuyerTradeInKind, IncomeProfile, Vehicle } from '../types';
import {
  buildWhatsAppHref,
  calculateListingPrice,
  downloadBrokerVCard,
  formatBRL,
  formatCPFInput,
  formatDateInput,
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
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);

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
      setActivePhotoIndex(0);
    }
  }, [vehicle]);

  useEffect(() => {
    if (!vehicle) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [vehicle, onClose]);

  if (!vehicle) return null;

  const recommendedDownPayment = Math.round((listingPrice * 0.3) / 500) * 500;
  const maxDownPayment = Math.round((listingPrice * 0.8) / 500) * 500;
  const clampedDownPayment = Math.min(Math.max(downPayment, 0), maxDownPayment);
  const downPaymentPercent =
    listingPrice > 0 ? Math.round((clampedDownPayment / listingPrice) * 100) : 0;
  const isBelowRecommended = clampedDownPayment < recommendedDownPayment;
  const financedAmount = Math.max(0, listingPrice - clampedDownPayment);

  const fullTitle = `${vehicle.brand} ${vehicle.model} ${vehicle.version} ${vehicle.year}`;

  const parsedTradeInValue = Math.max(0, Number(tradeInValue) || 0);
  const tradeInSummaryText = hasTradeIn
    ? `${tradeInKind}${parsedTradeInValue > 0 ? ` no valor de ${formatBRL(parsedTradeInValue)}` : ' (valor a informar)'}`
    : '';

  const whatsappMessage = `Olá! Gostaria de receber a simulação real de financiamento pela ${profile.brandName}:
- Veículo: ${fullTitle} (${formatBRL(listingPrice)})
- Entrada pretendida: ${clampedDownPayment > 0 ? `${formatBRL(clampedDownPayment)} (${downPaymentPercent}%)` : 'Sem entrada (0%)'}
- Valor aproximado a financiar: ${formatBRL(financedAmount)} (${months}x)
- Nome completo: ${buyerName || '(a informar)'}
- CPF: ${buyerCpf || '(a informar)'}
- Data de nascimento: ${buyerBirthDate || '(a informar)'}
- Telefone: ${buyerPhone || '(a informar)'}
- CNH: ${hasCnh ? 'Sim' : 'Não'} | Renda: ${incomeProfile}${hasTradeIn ? `\n- Veículo para dar de entrada: ${tradeInSummaryText}` : ''}`;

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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6 bg-slate-950/60 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-5xl bg-white rounded-t-2xl sm:rounded-xl border-t sm:border border-slate-200 shadow-2xl overflow-hidden sm:my-auto max-h-[94dvh] sm:max-h-[92vh] flex flex-col"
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
            {(() => {
              const galleryPhotos =
                vehicle.photos && vehicle.photos.length > 0
                  ? vehicle.photos
                  : [{ slotId: 'cover', label: 'Foto principal', dataUrl: vehicle.imageUrl }];
              const safeIndex = Math.min(activePhotoIndex, galleryPhotos.length - 1);
              const currentPhoto = galleryPhotos[safeIndex];
              const hasMultiple = galleryPhotos.length > 1;

              return (
                <div className="space-y-2.5">
                  <div className="relative aspect-4/3 rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
                    <VehicleImage
                      src={currentPhoto.dataUrl}
                      alt={`${fullTitle} — ${currentPhoto.label}`}
                      title={`${vehicle.brand} ${vehicle.model}`}
                    />
                    {hasMultiple && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setActivePhotoIndex(
                              (safeIndex - 1 + galleryPhotos.length) % galleryPhotos.length
                            )
                          }
                          aria-label="Foto anterior"
                          className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-slate-950/70 hover:bg-slate-950 text-white flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActivePhotoIndex((safeIndex + 1) % galleryPhotos.length)
                          }
                          aria-label="Próxima foto"
                          className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-slate-950/70 hover:bg-slate-950 text-white flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                        <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] text-white">
                          <span className="px-2 py-0.5 rounded bg-slate-950/75 font-medium truncate max-w-[75%]">
                            {currentPhoto.label}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-950/75 font-mono tabular-nums">
                            {safeIndex + 1}/{galleryPhotos.length}
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  {hasMultiple && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {galleryPhotos.map((photo, idx) => (
                        <button
                          key={photo.slotId}
                          type="button"
                          onClick={() => setActivePhotoIndex(idx)}
                          className={`relative w-16 h-12 rounded-md overflow-hidden border shrink-0 transition-all cursor-pointer ${
                            idx === safeIndex
                              ? 'border-blue-700 ring-2 ring-blue-700/30'
                              : 'border-slate-200 opacity-75 hover:opacity-100'
                          }`}
                        >
                          <img
                            src={photo.dataUrl}
                            alt={photo.label}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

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
          </div>

          {/* Right Column: Real Simulation Data Intake (No Installment Shown) */}
          <div className="lg:col-span-6 p-4 sm:p-6 bg-slate-50/70 space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-500">
                {listingPrice < vehicle.fipePrice
                  ? `Valor pedido (abaixo da Tabela FIPE de ${formatBRL(vehicle.fipePrice)})`
                  : listingPrice === vehicle.fipePrice
                    ? 'Valor pedido — Preço Tabela FIPE'
                    : 'Valor pedido pelo proprietário'}
              </p>
              <p className="font-mono tabular-nums text-3xl font-bold text-slate-950">
                {formatBRL(listingPrice)}
              </p>
              <p className="text-xs text-slate-700 leading-relaxed">
                Valor para compra à vista ou financiada.{' '}
                <span className="text-slate-600">
                  {vehicle.acceptsTradeIn
                    ? `${formatNegotiationSummary(vehicle)} — em trocas, avaliamos a diferença ou volta adequada.`
                    : `${formatNegotiationSummary(vehicle)}.`}
                </span>
              </p>
              <p className="text-xs text-slate-500 pt-0.5">
                Base sugerida pelos bancos:{' '}
                <strong className="font-mono tabular-nums text-slate-800">
                  30% ({formatBRL(recommendedDownPayment)})
                </strong>{' '}
                · a simulação real é feita diretamente no seu CPF
              </p>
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

                {/* Custom Down Payment Input + Slider + 30% Benchmark Shortcut */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <label htmlFor="modal-downpayment-input" className="text-slate-700 font-medium">
                      Quanto você deseja dar de entrada?
                    </label>
                    <button
                      type="button"
                      onClick={() => setDownPayment(recommendedDownPayment)}
                      className="text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap cursor-pointer"
                    >
                      Usar base 30%
                    </button>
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
                        max={maxDownPayment}
                        step={500}
                        value={clampedDownPayment}
                        onChange={(e) => setDownPayment(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full pl-9 pr-3 py-2 text-sm font-mono tabular-nums font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                      />
                    </div>
                    <span className="font-mono tabular-nums text-xs font-semibold text-slate-600 shrink-0 w-12 text-right">
                      {downPaymentPercent}%
                    </span>
                  </div>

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
                              className="text-[11px] font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap cursor-pointer"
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
                    className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
                  >
                    Enviar dados para simulação
                  </button>
                  <a
                    href={buildWhatsAppHref(profile.whatsappNumber, whatsappMessage)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors"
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
    </div>
  );
}
