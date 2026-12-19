import { useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { AlertCircle, Bike, Car, Check, MessageCircle, UserPlus } from 'lucide-react';
import type {
  BrokerProfile,
  BuyerLead,
  BuyerTradeInKind,
  CreditOperationType,
  IncomeProfile,
  Vehicle,
} from '../types';
import { PartnerBanksBanner } from './PartnerBanksBanner';
import {
  buildWhatsAppHref,
  calculateListingPrice,
  downloadBrokerVCard,
  formatBRL,
  formatCPFInput,
  formatDateInput,
  formatPhoneInput,
} from '../utils/formatters';

interface FinancingViewProps {
  vehicles: Vehicle[];
  profile: BrokerProfile;
  onCreateLead: (lead: Omit<BuyerLead, 'id' | 'createdAt' | 'stage'>) => void;
}

const TERM_OPTIONS = [12, 24, 36, 48, 60];
const INCOME_OPTIONS: IncomeProfile[] = [
  'CLT',
  'Autônomo / MEI',
  'Empresário',
  'Aposentado / Pensionista',
];

export function FinancingView({
  vehicles,
  profile,
  onCreateLead,
}: FinancingViewProps) {
  const publishedVehicles = useMemo(
    () => vehicles.filter((v) => v.status === 'published'),
    [vehicles]
  );

  const [operationType, setOperationType] = useState<CreditOperationType>('Financiamento');
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(
    publishedVehicles[0]?.id ?? 'custom'
  );
  const [customPrice, setCustomPrice] = useState(90000);
  const initialBasePrice = publishedVehicles[0]
    ? calculateListingPrice(publishedVehicles[0])
    : 90000;
  const [downPayment, setDownPayment] = useState<number>(
    Math.round((initialBasePrice * 0.3) / 500) * 500
  );

  // Refinancing fields
  const [ownVehicleDesc, setOwnVehicleDesc] = useState('');
  const [ownVehicleValue, setOwnVehicleValue] = useState(80000);
  const [refinanceDesiredAmount, setRefinanceDesiredAmount] = useState(40000);

  const [months, setMonths] = useState(48);
  const [hasCnh, setHasCnh] = useState(true);
  const [incomeProfile, setIncomeProfile] = useState<IncomeProfile | ''>('');

  // Required real simulation fields
  const [buyerName, setBuyerName] = useState('');
  const [buyerCpf, setBuyerCpf] = useState('');
  const [buyerBirthDate, setBuyerBirthDate] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [hasTradeIn, setHasTradeIn] = useState(false);
  const [tradeInKind, setTradeInKind] = useState<BuyerTradeInKind>('Moto');
  const [tradeInValue, setTradeInValue] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<
    'name' | 'phone' | 'income' | 'cpf' | 'dob' | 'tradeIn' | null
  >(null);
  const [submitted, setSubmitted] = useState(false);
  const [contactSaved, setContactSaved] = useState(false);
  const capturedSignatureRef = useRef<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);
  const incomeSelectRef = useRef<HTMLSelectElement | null>(null);
  const cpfInputRef = useRef<HTMLInputElement | null>(null);
  const dobInputRef = useRef<HTMLInputElement | null>(null);
  const tradeInInputRef = useRef<HTMLInputElement | null>(null);

  const selectedVehicle =
    publishedVehicles.find((v) => v.id === selectedVehicleId) ?? null;

  const isRefinancing = operationType === 'Refinanciamento';
  const vehiclePrice = isRefinancing
    ? ownVehicleValue
    : selectedVehicle
      ? calculateListingPrice(selectedVehicle)
      : customPrice;

  const recommendedDownPayment = Math.round((vehiclePrice * 0.3) / 500) * 500;
  const maxDownPayment = Math.round((vehiclePrice * 0.8) / 500) * 500;
  const clampedDownPayment = isRefinancing
    ? 0
    : Math.min(Math.max(downPayment, 0), maxDownPayment);
  const downPaymentPercent =
    !isRefinancing && vehiclePrice > 0
      ? Math.round((clampedDownPayment / vehiclePrice) * 100)
      : 0;
  const isBelowRecommended = !isRefinancing && clampedDownPayment < recommendedDownPayment;
  const maxRefinanceAmount = Math.round((ownVehicleValue * 0.7) / 500) * 500;
  const clampedRefinanceAmount = Math.min(
    Math.max(refinanceDesiredAmount, 2000),
    Math.max(2000, maxRefinanceAmount)
  );
  const financedAmount = isRefinancing
    ? clampedRefinanceAmount
    : Math.max(0, vehiclePrice - clampedDownPayment);

  const handleSelectVehicle = (nextId: string) => {
    setSelectedVehicleId(nextId);
    setSubmitted(false);
    const nextVehicle = publishedVehicles.find((v) => v.id === nextId);
    const nextPrice = nextVehicle ? calculateListingPrice(nextVehicle) : customPrice;
    setDownPayment(Math.round((nextPrice * 0.3) / 500) * 500);
  };

  const vehicleTitle = isRefinancing
    ? `Refinanciamento — ${ownVehicleDesc.trim() || `Veículo próprio (${formatBRL(ownVehicleValue)})`}`
    : selectedVehicle
      ? `${selectedVehicle.brand} ${selectedVehicle.model} ${selectedVehicle.version} ${selectedVehicle.year}`
      : `Faixa de veículo desejada (${formatBRL(customPrice)})`;

  const parsedTradeInValue = Math.max(0, Number(tradeInValue) || 0);
  const tradeInSummaryText = hasTradeIn
    ? `${tradeInKind}${parsedTradeInValue > 0 ? ` no valor de ${formatBRL(parsedTradeInValue)}` : ' (valor a informar)'}`
    : '';

  const whatsappText = isRefinancing
    ? `Olá! Quero solicitar simulação de REFINANCIAMENTO pela ${profile.brandName}:
- Meu veículo: ${ownVehicleDesc.trim() || 'Veículo próprio'} (valor est. ${formatBRL(ownVehicleValue)})
- Valor desejado: ${formatBRL(financedAmount)} em ${months}x
- Nome completo: ${buyerName}
- CPF: ${buyerCpf}
- Data de nascimento: ${buyerBirthDate}
- Telefone: ${buyerPhone}
- CNH: ${hasCnh ? 'Sim' : 'Não'} | Renda: ${incomeProfile}`
    : `Olá! Quero solicitar simulação de FINANCIAMENTO pela ${profile.brandName}:
- Veículo: ${vehicleTitle} (${formatBRL(vehiclePrice)})
- Entrada pretendida: ${clampedDownPayment > 0 ? `${formatBRL(clampedDownPayment)} (${downPaymentPercent}%)` : 'Sem entrada (0%)'}
- Saldo aproximado a financiar: ${formatBRL(financedAmount)} (${months}x)
- Nome completo: ${buyerName}
- CPF: ${buyerCpf}
- Data de nascimento: ${buyerBirthDate}
- Telefone: ${buyerPhone}
- CNH: ${hasCnh ? 'Sim' : 'Não'} | Renda: ${incomeProfile}${hasTradeIn ? `\n- Veículo para dar de entrada: ${tradeInSummaryText}` : ''}`;

  const validateSimulationFields = (): IncomeProfile | null => {
    const cleanName = buyerName.trim();
    const phoneDigits = buyerPhone.replace(/\D/g, '');
    const cpfDigits = buyerCpf.replace(/\D/g, '');
    const dobDigits = buyerBirthDate.replace(/\D/g, '');

    if (cleanName.length < 2) {
      setFormError('Digite seu nome completo conforme o documento.');
      setInvalidField('name');
      nameInputRef.current?.focus();
      nameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return null;
    }
    if (cpfDigits.length < 11) {
      setFormError('Digite os 11 números do seu CPF.');
      setInvalidField('cpf');
      cpfInputRef.current?.focus();
      cpfInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return null;
    }
    if (dobDigits.length < 8) {
      setFormError('Digite sua data de nascimento completa (DD/MM/AAAA).');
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
    if (phoneDigits.length < 10) {
      setFormError('Digite seu WhatsApp com DDD para enviarmos o resultado.');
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
    if (!isRefinancing && hasTradeIn && parsedTradeInValue <= 0) {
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

    const tradeInNotePrefix =
      !isRefinancing && hasTradeIn ? `Entrada com ${tradeInSummaryText}. ` : '';

    const phoneDigits = buyerPhone.replace(/\D/g, '');
    capturedSignatureRef.current = `${vehicleTitle}:${phoneDigits}:form`;

    onCreateLead({
      name: buyerName.trim(),
      cpf: buyerCpf.trim(),
      birthDate: buyerBirthDate.trim(),
      phone: buyerPhone.trim(),
      operationType,
      vehicleId: isRefinancing ? null : selectedVehicle?.id ?? null,
      vehicleTitle,
      vehiclePrice,
      downPayment: clampedDownPayment,
      financedAmount,
      months,
      hasCnh,
      incomeProfile: validIncome,
      hasTradeIn: isRefinancing ? false : hasTradeIn,
      tradeInKind: !isRefinancing && hasTradeIn ? tradeInKind : undefined,
      tradeInValue:
        !isRefinancing && hasTradeIn && parsedTradeInValue > 0 ? parsedTradeInValue : undefined,
      captureChannel: 'formulario_financiamento',
      capturedAt: new Date().toISOString(),
      notes:
        notes.trim() ||
        (isRefinancing
          ? `Solicitação de refinanciamento do próprio veículo (${formatBRL(financedAmount)} em ${months}x). Aguardando simulação nos bancos.`
          : isBelowRecommended
            ? `${tradeInNotePrefix}Pré-análise com entrada de ${downPaymentPercent}% (abaixo da base de 30%). Avaliar aprovação no CPF ou sugerir veículo compatível.`
            : `${tradeInNotePrefix}Pré-análise enviada com entrada de ${downPaymentPercent}% (base recomendada de 30%+).`),
    });
    setSubmitted(true);
  };

  const handleWhatsAppClick = (e: MouseEvent<HTMLAnchorElement>) => {
    const validIncome = validateSimulationFields();
    if (!validIncome) {
      e.preventDefault();
      return;
    }

    const phoneDigits = buyerPhone.replace(/\D/g, '');
    const sig = `${vehicleTitle}:${phoneDigits}`;
    if (!capturedSignatureRef.current || !capturedSignatureRef.current.startsWith(sig)) {
      capturedSignatureRef.current = `${sig}:wa`;
      const tradeInNotePrefix =
        !isRefinancing && hasTradeIn ? `Entrada com ${tradeInSummaryText}. ` : '';
      onCreateLead({
        name: buyerName.trim(),
        cpf: buyerCpf.trim(),
        birthDate: buyerBirthDate.trim(),
        phone: buyerPhone.trim(),
        operationType,
        vehicleId: isRefinancing ? null : selectedVehicle?.id ?? null,
        vehicleTitle,
        vehiclePrice,
        downPayment: clampedDownPayment,
        financedAmount,
        months,
        hasCnh,
        incomeProfile: validIncome,
        hasTradeIn: isRefinancing ? false : hasTradeIn,
        tradeInKind: !isRefinancing && hasTradeIn ? tradeInKind : undefined,
        tradeInValue:
          !isRefinancing && hasTradeIn && parsedTradeInValue > 0 ? parsedTradeInValue : undefined,
        captureChannel: 'whatsapp_financiamento',
        capturedAt: new Date().toISOString(),
        notes:
          notes.trim() ||
          `${tradeInNotePrefix}Simulação enviada pelo WhatsApp na página de financiamento (${months}x · entrada ${downPaymentPercent}%).`,
      });
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 lg:py-14 space-y-8 sm:space-y-10">
      <div className="max-w-3xl space-y-3">
        <p className="text-xs font-medium text-blue-400">
          {profile.brandName} · Financiamento e Refinanciamento
        </p>
        <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
          Simule seu financiamento ou refinanciamento em 2 passos
        </h1>
        <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
          Não mostramos parcelas inventadas: a parcela real depende do seu CPF. Escolha os valores no Passo 1 e preencha seus dados obrigatórios no Passo 2 que simulamos nos bancos e enviamos o valor certinho no seu WhatsApp.
        </p>
      </div>

      {/* Partner Banks Logos Strip */}
      <PartnerBanksBanner compact />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Left: Operation & Vehicle Parameters */}
        <div className="lg:col-span-7 bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-6 lg:p-8 space-y-6">
          <div>
            <p className="text-xs font-semibold text-blue-400">
              Passo 1 de 2 · O que você precisa?
            </p>
            <h2 className="font-display text-xl font-bold text-white mt-1">
              Escolha o tipo de simulação e o valor
            </h2>
          </div>

          {/* Operation Type Switch: Financiamento vs Refinanciamento */}
          <div>
            <p className="text-xs font-semibold text-zinc-300 mb-2">O que você quer fazer?</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-1 bg-zinc-900 rounded-lg">
              {(['Financiamento', 'Refinanciamento'] as CreditOperationType[]).map((op) => (
                <button
                  key={op}
                  type="button"
                  onClick={() => {
                    setOperationType(op);
                    setSubmitted(false);
                  }}
                  className={`py-2.5 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    operationType === op
                      ? 'bg-zinc-700 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {op === 'Financiamento'
                    ? 'Financiamento (comprar carro ou moto)'
                    : 'Refinanciamento (dinheiro usando meu veículo)'}
                </button>
              ))}
            </div>
          </div>

          {isRefinancing ? (
            <div className="space-y-5">
              <div>
                <label htmlFor="ref-car" className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  Qual é o seu veículo atual (marca, modelo e ano)?
                </label>
                <input
                  id="ref-car"
                  type="text"
                  value={ownVehicleDesc}
                  onChange={(e) => setOwnVehicleDesc(e.target.value)}
                  placeholder="Ex.: Honda CG 160 2023 ou Civic EXL 2020 quitado"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#121215] border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="ref-car-value" className="font-medium text-zinc-400">
                    Valor aproximado do seu veículo (FIPE — a partir de R$ 5.000)
                  </label>
                  <span className="font-mono tabular-nums font-bold text-white">
                    {formatBRL(ownVehicleValue)}
                  </span>
                </div>
                <input
                  id="ref-car-value"
                  type="range"
                  min={5000}
                  max={250000}
                  step={500}
                  value={ownVehicleValue}
                  onChange={(e) => {
                    const nextVal = Number(e.target.value);
                    setOwnVehicleValue(nextVal);
                    const nextCap = Math.round((nextVal * 0.7) / 500) * 500;
                    if (refinanceDesiredAmount > nextCap) {
                      setRefinanceDesiredAmount(Math.max(2000, nextCap));
                    }
                  }}
                  className="w-full accent-blue-700 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="ref-amount" className="font-medium text-zinc-400">
                    Quanto você precisa levantar no refinanciamento?
                  </label>
                  <span className="font-mono tabular-nums font-bold text-blue-400">
                    {formatBRL(clampedRefinanceAmount)}
                  </span>
                </div>
                <input
                  id="ref-amount"
                  type="range"
                  min={2000}
                  max={Math.max(3500, maxRefinanceAmount)}
                  step={500}
                  value={clampedRefinanceAmount}
                  onChange={(e) => setRefinanceDesiredAmount(Number(e.target.value))}
                  className="w-full accent-blue-700 cursor-pointer"
                />
                <p className="text-[11px] text-zinc-400 mt-1">
                  Crédito com garantia do seu veículo (até 70% da FIPE conforme ano e análise bancária).
                </p>
              </div>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="fin-vehicle" className="block text-xs font-semibold text-zinc-300 mb-2">
                  Veículo de interesse ou faixa de valor
                </label>
                <select
                  id="fin-vehicle"
                  value={selectedVehicleId}
                  onChange={(e) => handleSelectVehicle(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#121215] border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                >
                  {publishedVehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.brand} {v.model} {v.version} ({v.year}) — {formatBRL(calculateListingPrice(v))}
                    </option>
                  ))}
                  <option value="custom">Outro veículo / informar faixa de valor</option>
                </select>
              </div>

              {selectedVehicleId === 'custom' && (
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <label htmlFor="fin-custom-price" className="font-medium text-zinc-400">
                      Faixa de valor do veículo procurado (carros e motos a partir de R$ 5.000)
                    </label>
                    <span className="font-mono tabular-nums font-bold text-white">
                      {formatBRL(customPrice)}
                    </span>
                  </div>
                  <input
                    id="fin-custom-price"
                    type="range"
                    min={5000}
                    max={300000}
                    step={500}
                    value={customPrice}
                    onChange={(e) => {
                      const nextPrice = Number(e.target.value);
                      setCustomPrice(nextPrice);
                      setDownPayment(Math.round((nextPrice * 0.3) / 500) * 500);
                    }}
                    className="w-full accent-blue-700 cursor-pointer"
                  />
                  <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-400 mt-1">
                    <span>R$ 5.000</span>
                    <span>R$ 300.000</span>
                  </div>
                </div>
              )}

              {/* Down Payment Block: 30% Bank Benchmark + Free User Input */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label htmlFor="fin-down-input" className="font-semibold text-zinc-300">
                    Quanto você deseja dar de entrada? (dinheiro, cartão ou troca)
                  </label>
                  <button
                    type="button"
                    onClick={() => setDownPayment(recommendedDownPayment)}
                    className="px-2.5 py-1 font-semibold text-blue-400 bg-blue-950/60 hover:bg-blue-900/60 border border-blue-800/80 rounded-md whitespace-nowrap cursor-pointer"
                  >
                    Usar base de 30% ({formatBRL(recommendedDownPayment)})
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  <div className="relative flex-1">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-mono text-zinc-400">
                      R$
                    </span>
                    <input
                      id="fin-down-input"
                      type="number"
                      min={0}
                      max={maxDownPayment}
                      step={500}
                      value={clampedDownPayment}
                      onChange={(e) => setDownPayment(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full pl-10 pr-4 py-2.5 text-base font-mono tabular-nums font-semibold bg-[#121215] border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                    />
                  </div>
                  <span className="font-mono tabular-nums text-sm font-semibold text-zinc-300 shrink-0 w-16 text-right">
                    {downPaymentPercent}%
                  </span>
                </div>

                <input
                  aria-label="Ajustar valor da entrada"
                  type="range"
                  min={0}
                  max={maxDownPayment}
                  step={500}
                  value={clampedDownPayment}
                  onChange={(e) => setDownPayment(Number(e.target.value))}
                  className="w-full accent-blue-700 cursor-pointer"
                />
                <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-400">
                  <span>R$ 0 (sem entrada)</span>
                  <span className="text-zinc-400 font-medium">
                    Base bancos: 30% ({formatBRL(recommendedDownPayment)})
                  </span>
                  <span>{formatBRL(maxDownPayment)}</span>
                </div>

                {isBelowRecommended && (
                  <p className="text-xs text-zinc-400 bg-zinc-900/80 border border-zinc-800 rounded-lg p-3.5 leading-relaxed">
                    Geralmente os bancos trabalham com base de{' '}
                    <strong className="font-mono tabular-nums text-zinc-100">
                      30% ({formatBRL(recommendedDownPayment)})
                    </strong>
                    , mas <strong className="text-zinc-100">você pode enviar seus dados mesmo com o valor que tem hoje</strong>. Consultamos aprovação pelo seu score ou indicamos outros veículos que se encaixem melhor na sua entrada.
                  </p>
                )}
              </div>
            </>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 sm:gap-6">
            <div>
              <p className="text-xs font-medium text-zinc-400 mb-2">Prazo pretendido</p>
              <div className="grid grid-cols-5 gap-1 p-1 bg-zinc-900 rounded-lg">
                {TERM_OPTIONS.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setMonths(term)}
                    className={`min-h-[40px] sm:min-h-0 py-2 text-xs font-mono font-semibold rounded-md transition-colors cursor-pointer ${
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
              <p className="text-xs font-medium text-zinc-400 mb-2">Você possui CNH?</p>
              <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-900 rounded-lg">
                <button
                  type="button"
                  onClick={() => setHasCnh(true)}
                  className={`min-h-[40px] sm:min-h-0 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    hasCnh ? 'bg-zinc-700 text-white' : 'text-zinc-400'
                  }`}
                >
                  Sim, possuo CNH
                </button>
                <button
                  type="button"
                  onClick={() => setHasCnh(false)}
                  className={`min-h-[40px] sm:min-h-0 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    !hasCnh ? 'bg-zinc-700 text-white' : 'text-zinc-400'
                  }`}
                >
                  Não possuo
                </button>
              </div>
            </div>
          </div>

          <div
            className={
              invalidField === 'income'
                ? 'p-3 -m-3 rounded-xl border border-red-500/80 bg-red-950/20'
                : ''
            }
          >
            <p className="text-xs font-medium text-zinc-300 mb-2">
              Como você trabalha hoje? <span className="text-red-400">*</span>
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {INCOME_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    setIncomeProfile(option);
                    if (formError) setFormError(null);
                    if (invalidField === 'income') setInvalidField(null);
                  }}
                  className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    incomeProfile === option
                      ? 'bg-blue-600 text-white border-blue-500'
                      : 'bg-[#121215] text-zinc-300 border-zinc-800 hover:bg-zinc-900/80'
                  }`}
                >
                  {option === 'CLT' ? 'Carteira assinada (CLT)' : option}
                </button>
              ))}
            </div>
          </div>

          {/* Factual Principal Summary Only — Zero Installment Amount Shown */}
          <div className="pt-6 border-t border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div>
              <p className="text-xs text-zinc-400">
                {isRefinancing ? 'Valor est. do veículo' : 'Valor do veículo'}
              </p>
              <p className="font-mono tabular-nums text-lg font-bold text-white mt-1">
                {formatBRL(vehiclePrice)}
              </p>
            </div>
            <div>
              <p className="text-xs text-zinc-400">
                {isRefinancing ? 'Modalidade' : `Sua entrada (${downPaymentPercent}%)`}
              </p>
              <p className="font-mono tabular-nums text-lg font-bold text-white mt-1">
                {isRefinancing
                  ? 'Garantia veículo'
                  : clampedDownPayment === 0
                    ? 'R$ 0'
                    : formatBRL(clampedDownPayment)}
              </p>
            </div>
            <div>
              <p className="text-xs text-zinc-400">
                {isRefinancing
                  ? `Valor desejado (${months}x)`
                  : `Valor que será financiado (${months}x)`}
              </p>
              <p className="font-mono tabular-nums text-2xl font-bold text-blue-400 mt-0.5">
                {formatBRL(financedAmount)}
              </p>
            </div>
          </div>

          <p className="text-xs text-zinc-400 leading-relaxed">
            O valor exato das parcelas só aparece depois da consulta real no seu CPF junto aos bancos ({profile.partnerBanks}). Agora preencha o Passo 2 ao lado.
          </p>
        </div>

        {/* Right: Required Personal Data Form for Real Bank Simulation */}
        <div className="lg:col-span-5 bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-6 lg:p-8">
          {submitted ? (
            <div className="space-y-5">
              <div className="w-10 h-10 rounded-lg bg-emerald-950/60 border border-emerald-800/80 flex items-center justify-center text-emerald-400">
                <Check className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-xl font-bold text-white">
                  Ficha recebida para simulação
                </h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Seus dados (nome completo, CPF, data de nascimento e telefone) já estão com a equipe da <strong>{profile.brandName}</strong>. Vamos realizar a simulação nos bancos e enviar o retorno direto para o seu WhatsApp.
                </p>
              </div>
              <div className="space-y-2.5 pt-2">
                <a
                  href={buildWhatsAppHref(profile.whatsappNumber, whatsappText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  Confirmar ficha no WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => {
                    downloadBrokerVCard(profile);
                    setContactSaved(true);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-blue-400 bg-blue-950/60 hover:bg-blue-900/60 border border-blue-800/80 rounded-lg transition-colors cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  {contactSaved
                    ? 'Contato baixado — toque para salvar'
                    : 'Salvar nosso contato para ver ofertas no Status'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSubmitted(false);
                    setContactSaved(false);
                    setBuyerName('');
                    setBuyerCpf('');
                    setBuyerBirthDate('');
                    setBuyerPhone('');
                    setIncomeProfile('');
                    setHasTradeIn(false);
                    setTradeInValue('');
                    setNotes('');
                    setInvalidField(null);
                  }}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-zinc-300 bg-[#121215] border border-zinc-700 hover:bg-zinc-900/80 rounded-lg transition-colors cursor-pointer"
                >
                  Fazer nova consulta
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-blue-400">
                  Passo 2 de 2 · Seus dados obrigatórios
                </p>
                <h2 className="font-display text-xl font-bold text-white mt-1">
                  Informe seus dados para simular
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Todos os campos marcados com <span className="text-red-400 font-semibold">*</span> (incluindo perfil de renda CLT/Autônomo) são obrigatórios para consultarmos sua aprovação nos bancos.
                </p>
              </div>

              <div>
                <label htmlFor="f-name" className="block text-xs font-semibold text-zinc-200 mb-1">
                  1. Nome completo <span className="text-red-400">*</span>
                </label>
                <input
                  id="f-name"
                  ref={nameInputRef}
                  type="text"
                  required
                  aria-invalid={invalidField === 'name'}
                  value={buyerName}
                  onChange={(e) => {
                    setBuyerName(e.target.value);
                    if (formError) setFormError(null);
                    if (invalidField === 'name') setInvalidField(null);
                  }}
                  placeholder="Nome completo conforme documento"
                  className={`w-full px-3 py-2.5 text-sm bg-zinc-900 text-white placeholder:text-zinc-500 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                    invalidField === 'name' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-zinc-700'
                  }`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="f-cpf" className="block text-xs font-semibold text-zinc-200 mb-1">
                    2. CPF <span className="text-red-400">*</span>
                  </label>
                  <input
                    id="f-cpf"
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
                    className={`w-full px-3 py-2.5 text-sm font-mono tabular-nums bg-zinc-900 text-white placeholder:text-zinc-500 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                      invalidField === 'cpf' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-zinc-700'
                    }`}
                  />
                </div>
                <div>
                  <label htmlFor="f-dob" className="block text-xs font-semibold text-zinc-200 mb-1">
                    3. Data de nascimento <span className="text-red-400">*</span>
                  </label>
                  <input
                    id="f-dob"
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
                    className={`w-full px-3 py-2.5 text-sm font-mono tabular-nums bg-zinc-900 text-white placeholder:text-zinc-500 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                      invalidField === 'dob' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-zinc-700'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="f-phone" className="block text-xs font-semibold text-zinc-200 mb-1">
                  4. Telefone / WhatsApp (com DDD) <span className="text-red-400">*</span>
                </label>
                <input
                  id="f-phone"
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
                  className={`w-full px-3 py-2.5 text-sm font-mono tabular-nums bg-zinc-900 text-white placeholder:text-zinc-500 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                    invalidField === 'phone' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-zinc-700'
                  }`}
                />
              </div>

              <div>
                <label htmlFor="f-income" className="block text-xs font-semibold text-zinc-200 mb-1">
                  5. Perfil de renda (CLT / Autônomo) <span className="text-red-400">*</span>
                </label>
                <select
                  id="f-income"
                  ref={incomeSelectRef}
                  required
                  aria-invalid={invalidField === 'income'}
                  value={incomeProfile}
                  onChange={(e) => {
                    setIncomeProfile(e.target.value as IncomeProfile);
                    if (formError) setFormError(null);
                    if (invalidField === 'income') setInvalidField(null);
                  }}
                  className={`w-full px-3 py-2.5 text-sm bg-zinc-900 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                    incomeProfile ? 'text-white' : 'text-zinc-400'
                  } ${
                    invalidField === 'income' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-zinc-700'
                  }`}
                >
                  <option value="" disabled>
                    Selecione (obrigatório)...
                  </option>
                  {INCOME_OPTIONS.map((option) => (
                    <option key={option} value={option} className="text-white bg-zinc-900">
                      {option === 'CLT' ? 'CLT (Carteira assinada)' : option}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="f-notes" className="block text-xs font-medium text-zinc-300 mb-1">
                  Algum recado? <span className="text-zinc-500 font-normal">(opcional)</span>
                </label>
                <textarea
                  id="f-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex.: Tenho moto para dar na entrada, prefiro falar depois das 18h..."
                  className="w-full px-3 py-2 text-sm bg-zinc-900 text-white placeholder:text-zinc-500 border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {!isRefinancing && (
                <div className="space-y-3 p-3.5 rounded-lg bg-zinc-900/80 border border-zinc-800">
                  <label className="flex items-center gap-2 text-xs font-semibold text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasTradeIn}
                      onChange={(e) => {
                        setHasTradeIn(e.target.checked);
                        if (formError) setFormError(null);
                      }}
                      className="rounded border-zinc-700 text-blue-400 focus:ring-blue-700"
                    />
                    Tenho carro ou moto para dar de entrada
                  </label>

                  {hasTradeIn && (
                    <div className="space-y-3 pt-2 border-t border-zinc-800">
                      <div>
                        <p className="text-xs font-medium text-zinc-300 mb-1.5">
                          O que você vai dar de entrada?
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setTradeInKind('Carro')}
                            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                              tradeInKind === 'Carro'
                                ? 'bg-blue-700 text-white border-blue-700'
                                : 'bg-[#121215] text-zinc-300 border-zinc-700 hover:bg-zinc-900'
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
                                : 'bg-[#121215] text-zinc-300 border-zinc-700 hover:bg-zinc-900'
                            }`}
                          >
                            <Bike className="w-3.5 h-3.5" />
                            Moto
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label htmlFor="f-trade-value" className="text-xs font-semibold text-zinc-200">
                            Qual o valor {tradeInKind === 'Moto' ? 'da moto' : 'do carro'}? (R$) *
                          </label>
                          {parsedTradeInValue > 0 && (
                            <button
                              type="button"
                              onClick={() => setDownPayment(Math.min(parsedTradeInValue, maxDownPayment))}
                              className="px-2.5 py-1 text-[11px] font-semibold text-blue-400 bg-blue-950/60 hover:bg-blue-900/60 border border-blue-800/80 rounded-md whitespace-nowrap cursor-pointer"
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
                            id="f-trade-value"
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
                            className={`w-full pl-9 pr-3 py-2 text-sm font-mono tabular-nums font-semibold bg-zinc-900 text-white placeholder:text-zinc-500 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                              invalidField === 'tradeIn' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-zinc-700'
                            }`}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-950/60 border border-red-800/80 text-xs text-red-300 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="space-y-2">
                <button
                  type="submit"
                  className="w-full py-3.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
                >
                  Enviar para simulação grátis
                </button>
                <a
                  href={buildWhatsAppHref(profile.whatsappNumber, whatsappText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleWhatsAppClick}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs transition-colors"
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
  );
}
