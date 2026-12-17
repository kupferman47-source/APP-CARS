import { useState, type FormEvent } from 'react';
import { Check, Copy, MessageCircle, Plus } from 'lucide-react';
import type {
  BrokerProfile,
  ProspectSource,
  ProspectStatus,
  SellerProspect,
} from '../types';
import {
  buildWhatsAppHref,
  copyTextSafely,
  formatBRL,
  getOutreachScripts,
} from '../utils/formatters';

interface BrokerProspectsTabProps {
  prospects: SellerProspect[];
  profile: BrokerProfile;
  onAddProspect: (prospect: Omit<SellerProspect, 'id' | 'createdAt'>) => void;
  onUpdateProspectStatus: (id: string, status: ProspectStatus) => void;
}

const STATUS_LABELS: Record<ProspectStatus, { label: string; className: string }> = {
  abordado: { label: 'Abordado', className: 'text-zinc-300' },
  interessado: { label: 'Interessado', className: 'text-amber-400' },
  autorizado: { label: 'Autorizado', className: 'text-emerald-400' },
  recusado: { label: 'Recusado', className: 'text-red-400' },
};

export function BrokerProspectsTab({
  prospects,
  profile,
  onAddProspect,
  onUpdateProspectStatus,
}: BrokerProspectsTabProps) {
  const scripts = getOutreachScripts(profile);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [vehicleInfo, setVehicleInfo] = useState('');
  const [source, setSource] = useState<ProspectSource>('Marketplace');
  const [askingPrice, setAskingPrice] = useState('');
  const [notes, setNotes] = useState('');

  const handleCopyScript = async (id: string, text: string) => {
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2200);
    }
  };

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!ownerName.trim() || !phone.trim() || !vehicleInfo.trim()) return;

    onAddProspect({
      ownerName: ownerName.trim(),
      phone: phone.trim(),
      vehicleInfo: vehicleInfo.trim(),
      source,
      askingPrice: Number(askingPrice) || 0,
      status: 'abordado',
      notes: notes.trim() || 'Proprietário prospectado para consignação virtual.',
    });

    setOwnerName('');
    setPhone('');
    setVehicleInfo('');
    setAskingPrice('');
    setNotes('');
    setShowAddForm(false);
  };

  return (
    <div className="space-y-8">
      {/* Outreach Scripts for Capturing Private Owners */}
      <div className="space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold text-white">
            Scripts prontos para abordar proprietários particulares
          </h2>
          <p className="text-xs text-zinc-400 mt-1">
            Use estas mensagens no Facebook Marketplace, OLX ou WhatsApp para convencer donos particulares a vender com você e pagar comissão.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {scripts.map((script) => (
            <div
              key={script.id}
              className="bg-[#121215] border border-zinc-800 rounded-xl p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-2">
                <h3 className="text-sm font-bold text-white">{script.title}</h3>
                <p className="text-xs text-zinc-400">{script.context}</p>
                <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-line pt-2 border-t border-zinc-800/70 line-clamp-8">
                  {script.text}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopyScript(script.id, script.text)}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-semibold text-zinc-200 bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
              >
                {copiedId === script.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    Script copiado!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copiar script
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Private Seller Prospection Pipeline */}
      <div className="bg-[#121215] border border-zinc-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Proprietários particulares em prospecção
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Acompanhe cada dono abordado no Marketplace, OLX ou Instagram até conseguir autorização para anunciar.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {showAddForm ? 'Fechar formulário' : 'Registrar proprietário'}
          </button>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAddSubmit}
            className="p-4 sm:p-6 bg-zinc-900/80 border-b border-zinc-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
          >
            <div>
              <label htmlFor="p-owner" className="block text-xs font-medium text-zinc-300 mb-1">
                Nome do dono *
              </label>
              <input
                id="p-owner"
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Ex.: Roberto Alves"
                className="w-full px-3 py-2 text-xs bg-[#121215] border border-zinc-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="p-phone" className="block text-xs font-medium text-zinc-300 mb-1">
                WhatsApp *
              </label>
              <input
                id="p-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(63) 99999-0000"
                className="w-full px-3 py-2 text-xs bg-[#121215] border border-zinc-700 rounded-lg"
              />
            </div>
            <div className="lg:col-span-2">
              <label htmlFor="p-car" className="block text-xs font-medium text-zinc-300 mb-1">
                Veículo anunciado *
              </label>
              <input
                id="p-car"
                type="text"
                required
                value={vehicleInfo}
                onChange={(e) => setVehicleInfo(e.target.value)}
                placeholder="Ex.: Honda Civic EXL 2020 — 58.000 km"
                className="w-full px-3 py-2 text-xs bg-[#121215] border border-zinc-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="p-price" className="block text-xs font-medium text-zinc-300 mb-1">
                Valor pedido (R$)
              </label>
              <input
                id="p-price"
                type="number"
                value={askingPrice}
                onChange={(e) => setAskingPrice(e.target.value)}
                placeholder="105000"
                className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#121215] border border-zinc-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="p-source" className="block text-xs font-medium text-zinc-300 mb-1">
                Origem
              </label>
              <select
                id="p-source"
                value={source}
                onChange={(e) => setSource(e.target.value as ProspectSource)}
                className="w-full px-2.5 py-2 text-xs bg-[#121215] border border-zinc-700 rounded-lg"
              >
                <option value="Marketplace">Marketplace</option>
                <option value="OLX">OLX</option>
                <option value="Instagram">Instagram</option>
                <option value="Indicação">Indicação</option>
              </select>
            </div>
            <div className="sm:col-span-2 lg:col-span-5">
              <label htmlFor="p-notes" className="block text-xs font-medium text-zinc-300 mb-1">
                Observação
              </label>
              <input
                id="p-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex.: Anunciado há 15 dias, aceitou conversar sobre consignação virtual..."
                className="w-full px-3 py-2 text-xs bg-[#121215] border border-zinc-700 rounded-lg"
              />
            </div>
            <div>
              <button
                type="submit"
                className="w-full py-2 px-3 text-xs font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                Salvar contato
              </button>
            </div>
          </form>
        )}

        {prospects.length === 0 ? (
          <div className="p-8 sm:p-10 text-center text-sm text-zinc-400">
            Nenhum proprietário em prospecção no momento. Clique em <strong>Registrar proprietário</strong> para começar a acompanhar novos contatos.
          </div>
        ) : (
        <>
          {/* Mobile Card Layout (< md) */}
          <div className="md:hidden divide-y divide-zinc-800">
            {prospects.map((item) => {
              const statusInfo = STATUS_LABELS[item.status];
              const outreachMessage = `Olá ${item.ownerName}, tudo bem? Aqui é ${profile.brokerName} da ${profile.brandName}. Vi seu ${item.vehicleInfo} anunciado na ${item.source}. Trabalho com consignação virtual oferecendo financiamento bancário para o comprador enquanto o carro continua na sua garagem — podemos conversar rápido sobre como vender mais rápido mantendo seu valor líquido?`;

              return (
                <div key={item.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-white text-sm">{item.ownerName}</p>
                      <p className="text-xs font-mono tabular-nums text-zinc-400 mt-0.5">
                        {item.phone} · {item.source}
                      </p>
                    </div>
                    <p className="font-mono tabular-nums font-bold text-sm text-zinc-100 shrink-0">
                      {item.askingPrice > 0 ? formatBRL(item.askingPrice) : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-sm font-medium text-zinc-100">{item.vehicleInfo}</p>
                    {item.notes && (
                      <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">{item.notes}</p>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <select
                      aria-label={`Alterar etapa de ${item.ownerName}`}
                      value={item.status}
                      onChange={(e) =>
                        onUpdateProspectStatus(item.id, e.target.value as ProspectStatus)
                      }
                      className={`min-h-[42px] text-xs font-semibold bg-[#121215] border border-zinc-700 rounded-lg px-2.5 py-2 cursor-pointer ${statusInfo.className}`}
                    >
                      <option value="abordado">Abordado</option>
                      <option value="interessado">Interessado</option>
                      <option value="autorizado">Autorizado</option>
                      <option value="recusado">Recusado</option>
                    </select>
                    <a
                      href={buildWhatsAppHref(item.phone, outreachMessage)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-800/80 rounded-lg transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Abordar no Whats
                    </a>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tablet & Desktop Table (md+) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-800 bg-zinc-900/70 text-xs font-semibold text-zinc-400">
                <th className="py-3 px-4">Proprietário</th>
                <th className="py-3 px-4">Veículo</th>
                <th className="py-3 px-4">Origem</th>
                <th className="py-3 px-4 text-right">Valor pedido</th>
                <th className="py-3 px-4">Etapa</th>
                <th className="py-3 px-4 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800 text-sm">
              {prospects.map((item) => {
                const statusInfo = STATUS_LABELS[item.status];
                const outreachMessage = `Olá ${item.ownerName}, tudo bem? Aqui é ${profile.brokerName} da ${profile.brandName}. Vi seu ${item.vehicleInfo} anunciado na ${item.source}. Trabalho com consignação virtual oferecendo financiamento bancário para o comprador enquanto o carro continua na sua garagem — podemos conversar rápido sobre como vender mais rápido mantendo seu valor líquido?`;

                return (
                  <tr key={item.id} className="hover:bg-zinc-900/80 transition-colors">
                    <td className="py-3.5 px-4 align-top">
                      <p className="font-semibold text-white">{item.ownerName}</p>
                      <p className="text-xs font-mono tabular-nums text-zinc-400 mt-0.5">
                        {item.phone}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 align-top">
                      <p className="font-medium text-zinc-100">{item.vehicleInfo}</p>
                      <p className="text-xs text-zinc-400 mt-0.5 max-w-md">{item.notes}</p>
                    </td>
                    <td className="py-3.5 px-4 align-top text-xs text-zinc-400 whitespace-nowrap">
                      {item.source}
                    </td>
                    <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums font-semibold text-zinc-100 whitespace-nowrap">
                      {item.askingPrice > 0 ? formatBRL(item.askingPrice) : '—'}
                    </td>
                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      <select
                        aria-label={`Alterar etapa de ${item.ownerName}`}
                        value={item.status}
                        onChange={(e) =>
                          onUpdateProspectStatus(item.id, e.target.value as ProspectStatus)
                        }
                        className={`text-xs font-semibold bg-[#121215] border border-zinc-700 rounded-md px-2.5 py-1.5 cursor-pointer ${statusInfo.className}`}
                      >
                        <option value="abordado">Abordado</option>
                        <option value="interessado">Interessado</option>
                        <option value="autorizado">Autorizado</option>
                        <option value="recusado">Recusado</option>
                      </select>
                    </td>
                    <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                      <a
                        href={buildWhatsAppHref(item.phone, outreachMessage)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-800/80 rounded-lg transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        Abordar
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            </table>
          </div>
        </>
        )}
      </div>
    </div>
  );
}
