import { useState, type FormEvent } from 'react';
import { AlertCircle, Bike, Car, Check, MessageCircle, UserPlus } from 'lucide-react';
import type {
  AppSection,
  BodyType,
  BrokerProfile,
  NegotiationPreference,
  TradeInVehicleType,
  Vehicle,
} from '../types';
import {
  buildWhatsAppHref,
  calculateCommissionAmount,
  downloadBrokerVCard,
  formatBRL,
  formatNegotiationSummary,
  formatPhoneInput,
} from '../utils/formatters';
import { sanitizePublicDescription } from '../utils/photoPrivacy';
import {
  buildVehiclePhotosArray,
  PhotoAngleUploader,
  type UploadedSlotPhoto,
} from './PhotoAngleUploader';
import {
  mergeHighlightsAndExtraText,
  VehicleHighlightsCheckboxes,
} from './VehicleHighlightsCheckboxes';

interface SellerIntakeViewProps {
  profile: BrokerProfile;
  onSubmitVehicle: (vehicle: Omit<Vehicle, 'id' | 'createdAt' | 'status'>) => void;
  onNavigate: (section: AppSection) => void;
}

export function SellerIntakeView({
  profile,
  onSubmitVehicle,
  onNavigate,
}: SellerIntakeViewProps) {
  // Interactive Owner Comparison Calculator
  const [fipeReference, setFipeReference] = useState(95000);

  // Seller Submission Form State
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [version, setVersion] = useState('');
  const [year, setYear] = useState('2022');
  const [mileage, setMileage] = useState('');
  const [transmission, setTransmission] = useState<'Automático' | 'CVT' | 'Manual'>('Automático');
  const [fuel, setFuel] = useState<'Flex' | 'Gasolina' | 'Híbrido' | 'Diesel'>('Flex');
  const [color, setColor] = useState('');
  const [bodyType, setBodyType] = useState<BodyType>('SUV');
  const [lastCarBodyType, setLastCarBodyType] = useState<Exclude<BodyType, 'Moto'>>('SUV');
  const [city, setCity] = useState(profile.city);
  const [fipePrice, setFipePrice] = useState('95000');
  const [listingPrice, setListingPrice] = useState('95000');
  const [priceEditedManually, setPriceEditedManually] = useState(false);
  const [listingEditedManually, setListingEditedManually] = useState(false);
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedHighlightOptions, setSelectedHighlightOptions] = useState<string[]>([]);
  const [hasInspection, setHasInspection] = useState(false);
  const [negotiationPreference, setNegotiationPreference] =
    useState<NegotiationPreference>('troca_moto_carro');
  const [tradeInAcceptedTypes, setTradeInAcceptedTypes] =
    useState<TradeInVehicleType>('Moto ou Carro');
  const [tradeInMaxValue, setTradeInMaxValue] = useState('30000');
  const [agreedTerms, setAgreedTerms] = useState(true);
  const [photosBySlot, setPhotosBySlot] = useState<Record<string, UploadedSlotPhoto>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedTitle, setSubmittedTitle] = useState<string | null>(null);
  const [submittedWhatsappText, setSubmittedWhatsappText] = useState('');
  const [contactSaved, setContactSaved] = useState(false);

  const dealerTradeOffer = Math.round(fipeReference * 0.8);
  const referenceCommission = calculateCommissionAmount(
    fipeReference,
    profile.defaultCommissionType,
    profile.defaultCommissionValue
  );
  const consignmentOwnerNet = Math.max(0, fipeReference - referenceCommission);
  const ownerAdvantage = consignmentOwnerNet - dealerTradeOffer;

  const parsedFipePrice = Math.max(0, Number(fipePrice) || 0);
  const parsedListingPrice = Math.max(0, Number(listingPrice) || 0);
  const effectiveListingPrice = parsedListingPrice;
  const estimatedCommission = calculateCommissionAmount(
    effectiveListingPrice,
    profile.defaultCommissionType,
    profile.defaultCommissionValue
  );
  const estimatedOwnerNet = Math.max(0, effectiveListingPrice - estimatedCommission);

  const isMoto = bodyType === 'Moto';

  const handleSelectVehicleKind = (kind: 'carro' | 'moto') => {
    if (kind === 'moto') {
      if (bodyType !== 'Moto') {
        setLastCarBodyType(bodyType);
      }
      setBodyType('Moto');
      setTransmission('Manual');
      if (!priceEditedManually) {
        setFipePrice('16000');
        setListingPrice('16000');
      }
    } else {
      setBodyType(lastCarBodyType);
      if (!priceEditedManually) {
        setFipePrice('95000');
        setListingPrice('95000');
      }
    }
  };

  const handleFipeChange = (val: string) => {
    setPriceEditedManually(true);
    setFipePrice(val);
    if (!listingEditedManually) {
      setListingPrice(val);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const missing: string[] = [];
    if (!brand.trim()) missing.push('Marca');
    if (!model.trim()) missing.push('Modelo');
    if (parsedFipePrice <= 0 || parsedListingPrice <= 0) missing.push('Valor do veículo');
    if (!ownerName.trim()) missing.push('Seu nome completo');
    if (ownerPhone.replace(/\D/g, '').length < 10) missing.push('Seu WhatsApp com DDD');
    if (!agreedTerms) missing.push('Autorização de contato');

    if (missing.length > 0) {
      setFormError(`Falta preencher: ${missing.join(', ')}.`);
      return;
    }

    setFormError(null);

    const finalListingPrice = parsedListingPrice;

    const { cleanedText } = sanitizePublicDescription(notes);
    const parsedHighlights = mergeHighlightsAndExtraText(
      selectedHighlightOptions,
      cleanedText
    );

    const highlights =
      parsedHighlights.length > 0
        ? parsedHighlights
        : [
            'Veículo particular cadastrado diretamente pelo proprietário',
            ...(hasInspection ? ['Laudo cautelar informado pelo proprietário'] : []),
            'Elegível para financiamento bancário em até 60x',
          ];

    const acceptsTradeIn = negotiationPreference === 'troca_moto_carro';
    const parsedTradeInMax = acceptsTradeIn
      ? Math.max(0, Number(tradeInMaxValue) || 0)
      : undefined;

    const negotiationLabel = formatNegotiationSummary({
      acceptsTradeIn,
      negotiationPreference,
      tradeInAcceptedTypes: acceptsTradeIn ? tradeInAcceptedTypes : undefined,
      tradeInMaxValue: parsedTradeInMax && parsedTradeInMax > 0 ? parsedTradeInMax : undefined,
    });

    const uploadedPhotos = buildVehiclePhotosArray(bodyType, photosBySlot);
    const coverImageUrl = uploadedPhotos[0]?.dataUrl ?? '';

    onSubmitVehicle({
      brand: brand.trim(),
      model: model.trim(),
      version: version.trim() || 'Versão Completa',
      year: Number(year) || 2022,
      mileage: Number(mileage.replace(/\D/g, '')) || 35000,
      transmission,
      fuel,
      color: color.trim() || 'Não informada',
      bodyType,
      city: city.trim() || profile.city,
      highlights,
      imageUrl: coverImageUrl,
      photos: uploadedPhotos.length > 0 ? uploadedPhotos : undefined,
      ownerName: ownerName.trim(),
      ownerPhone: ownerPhone.trim(),
      fipePrice: parsedFipePrice,
      listingPrice: finalListingPrice,
      commissionType: profile.defaultCommissionType,
      commissionValue: profile.defaultCommissionValue,
      hasInspection,
      acceptsTradeIn,
      negotiationPreference,
      tradeInAcceptedTypes: acceptsTradeIn ? tradeInAcceptedTypes : undefined,
      tradeInMaxValue: parsedTradeInMax && parsedTradeInMax > 0 ? parsedTradeInMax : undefined,
    });

    const summaryTitle = `${brand.trim()} ${model.trim()} ${year}`;
    setSubmittedTitle(summaryTitle);
    setSubmittedWhatsappText(
      `Olá! Cadastrei meu veículo para consignação na ${profile.brandName}:\n- Veículo: ${summaryTitle} (${version.trim() || 'Versão Completa'})\n- Km: ${mileage || 'A informar'} | Câmbio: ${transmission} | Cidade: ${city.trim() || profile.city}\n- Tabela FIPE (referência): ${formatBRL(parsedFipePrice)}\n- Valor pedido no anúncio: ${formatBRL(finalListingPrice)}\n- Negociação: ${negotiationLabel}\n- Fotos anexadas no site: ${uploadedPhotos.length} foto(s)\n- Líquido estimado após comissão: ${formatBRL(estimatedOwnerNet)}\n- Proprietário: ${ownerName.trim()} (${ownerPhone.trim()})`
    );
    setContactSaved(false);
    setBrand('');
    setModel('');
    setVersion('');
    setMileage('');
    setColor('');
    setNotes('');
    setSelectedHighlightOptions([]);
    setHasInspection(false);
    setPhotosBySlot({});
    setListingEditedManually(false);
    setAgreedTerms(true);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 lg:py-14 space-y-6 sm:space-y-8">
      {/* Compact Mobile/Tablet Intro Header */}
      <div className="lg:hidden space-y-2">
        <p className="text-xs font-medium text-blue-700">
          Anúncio grátis · Carro ou Moto particular
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 leading-tight [text-wrap:balance]">
          Cadastre seu veículo em 4 passos simples
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          O veículo continua na sua garagem. Nós divulgamos, conseguimos financiamento para o comprador e você só paga comissão (5%) se vendermos.
        </p>
      </div>

      {/* Main Split: On mobile/tablet, the registration form comes FIRST; on desktop, side-by-side */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-start">
        <div className="order-2 lg:order-1 lg:col-span-6 space-y-6">
          <div className="hidden lg:block space-y-4">
            <p className="text-xs font-medium text-blue-700">
              Anúncio grátis para carro ou moto particular
            </p>
            <h1 className="font-display text-4xl xl:text-5xl font-bold tracking-tight text-slate-950 leading-[1.08] [text-wrap:balance]">
              Venda seu carro ou moto particular mais rápido oferecendo financiamento
            </h1>
            <p className="text-base text-slate-600 leading-relaxed">
              A maioria dos compradores precisa financiar — e quem anuncia sozinho perde essas vendas ou aceita ofertas muito abaixo da tabela em garagens. Nós anunciamos, filtramos compradores e aprovamos o financiamento enquanto o veículo fica com você.
            </p>
          </div>

          {/* 3 Editorial Numbered Pillars */}
          <div className="pt-4 border-t border-slate-200 space-y-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-950">
                01. O veículo continua na sua garagem
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Você não precisa deixar o carro parado em pátio de loja. Só agendamos visita quando o comprador já está qualificado ou com crédito aprovado.
              </p>
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-950">
                02. Comprador financia e você recebe à vista
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Cuidamos de toda a simulação e aprovação nos bancos parceiros. No fechamento, o valor combinado cai à vista direto na sua conta.
              </p>
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-950">
                03. Valor combinado direto com você e comissão inclusa na venda
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Usamos a Tabela FIPE como referência de mercado, mas você informa o valor que deseja pedir no seu veículo. Nossa comissão está inclusa na venda e só existe se fecharmos negócio. Para eventuais trocas, negociamos a diferença ou volta adequada.
              </p>
            </div>
          </div>

          {/* Interactive Comparison: Dealership vs Virtual Consignment */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-950">
                Compare quanto fica no seu bolso vendendo com a gente
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Arraste o valor do seu veículo para comparar com o repasse comum de garagem.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="fipe-slider" className="font-medium text-slate-600">
                  Valor de referência (Tabela FIPE — a partir de R$ 5.000)
                </label>
                <span className="font-mono tabular-nums text-sm font-bold text-slate-950">
                  {formatBRL(fipeReference)}
                </span>
              </div>
              <input
                id="fipe-slider"
                type="range"
                min={5000}
                max={300000}
                step={500}
                value={fipeReference}
                onChange={(e) => setFipeReference(Number(e.target.value))}
                className="w-full accent-blue-700 cursor-pointer"
              />
              <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-400 mt-1">
                <span>R$ 5.000 (motos e carros)</span>
                <span>R$ 300.000</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
              <div>
                <p className="text-xs text-slate-500">Repasse comum em loja (~80% FIPE)</p>
                <p className="font-mono tabular-nums text-xl font-semibold text-slate-700 mt-1">
                  {formatBRL(dealerTradeOffer)}
                </p>
              </div>
              <div>
                <p className="text-xs text-emerald-800 font-medium">
                  Venda na Tabela FIPE (líquido após comissão)
                </p>
                <p className="font-mono tabular-nums text-xl font-bold text-emerald-700 mt-1">
                  {formatBRL(consignmentOwnerNet)}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 pt-3 border-t border-slate-100">
              Diferença estimada a seu favor:{' '}
              <span className="font-mono tabular-nums font-bold text-slate-950">
                +{formatBRL(ownerAdvantage)}
              </span>{' '}
              vendendo no preço justo da FIPE com financiamento para o comprador.
            </p>
          </div>
        </div>

        {/* Right Column (First on Mobile): Private Owner Vehicle Registration Form */}
        <div className="order-1 lg:order-2 lg:col-span-6 bg-white border border-slate-200 rounded-xl p-4 sm:p-6 lg:p-8">
          {submittedTitle ? (
            <div className="py-6 space-y-5">
              <div className="w-11 h-11 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
                <Check className="w-5 h-5" />
              </div>
              <div className="space-y-2">
                <h2 className="font-display text-2xl font-bold text-slate-950">
                  Pronto! Recebemos seu anúncio
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Os dados de <strong className="text-slate-900">{submittedTitle}</strong> já foram enviados para a equipe da <strong>{profile.brandName}</strong>. Agora toque no botão verde abaixo para avisar a gente no WhatsApp e agilizar a publicação.
                </p>
              </div>
              <div className="space-y-2.5 pt-2">
                <a
                  href={buildWhatsAppHref(profile.whatsappNumber, submittedWhatsappText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  1. Enviar resumo no WhatsApp agora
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
                    ? 'Contato baixado — toque para salvar na agenda'
                    : '2. Salvar nosso WhatsApp para ver no Status'}
                </button>
                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setSubmittedTitle(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                  >
                    Cadastrar outro veículo
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('vitrine')}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                  >
                    Voltar para a vitrine
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-6">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-950">
                  Cadastre seu veículo gratuitamente
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Siga os 4 passos abaixo (leva menos de 2 minutos). Seu WhatsApp fica privado.
                </p>
              </div>

              {/* STEP 1: Vehicle basics */}
              <div className="space-y-4">
                <p className="text-xs font-semibold text-blue-700">
                  Passo 1 de 4 · Qual é o seu veículo?
                </p>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleSelectVehicleKind('carro')}
                    className={`flex items-center justify-center gap-2 py-3 px-4 rounded-lg border text-sm font-semibold transition-colors cursor-pointer ${
                      !isMoto
                        ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Car className="w-4 h-4" />
                    Carro
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectVehicleKind('moto')}
                    className={`flex items-center justify-center gap-2 py-3 px-4 rounded-lg border text-sm font-semibold transition-colors cursor-pointer ${
                      isMoto
                        ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Bike className="w-4 h-4" />
                    Moto
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="s-brand" className="block text-xs font-semibold text-slate-800 mb-1">
                      Marca *
                    </label>
                    <input
                      id="s-brand"
                      type="text"
                      required
                      value={brand}
                      onChange={(e) => {
                        setBrand(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder={isMoto ? 'Ex.: Honda, Yamaha' : 'Ex.: Volkswagen, Fiat, Honda'}
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                    />
                  </div>
                  <div>
                    <label htmlFor="s-model" className="block text-xs font-semibold text-slate-800 mb-1">
                      Modelo *
                    </label>
                    <input
                      id="s-model"
                      type="text"
                      required
                      value={model}
                      onChange={(e) => {
                        setModel(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder={isMoto ? 'Ex.: Biz 125, CG 160, Bros' : 'Ex.: Gol, Onix, Corolla, T-Cross'}
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label htmlFor="s-version" className="block text-xs font-medium text-slate-700 mb-1">
                      Versão / Motor <span className="text-slate-400 font-normal">(opcional)</span>
                    </label>
                    <input
                      id="s-version"
                      type="text"
                      value={version}
                      onChange={(e) => setVersion(e.target.value)}
                      placeholder={isMoto ? 'Ex.: 125 Flex / Partida elétrica' : 'Ex.: 1.6 Completo / 2.0 Automático'}
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                    />
                  </div>
                  <div>
                    <label htmlFor="s-year" className="block text-xs font-semibold text-slate-800 mb-1">
                      Ano *
                    </label>
                    <input
                      id="s-year"
                      type="number"
                      min={2000}
                      max={2027}
                      required
                      value={year}
                      onChange={(e) => setYear(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                    />
                  </div>
                </div>

              <div className={`grid gap-3 ${isMoto ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 md:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4'}`}>
                <div>
                  <label htmlFor="s-km" className="block text-xs font-medium text-slate-700 mb-1">
                    Quilometragem
                  </label>
                  <input
                    id="s-km"
                    type="number"
                    min={0}
                    value={mileage}
                    onChange={(e) => setMileage(e.target.value)}
                    placeholder={isMoto ? '18000' : '45000'}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
                {!isMoto && (
                  <div>
                    <label htmlFor="s-body" className="block text-xs font-medium text-slate-700 mb-1">
                      Carroceria
                    </label>
                    <select
                      id="s-body"
                      value={bodyType}
                      onChange={(e) => {
                        const next = e.target.value as Exclude<BodyType, 'Moto'>;
                        setBodyType(next);
                        setLastCarBodyType(next);
                      }}
                      className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                    >
                      <option value="SUV">SUV</option>
                      <option value="Sedan">Sedan</option>
                      <option value="Hatch">Hatch</option>
                      <option value="Picape">Picape</option>
                      <option value="Caminhão">Caminhão</option>
                    </select>
                  </div>
                )}
                <div>
                  <label htmlFor="s-trans" className="block text-xs font-medium text-slate-700 mb-1">
                    Câmbio
                  </label>
                  <select
                    id="s-trans"
                    value={transmission}
                    onChange={(e) => setTransmission(e.target.value as 'Automático' | 'CVT' | 'Manual')}
                    className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  >
                    <option value="Manual">Manual</option>
                    <option value="Automático">Automático</option>
                    <option value="CVT">CVT</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="s-fuel" className="block text-xs font-medium text-slate-700 mb-1">
                    Combustível
                  </label>
                  <select
                    id="s-fuel"
                    value={fuel}
                    onChange={(e) => setFuel(e.target.value as 'Flex' | 'Gasolina' | 'Híbrido' | 'Diesel')}
                    className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  >
                    <option value="Flex">Flex</option>
                    <option value="Gasolina">Gasolina</option>
                    <option value="Híbrido">Híbrido</option>
                    <option value="Diesel">Diesel</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="s-color" className="block text-xs font-medium text-slate-700 mb-1">
                    Cor
                  </label>
                  <input
                    id="s-color"
                    type="text"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    placeholder="Ex.: Prata, Branco Pérola"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
                <div>
                  <label htmlFor="s-city" className="block text-xs font-medium text-slate-700 mb-1">
                    Cidade / UF
                  </label>
                  <input
                    id="s-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
              </div>
              </div>

              {/* STEP 2: Vehicle Pricing Block */}
              <div className="pt-5 border-t border-slate-200 space-y-3">
                <p className="text-xs font-semibold text-blue-700">
                  Passo 2 de 4 · Valor do veículo
                </p>
                <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Informe a referência da FIPE e o valor que você quer pedir
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Não sabe o valor exato da Tabela FIPE? Coloque um valor aproximado que conferimos para você. Nossa comissão ({profile.defaultCommissionType === 'percent' ? `${profile.defaultCommissionValue}%` : formatBRL(profile.defaultCommissionValue)}) só é paga se a venda for fechada.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="s-fipe" className="block text-xs font-semibold text-slate-800 mb-1">
                        Valor na Tabela FIPE (R$) *
                      </label>
                      <input
                        id="s-fipe"
                        type="number"
                        min={5000}
                        step={500}
                        required
                        value={fipePrice}
                        onChange={(e) => handleFipeChange(e.target.value)}
                        className="w-full px-3 py-2 text-base font-mono tabular-nums font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                      />
                    </div>
                    <div>
                      <label htmlFor="s-listing" className="block text-xs font-semibold text-slate-800 mb-1">
                        Valor que quer anunciar (R$) *
                      </label>
                      <input
                        id="s-listing"
                        type="number"
                        min={5000}
                        step={500}
                        required
                        value={listingPrice}
                        onChange={(e) => {
                          setListingEditedManually(true);
                          setListingPrice(e.target.value);
                        }}
                        className="w-full px-3 py-2 text-base font-mono tabular-nums font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-slate-600 pt-2 border-t border-slate-200">
                    <div>
                      <span className="block text-slate-500">Valor do anúncio</span>
                      <strong className="font-mono tabular-nums text-blue-700">
                        {formatBRL(effectiveListingPrice)}
                      </strong>
                    </div>
                  <div>
                    <span className="block text-slate-500">
                      Comissão inclusa (
                      {profile.defaultCommissionType === 'percent'
                        ? `${profile.defaultCommissionValue}%`
                        : formatBRL(profile.defaultCommissionValue)}
                      )
                    </span>
                    <strong className="font-mono tabular-nums text-slate-900">
                      {formatBRL(estimatedCommission)}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-slate-500">Você recebe (estimado)</span>
                    <strong className="font-mono tabular-nums text-emerald-700">
                      {formatBRL(estimatedOwnerNet)}
                    </strong>
                  </div>
                </div>
                </div>
              </div>

              {/* STEP 3: Guided Angle-by-Angle Photo Uploader */}
              <div className="pt-5 border-t border-slate-200 space-y-3">
                <p className="text-xs font-semibold text-blue-700">
                  Passo 3 de 4 · Fotos do veículo
                </p>
                <PhotoAngleUploader
                  bodyType={bodyType}
                  brokerWhatsapp={profile.whatsappNumber}
                  photosBySlot={photosBySlot}
                  onChange={setPhotosBySlot}
                />
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-slate-700">
                  Descrição e itens do veículo <span className="text-slate-400 font-normal">(marque as opções abaixo)</span>
                </label>
                <VehicleHighlightsCheckboxes
                  selected={selectedHighlightOptions}
                  onChange={setSelectedHighlightOptions}
                />
                <label htmlFor="s-notes" className="block text-xs font-medium text-slate-700 pt-1">
                  Observações extras <span className="text-slate-400 font-normal">(opcional)</span>
                </label>
                <textarea
                  id="s-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex.: Único dono, pneus novos, revisões na concessionária..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
                <p className="text-[11px] text-slate-500">
                  Para segurança da negociação, telefones, WhatsApp, @perfis e placas nas fotos ou no texto são ocultados automaticamente na vitrine.
                </p>
              </div>

              {/* STEP 4: Trade-in preference & Contact */}
              <div className="pt-5 border-t border-slate-200 space-y-4">
                <p className="text-xs font-semibold text-blue-700">
                  Passo 4 de 4 · Aceita troca e seu WhatsApp
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="s-owner" className="block text-xs font-semibold text-slate-800 mb-1">
                      Seu nome completo *
                    </label>
                    <input
                      id="s-owner"
                      type="text"
                      required
                      value={ownerName}
                      onChange={(e) => {
                        setOwnerName(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="Como podemos te chamar"
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                    />
                  </div>
                  <div>
                    <label htmlFor="s-phone" className="block text-xs font-semibold text-slate-800 mb-1">
                      Seu WhatsApp (com DDD) *
                    </label>
                    <input
                      id="s-phone"
                      type="tel"
                      inputMode="tel"
                      required
                      value={ownerPhone}
                      onChange={(e) => {
                        setOwnerPhone(formatPhoneInput(e.target.value));
                        if (formError) setFormError(null);
                      }}
                      placeholder="(63) 99999-0000"
                      className="w-full px-3 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                    />
                  </div>
                </div>
              </div>

              {/* Negotiation Preference: Trade-in up to X value OR Cash-only sale */}
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Como você prefere negociar?
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Escolha se aceita pegar moto ou carro de menor valor na troca ou se prefere somente venda.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNegotiationPreference('troca_moto_carro')}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      negotiationPreference === 'troca_moto_carro'
                        ? 'bg-white border-blue-700 ring-1 ring-blue-700'
                        : 'bg-white border-slate-200 hover:bg-slate-100/60'
                    }`}
                  >
                    <p className="text-xs font-semibold text-slate-950">
                      Pego moto ou carro até X valor
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Facilita a negociação com volta em dinheiro ou financiamento
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNegotiationPreference('somente_venda')}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      negotiationPreference === 'somente_venda'
                        ? 'bg-white border-blue-700 ring-1 ring-blue-700'
                        : 'bg-white border-slate-200 hover:bg-slate-100/60'
                    }`}
                  >
                    <p className="text-xs font-semibold text-slate-950">
                      Somente venda (analiso propostas à vista)
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Não pega troca; pagamento à vista ou via financiamento
                    </p>
                  </button>
                </div>

                {negotiationPreference === 'troca_moto_carro' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                    <div>
                      <label htmlFor="s-trade-type" className="block text-xs font-medium text-slate-700 mb-1">
                        O que você aceita na troca?
                      </label>
                      <select
                        id="s-trade-type"
                        value={tradeInAcceptedTypes}
                        onChange={(e) =>
                          setTradeInAcceptedTypes(e.target.value as TradeInVehicleType)
                        }
                        className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                      >
                        <option value="Moto ou Carro">Moto ou Carro</option>
                        <option value="Somente Moto">Somente Moto</option>
                        <option value="Somente Carro">Somente Carro</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="s-trade-max" className="block text-xs font-medium text-slate-700 mb-1">
                        Até qual valor na troca? (R$)
                      </label>
                      <input
                        id="s-trade-max"
                        type="number"
                        min={3000}
                        step={1000}
                        value={tradeInMaxValue}
                        onChange={(e) => setTradeInMaxValue(e.target.value)}
                        placeholder="Ex.: 30000"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2.5 text-xs text-slate-700">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasInspection}
                    onChange={(e) => setHasInspection(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                  />
                  <span>Tenho laudo cautelar aprovado (opcional — marque somente se já possuir)</span>
                </label>
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={agreedTerms}
                    onChange={(e) => setAgreedTerms(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                  />
                  <span>
                    Autorizo o contato da <strong>{profile.brandName}</strong> para divulgar meu veículo sem custo. A comissão só existe se a venda for fechada por nós.
                  </span>
                </label>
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

              <button
                type="submit"
                className="w-full py-3.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
              >
                Enviar meu anúncio grátis
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
