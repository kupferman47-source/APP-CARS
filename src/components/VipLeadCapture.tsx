import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, BellRing, Bike, Car, Check, Search, UserPlus, X } from 'lucide-react';
import type { BrokerProfile, BuyerLead, LeadCaptureChannel } from '../types';
import { downloadBrokerVCard, formatPhoneInput } from '../utils/formatters';

const VIP_STORAGE_KEY = 'usadofacil_vip_lead_status_v1';
const VIP_UPDATED_EVENT = 'usadofacil:vip-status-updated';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

type InterestType = 'Carro' | 'Moto' | 'Só olhando';

interface VipStorageRecord {
  status: 'submitted' | 'dismissed';
  timestamp: number;
  name?: string;
}

function readVipStorage(): VipStorageRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(VIP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VipStorageRecord;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeVipStorage(record: VipStorageRecord): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VIP_STORAGE_KEY, JSON.stringify(record));
    window.dispatchEvent(new CustomEvent(VIP_UPDATED_EVENT, { detail: record }));
  } catch {
    // Ignore storage quota errors
  }
}

function isValidBrazilianWhatsApp(rawPhone: string): boolean {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 11) return false;
  const ddd = Number(digits.slice(0, 2));
  if (ddd < 11 || ddd > 99) return false;
  const subscriber = digits.slice(2);
  // Block obvious all-same-digit sequences (e.g. 99999-9999, 00000-0000, 11111-1111)
  if (/^(\d)\1+$/.test(subscriber)) return false;
  if (subscriber === '123456789' || subscriber === '987654321' || subscriber === '12345678') {
    return false;
  }
  return true;
}

function buildVipLeadPayload(params: {
  name: string;
  phone: string;
  interest: InterestType;
  desiredModel: string;
  channel: LeadCaptureChannel;
}): Omit<BuyerLead, 'id' | 'createdAt' | 'stage'> {
  const cleanName = params.name.trim();
  const cleanPhone = params.phone.trim();
  const cleanModel = params.desiredModel.trim();

  const vehicleTitle = cleanModel
    ? `Lista VIP (${params.interest}) — ${cleanModel}`
    : params.interest === 'Só olhando'
      ? 'Lista VIP — Novidades e ofertas'
      : `Lista VIP — Procura ${params.interest}`;

  const originLabel = params.channel === 'lista_vip_catalogo' ? 'Catálogo (/catalogo)' : 'Vitrine principal';
  const notesParts = [
    `Cadastro na Lista VIP (${originLabel}).`,
    `Interesse: ${params.interest}.`,
  ];
  if (cleanModel) {
    notesParts.push(`Procura: ${cleanModel}.`);
  }

  return {
    name: cleanName,
    cpf: 'Não informado',
    birthDate: 'Não informada',
    phone: cleanPhone,
    operationType: 'Financiamento',
    vehicleId: null,
    vehicleTitle,
    vehiclePrice: 0,
    downPayment: 0,
    financedAmount: 0,
    months: 48,
    hasCnh: true,
    incomeProfile: 'CLT',
    hasTradeIn: false,
    captureChannel: params.channel,
    capturedAt: new Date().toISOString(),
    notes: notesParts.join(' '),
  };
}

interface VipWelcomeModalProps {
  profile: BrokerProfile;
  enabled: boolean;
  channel: 'lista_vip_vitrine' | 'lista_vip_catalogo';
  onCreateLead: (lead: Omit<BuyerLead, 'id' | 'createdAt' | 'stage'>) => void;
}

export function VipWelcomeModal({
  profile,
  enabled,
  channel,
  onCreateLead,
}: VipWelcomeModalProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [interest, setInterest] = useState<InterestType>('Carro');
  const [desiredModel, setDesiredModel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [contactSaved, setContactSaved] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    const existing = readVipStorage();
    if (existing?.status === 'submitted') return;
    if (
      existing?.status === 'dismissed' &&
      Date.now() - existing.timestamp < DISMISS_COOLDOWN_MS
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      // Re-check right before opening in case user already submitted via inline banner
      const latest = readVipStorage();
      if (latest?.status === 'submitted') return;
      setIsOpen(true);
    }, 5000);

    return () => window.clearTimeout(timer);
  }, [enabled]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleDismiss();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, submitted]);

  const handleDismiss = () => {
    setIsOpen(false);
    if (!submitted) {
      writeVipStorage({ status: 'dismissed', timestamp: Date.now() });
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Digite seu nome para podermos te chamar no WhatsApp.');
      return;
    }
    if (!isValidBrazilianWhatsApp(phone)) {
      setError('Digite um número de WhatsApp válido com DDD (ex.: (63) 99999-0000).');
      return;
    }

    setError(null);
    onCreateLead(
      buildVipLeadPayload({
        name,
        phone,
        interest,
        desiredModel,
        channel,
      })
    );
    writeVipStorage({
      status: 'submitted',
      timestamp: Date.now(),
      name: name.trim(),
    });
    setSubmitted(true);
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vip-welcome-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-xs"
      onClick={handleDismiss}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md bg-[#111114] text-zinc-100 rounded-t-2xl sm:rounded-xl border-t sm:border border-zinc-800 shadow-2xl overflow-hidden pb-safe"
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-blue-400">
              Lista VIP · {profile.city}
            </p>
            <h2
              id="vip-welcome-title"
              className="font-display text-lg sm:text-xl font-bold text-white leading-snug"
            >
              {submitted
                ? 'Você entrou na nossa Lista VIP'
                : 'Receba carros e motos abaixo da FIPE no seu WhatsApp'}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Fechar convite"
            className="w-9 h-9 rounded-lg border border-zinc-800 flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-5">
          {submitted ? (
            <div className="space-y-4 pt-1">
              <div className="p-3.5 rounded-lg bg-emerald-950/60 border border-emerald-800/80 flex items-start gap-2.5 text-xs text-emerald-100 leading-relaxed">
                <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  Tudo certo, <strong>{name.trim()}</strong>! Assim que entrarem oportunidades das lojas parceiras e de particulares no seu perfil, avisamos você em primeira mão.
                </span>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    downloadBrokerVCard(profile);
                    setContactSaved(true);
                  }}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-blue-300 bg-blue-950/60 hover:bg-blue-900/70 border border-blue-800/80 rounded-lg transition-colors cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  {contactSaved
                    ? 'Contato baixado — toque para salvar na agenda'
                    : 'Salvar nosso contato para ver ofertas no Status'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="w-full min-h-[44px] px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors cursor-pointer"
                >
                  Continuar vendo os veículos
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
              <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                Deixe seu nome e WhatsApp para receber novidades das lojas parceiras e de particulares em primeira mão — ou nos diga o que procura.
              </p>

              {/* Quick Interest Selector */}
              <div>
                <p className="text-xs font-medium text-zinc-300 mb-1.5">
                  O que você procura hoje?
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['Carro', 'Moto', 'Só olhando'] as InterestType[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setInterest(opt)}
                      className={`min-h-[40px] px-2.5 py-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        interest === opt
                          ? 'bg-blue-600 text-white border-blue-500'
                          : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
                      }`}
                    >
                      {opt === 'Carro' && <Car className="w-3.5 h-3.5 shrink-0" />}
                      {opt === 'Moto' && <Bike className="w-3.5 h-3.5 shrink-0" />}
                      {opt === 'Só olhando' && <Search className="w-3.5 h-3.5 shrink-0" />}
                      <span>{opt}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label htmlFor="vip-modal-name" className="block text-xs font-medium text-zinc-300 mb-1">
                    Seu nome <span className="text-red-400">*</span>
                  </label>
                  <input
                    id="vip-modal-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Ex.: João Silva"
                    className="w-full px-3 py-2.5 text-sm bg-zinc-900 text-white placeholder:text-zinc-500 border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label htmlFor="vip-modal-phone" className="block text-xs font-medium text-zinc-300 mb-1">
                    Seu WhatsApp (com DDD) <span className="text-red-400">*</span>
                  </label>
                  <input
                    id="vip-modal-phone"
                    type="tel"
                    inputMode="tel"
                    required
                    value={phone}
                    onChange={(e) => {
                      setPhone(formatPhoneInput(e.target.value));
                      if (error) setError(null);
                    }}
                    placeholder="(63) 99999-0000"
                    className="w-full px-3 py-2.5 text-sm font-mono tabular-nums bg-zinc-900 text-white placeholder:text-zinc-500 border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label htmlFor="vip-modal-model" className="block text-xs font-medium text-zinc-400 mb-1">
                    Algum modelo ou valor em mente? <span className="text-zinc-500">(opcional)</span>
                  </label>
                  <input
                    id="vip-modal-model"
                    type="text"
                    value={desiredModel}
                    onChange={(e) => setDesiredModel(e.target.value)}
                    placeholder="Ex.: Corolla, Hilux, CG 160 ou até R$ 45 mil"
                    className="w-full px-3 py-2 text-sm bg-zinc-900 text-white placeholder:text-zinc-500 border border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg bg-red-950/70 border border-red-800 text-xs text-red-200 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="pt-1 space-y-2">
                <button
                  type="submit"
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors cursor-pointer"
                >
                  <BellRing className="w-4 h-4 shrink-0" />
                  Quero receber novidades
                </button>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="w-full py-2 text-xs font-medium text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                >
                  Agora não, continuar vendo o estoque
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

interface VipInlineBannerProps {
  profile: BrokerProfile;
  channel: 'lista_vip_vitrine' | 'lista_vip_catalogo';
  onCreateLead: (lead: Omit<BuyerLead, 'id' | 'createdAt' | 'stage'>) => void;
}

export function VipInlineBanner({
  profile,
  channel,
  onCreateLead,
}: VipInlineBannerProps) {
  const [alreadySubmittedName, setAlreadySubmittedName] = useState<string | null>(() => {
    const existing = readVipStorage();
    return existing?.status === 'submitted' ? existing.name || 'Cliente' : null;
  });
  const [isEditingAgain, setIsEditingAgain] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [interest, setInterest] = useState<InterestType>('Carro');
  const [desiredModel, setDesiredModel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [contactSaved, setContactSaved] = useState(false);

  useEffect(() => {
    const handleSync = (e: Event) => {
      const detail = (e as CustomEvent<VipStorageRecord>).detail;
      if (detail?.status === 'submitted') {
        setAlreadySubmittedName(detail.name || 'Cliente');
        setIsEditingAgain(false);
      }
    };
    window.addEventListener(VIP_UPDATED_EVENT, handleSync);
    return () => window.removeEventListener(VIP_UPDATED_EVENT, handleSync);
  }, []);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Digite seu nome.');
      return;
    }
    if (!isValidBrazilianWhatsApp(phone)) {
      setError('Digite um número de WhatsApp válido com DDD.');
      return;
    }

    setError(null);
    onCreateLead(
      buildVipLeadPayload({
        name,
        phone,
        interest,
        desiredModel,
        channel,
      })
    );
    writeVipStorage({
      status: 'submitted',
      timestamp: Date.now(),
      name: name.trim(),
    });
    setAlreadySubmittedName(name.trim());
    setIsEditingAgain(false);
    setDesiredModel('');
  };

  const showConfirmed = Boolean(alreadySubmittedName) && !isEditingAgain;

  return (
    <div className="bg-[#121215] border border-zinc-800 rounded-xl p-5 sm:p-8 lg:p-10 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-semibold text-blue-400">
            Lista VIP de Novidades · Sem compromisso
          </p>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight [text-wrap:balance]">
            Não encontrou o carro ou moto que procura?
          </h2>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Deixe seu nome e WhatsApp. Avisamos você em primeira mão assim que entrar uma oportunidade nas lojas parceiras ou direto de particulares no seu perfil.
          </p>
        </div>

        {!showConfirmed && (
          <div className="flex items-center gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-lg self-start lg:self-auto">
            {(['Carro', 'Moto', 'Só olhando'] as InterestType[]).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setInterest(opt)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  interest === opt
                    ? 'bg-blue-600 text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        )}
      </div>

      {showConfirmed ? (
        <div className="pt-4 border-t border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-2.5 text-sm text-emerald-200">
            <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-1" />
            <p className="leading-relaxed">
              <strong>{alreadySubmittedName}</strong>, seu WhatsApp já está na nossa Lista VIP! Avisaremos assim que entrarem novidades.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                downloadBrokerVCard(profile);
                setContactSaved(true);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-300 bg-blue-950/60 hover:bg-blue-900/70 border border-blue-800/80 rounded-lg transition-colors cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {contactSaved ? 'Contato baixado' : 'Salvar contato (.vcf)'}
            </button>
            <button
              type="button"
              onClick={() => setIsEditingAgain(true)}
              className="min-h-[40px] px-3 py-2 text-xs font-medium text-zinc-400 hover:text-white transition-colors cursor-pointer"
            >
              Informar outro modelo
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-3">
              <label htmlFor={`vip-inline-name-${channel}`} className="sr-only">
                Seu nome
              </label>
              <input
                id={`vip-inline-name-${channel}`}
                type="text"
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Seu nome *"
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-zinc-900 text-white placeholder:text-zinc-500 border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="lg:col-span-3">
              <label htmlFor={`vip-inline-phone-${channel}`} className="sr-only">
                Seu WhatsApp com DDD
              </label>
              <input
                id={`vip-inline-phone-${channel}`}
                type="tel"
                inputMode="tel"
                required
                value={phone}
                onChange={(e) => {
                  setPhone(formatPhoneInput(e.target.value));
                  if (error) setError(null);
                }}
                placeholder="WhatsApp com DDD *"
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono tabular-nums bg-zinc-900 text-white placeholder:text-zinc-500 border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor={`vip-inline-model-${channel}`} className="sr-only">
                Modelo ou faixa de valor (opcional)
              </label>
              <input
                id={`vip-inline-model-${channel}`}
                type="text"
                value={desiredModel}
                onChange={(e) => setDesiredModel(e.target.value)}
                placeholder="Modelo ou valor (opcional)"
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-zinc-900 text-white placeholder:text-zinc-500 border border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <button
                type="submit"
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <BellRing className="w-4 h-4 shrink-0" />
                Avise-me no WhatsApp
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-red-950/70 border border-red-800 text-xs text-red-200 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
