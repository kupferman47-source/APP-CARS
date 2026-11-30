import { useEffect, useState } from 'react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import type { BrokerProfile, Vehicle } from '../types';
import {
  calculateCommissionAmount,
  calculateListingPrice,
  calculateOwnerNetPrice,
  formatBRL,
  generateVehicleAdCopy,
  type AdChannel,
} from '../utils/formatters';

interface BrokerAdStudioProps {
  vehicles: Vehicle[];
  profile: BrokerProfile;
  initialVehicleId?: string | null;
}

const CHANNELS: { id: AdChannel; label: string; tip: string }[] = [
  {
    id: 'marketplace',
    label: 'Facebook Marketplace',
    tip: 'Use título exato de busca (Marca + Modelo + Versão + Ano + Câmbio) e convide o interessado para consultar a aprovação real no CPF pelo WhatsApp.',
  },
  {
    id: 'instagram',
    label: 'Instagram Feed / Reels',
    tip: 'Publique com vídeo curto de 15–30s dando a volta no carro e peça para comentarem "QUERO" ou chamarem no WhatsApp.',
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
}: BrokerAdStudioProps) {
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(
    initialVehicleId || vehicles[0]?.id || ''
  );
  const [channel, setChannel] = useState<AdChannel>('marketplace');
  const [includeFinancingHook, setIncludeFinancingHook] = useState(true);
  const [includeCardDownPayment, setIncludeCardDownPayment] = useState(true);
  const [includeZeroDownOption, setIncludeZeroDownOption] = useState(false);
  const [customText, setCustomText] = useState('');
  const [copiedField, setCopiedField] = useState<'title' | 'body' | null>(null);

  useEffect(() => {
    if (initialVehicleId && vehicles.some((v) => v.id === initialVehicleId)) {
      setSelectedVehicleId(initialVehicleId);
    }
  }, [initialVehicleId, vehicles]);

  const selectedVehicle =
    vehicles.find((v) => v.id === selectedVehicleId) ?? vehicles[0] ?? null;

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
            O texto sai com o valor anunciado do veículo, condição de troca e chamada de financiamento sob análise de CPF.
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
                {v.brand} {v.model} {v.year} — {formatBRL(calculateListingPrice(v))}
              </option>
            ))}
          </select>
        </div>

        <div className="py-3 border-y border-slate-200 grid grid-cols-3 gap-3 text-xs">
          <div>
            <p className="text-slate-500">FIPE / Anúncio</p>
            <p className="font-mono tabular-nums font-semibold text-blue-700 mt-0.5">
              {formatBRL(listingPrice)}
            </p>
            {listingPrice !== selectedVehicle.fipePrice && (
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
                className={`px-3 py-2 text-xs font-semibold rounded-lg border text-left transition-colors cursor-pointer ${
                  channel === item.id
                    ? 'bg-slate-950 text-white border-slate-950'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {item.label}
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

      {/* Right: Editable Copy Preview + 1-Click Copy */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <p className="text-xs text-slate-500">{activeChannelMeta.label}</p>
            <h3 className="font-display text-base font-bold text-slate-950">
              {generated.title}
            </h3>
          </div>
          <div className="flex items-center gap-2">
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
                  Anúncio copiado
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copiar texto completo
                </>
              )}
            </button>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="ad-textarea" className="text-xs font-medium text-slate-600">
              Você pode ajustar qualquer detalhe antes de copiar:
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
            rows={17}
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            className="w-full p-4 text-sm font-sans leading-relaxed text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:bg-white"
          />
        </div>
      </div>
    </div>
  );
}
