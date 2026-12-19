import { useMemo, useState, type FormEvent } from 'react';
import {
  BookUser,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  MessageCircle,
  Plus,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { BrokerProfile, BuyerLead, LeadCaptureChannel } from '../types';
import {
  buildWhatsAppHref,
  copyTextSafely,
  downloadContactsCsv,
  downloadContactsVCard,
  downloadLeadVCard,
  formatBRL,
  formatPhoneInput,
  type ExportableContact,
} from '../utils/formatters';

interface BrokerContactsTabProps {
  leads: BuyerLead[];
  profile: BrokerProfile;
  onCreateLead: (lead: Omit<BuyerLead, 'id' | 'createdAt' | 'stage'>) => void;
  onDeleteLead?: (id: string) => void;
}

interface CapturedContact {
  key: string;
  latestLead: BuyerLead;
  leadIds: string[];
  name: string;
  phone: string;
  phoneDigits: string;
  cpf?: string;
  vehicleTitle: string;
  allVehicles: string[];
  channel: LeadCaptureChannel;
  channelLabel: string;
  interactionsCount: number;
  sortTimestamp: string;
  displayDateTime: string;
  notes: string;
}

type ContactFilter = 'all' | 'whatsapp' | 'ficha' | 'recent_7d';

const CHANNEL_LABEL: Record<LeadCaptureChannel, string> = {
  whatsapp_vitrine: 'WhatsApp Vitrine',
  formulario_vitrine: 'Ficha Vitrine',
  whatsapp_financiamento: 'WhatsApp Financiamento',
  formulario_financiamento: 'Ficha Financiamento',
  lista_vip_vitrine: 'Lista VIP Vitrine',
  lista_vip_catalogo: 'Lista VIP Catálogo',
  manual: 'Cadastro Manual',
};

function inferChannel(lead: BuyerLead): LeadCaptureChannel {
  if (lead.captureChannel) return lead.captureChannel;
  if (/whatsapp/i.test(lead.notes || '')) return 'whatsapp_vitrine';
  return 'formulario_vitrine';
}

function formatContactTimestamp(lead: BuyerLead): string {
  const raw = lead.capturedAt || lead.createdAt;
  if (!raw) return '—';
  if (raw.includes('T')) {
    const dt = new Date(raw);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  }
  const parts = raw.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return raw;
}

function isWithinLastDays(lead: BuyerLead, days: number): boolean {
  const raw = lead.capturedAt || lead.createdAt;
  if (!raw) return false;
  const ts = Date.parse(raw.includes('T') ? raw : `${raw}T12:00:00`);
  if (Number.isNaN(ts)) return false;
  const diffMs = Date.now() - ts;
  return diffMs >= -86_400_000 && diffMs <= days * 86_400_000;
}

export function BrokerContactsTab({
  leads,
  profile,
  onCreateLead,
  onDeleteLead,
}: BrokerContactsTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<ContactFilter>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copiedList, setCopiedList] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  // Quick manual contact registration
  const [showAddForm, setShowAddForm] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualVehicle, setManualVehicle] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  // Deduplicate leads by normalized phone digits so each person appears once with full history
  const capturedContacts = useMemo<CapturedContact[]>(() => {
    const sortedLeads = [...leads].sort((a, b) =>
      (b.capturedAt || b.createdAt || '').localeCompare(a.capturedAt || a.createdAt || '')
    );

    const byKey = new Map<string, CapturedContact>();

    for (const lead of sortedLeads) {
      const cleanName = (lead.name || '').trim();
      const cleanPhone = (lead.phone || '').trim();
      const phoneDigits = cleanPhone.replace(/\D/g, '');
      if (!cleanName && !phoneDigits) continue;

      const key = phoneDigits.length >= 8 ? phoneDigits : `lead:${lead.id}`;
      const existing = byKey.get(key);
      const channel = inferChannel(lead);

      if (!existing) {
        byKey.set(key, {
          key,
          latestLead: lead,
          leadIds: [lead.id],
          name: cleanName || 'Cliente sem nome',
          phone: cleanPhone || 'Sem número',
          phoneDigits,
          cpf: lead.cpf && lead.cpf !== 'Não informado' ? lead.cpf : undefined,
          vehicleTitle: lead.vehicleTitle || 'Simulação geral',
          allVehicles: lead.vehicleTitle ? [lead.vehicleTitle] : [],
          channel,
          channelLabel: CHANNEL_LABEL[channel],
          interactionsCount: 1,
          sortTimestamp: lead.capturedAt || lead.createdAt || '',
          displayDateTime: formatContactTimestamp(lead),
          notes: lead.notes || '',
        });
      } else {
        existing.leadIds.push(lead.id);
        existing.interactionsCount += 1;
        if (!existing.cpf && lead.cpf && lead.cpf !== 'Não informado') {
          existing.cpf = lead.cpf;
        }
        if (lead.vehicleTitle && !existing.allVehicles.includes(lead.vehicleTitle)) {
          existing.allVehicles.push(lead.vehicleTitle);
        }
      }
    }

    return Array.from(byKey.values()).sort((a, b) =>
      b.sortTimestamp.localeCompare(a.sortTimestamp)
    );
  }, [leads]);

  const recent7dCount = useMemo(
    () => capturedContacts.filter((c) => isWithinLastDays(c.latestLead, 7)).length,
    [capturedContacts]
  );

  const filteredContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');

    return capturedContacts.filter((contact) => {
      if (filter === 'whatsapp') {
        if (
          contact.channel !== 'whatsapp_vitrine' &&
          contact.channel !== 'whatsapp_financiamento'
        ) {
          return false;
        }
      } else if (filter === 'ficha') {
        if (!contact.cpf) return false;
      } else if (filter === 'recent_7d') {
        if (!isWithinLastDays(contact.latestLead, 7)) return false;
      }

      if (!q) return true;
      const textMatch = `${contact.name} ${contact.phone} ${contact.allVehicles.join(' ')} ${contact.notes} ${contact.channelLabel}`
        .toLowerCase()
        .includes(q);
      const digitMatch = qDigits.length >= 3 && contact.phoneDigits.includes(qDigits);
      return textMatch || digitMatch;
    });
  }, [capturedContacts, filter, searchQuery]);

  const toExportable = (list: CapturedContact[]): ExportableContact[] =>
    list.map((c) => ({
      name: c.name,
      phone: c.phone,
      cpf: c.cpf,
      vehicleTitle: c.vehicleTitle,
      channelLabel: c.channelLabel,
      interactionsCount: c.interactionsCount,
      lastContactLabel: c.displayDateTime,
      notes: c.notes,
    }));

  const handleCopyAllNumbers = async () => {
    if (filteredContacts.length === 0) return;
    const text = filteredContacts
      .map((c) => `${c.name} — ${c.phone} (${c.vehicleTitle})`)
      .join('\n');
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedList(true);
      setTimeout(() => setCopiedList(false), 2200);
    }
  };

  const handleCopySinglePhone = async (contact: CapturedContact) => {
    const ok = await copyTextSafely(contact.phone);
    if (ok) {
      setCopiedKey(contact.key);
      setTimeout(() => {
        setCopiedKey((curr) => (curr === contact.key ? null : curr));
      }, 2000);
    }
  };

  const handleManualAdd = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = manualName.trim();
    const phoneDigits = manualPhone.replace(/\D/g, '');
    if (cleanName.length < 2) {
      setManualError('Informe o nome do cliente.');
      return;
    }
    if (phoneDigits.length < 10) {
      setManualError('Informe o WhatsApp com DDD (mínimo 10 dígitos).');
      return;
    }
    setManualError(null);

    onCreateLead({
      name: cleanName,
      phone: manualPhone.trim(),
      cpf: 'Não informado',
      birthDate: 'Não informada',
      operationType: 'Financiamento',
      vehicleId: null,
      vehicleTitle: manualVehicle.trim() || 'Interesse via atendimento direto',
      vehiclePrice: 0,
      downPayment: 0,
      financedAmount: 0,
      months: 48,
      hasCnh: true,
      incomeProfile: 'CLT',
      hasTradeIn: false,
      captureChannel: 'manual',
      capturedAt: new Date().toISOString(),
      notes: manualNotes.trim() || 'Contato registrado manualmente no Captador de Contatos.',
    });

    setManualName('');
    setManualPhone('');
    setManualVehicle('');
    setManualNotes('');
    setShowAddForm(false);
  };

  const handleConfirmDeleteContact = (contact: CapturedContact) => {
    if (!onDeleteLead) return;
    for (const id of contact.leadIds) {
      onDeleteLead(id);
    }
    setConfirmDeleteKey(null);
  };

  return (
    <div className="space-y-5">
      {/* Top Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-5">
          <p className="text-xs text-zinc-400">Contatos únicos salvos</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-white mt-1">
            {capturedContacts.length}
          </p>
          <p className="text-xs text-zinc-400 mt-1">
            Nome + WhatsApp captados automaticamente
          </p>
        </div>
        <div className="bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-5">
          <p className="text-xs text-zinc-400">Simulações registradas</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-emerald-400 mt-1">
            {leads.length}
          </p>
          <p className="text-xs text-zinc-400 mt-1">
            Mensagens de WhatsApp e fichas enviadas
          </p>
        </div>
        <div className="bg-[#121215] border border-zinc-800 rounded-xl p-4 sm:p-5">
          <p className="text-xs text-zinc-400">Novos nos últimos 7 dias</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-blue-400 mt-1">
            {recent7dCount}
          </p>
          <p className="text-xs text-zinc-400 mt-1">
            Prontos para retorno e lista de transmissão
          </p>
        </div>
      </div>

      {/* Main Contact Directory Card */}
      <div className="bg-[#121215] border border-zinc-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-zinc-800 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                <BookUser className="w-5 h-5 text-emerald-400 shrink-0" />
                Captador de Contatos (Simulações)
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Toda pessoa que enviar mensagem ou ficha para simular na vitrine ou na página de financiamento fica salva aqui automaticamente com nome e número.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {showAddForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                {showAddForm ? 'Fechar' : 'Registrar contato'}
              </button>
              <button
                type="button"
                disabled={filteredContacts.length === 0}
                onClick={() =>
                  downloadContactsVCard(toExportable(filteredContacts), profile.brandName)
                }
                title="Baixar arquivo .vcf com todos os contatos para importar na agenda do celular ou Google Contatos"
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-800/80 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar Agenda (.vcf)
              </button>
              <button
                type="button"
                disabled={filteredContacts.length === 0}
                onClick={() => downloadContactsCsv(toExportable(filteredContacts))}
                title="Baixar planilha Excel (.csv) com nomes, telefones e veículos"
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-zinc-300 bg-[#121215] hover:bg-zinc-900/80 border border-zinc-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Planilha (.csv)
              </button>
              <button
                type="button"
                disabled={filteredContacts.length === 0}
                onClick={handleCopyAllNumbers}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-zinc-300 bg-[#121215] hover:bg-zinc-900/80 border border-zinc-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {copiedList ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    Lista copiada!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copiar lista
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Optional Manual Registration Drawer */}
          {showAddForm && (
            <form
              onSubmit={handleManualAdd}
              className="p-4 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-3"
            >
              <p className="text-xs font-semibold text-zinc-200">
                Registrar contato manualmente
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="manual-contact-name" className="block text-[11px] font-medium text-zinc-400 mb-1">
                    Nome do cliente *
                  </label>
                  <input
                    id="manual-contact-name"
                    type="text"
                    value={manualName}
                    onChange={(e) => {
                      setManualName(e.target.value);
                      if (manualError) setManualError(null);
                    }}
                    placeholder="Ex.: João Silva"
                    className="w-full px-3 py-2 text-sm bg-[#121215] border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
                <div>
                  <label htmlFor="manual-contact-phone" className="block text-[11px] font-medium text-zinc-400 mb-1">
                    WhatsApp / Telefone *
                  </label>
                  <input
                    id="manual-contact-phone"
                    type="tel"
                    inputMode="tel"
                    value={manualPhone}
                    onChange={(e) => {
                      setManualPhone(formatPhoneInput(e.target.value));
                      if (manualError) setManualError(null);
                    }}
                    placeholder="(63) 99999-0000"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#121215] border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
                <div>
                  <label htmlFor="manual-contact-vehicle" className="block text-[11px] font-medium text-zinc-400 mb-1">
                    Veículo de interesse
                  </label>
                  <input
                    id="manual-contact-vehicle"
                    type="text"
                    value={manualVehicle}
                    onChange={(e) => setManualVehicle(e.target.value)}
                    placeholder="Ex.: Corolla 2020 ou Moto"
                    className="w-full px-3 py-2 text-sm bg-[#121215] border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
                <div>
                  <label htmlFor="manual-contact-notes" className="block text-[11px] font-medium text-zinc-400 mb-1">
                    Observação
                  </label>
                  <input
                    id="manual-contact-notes"
                    type="text"
                    value={manualNotes}
                    onChange={(e) => setManualNotes(e.target.value)}
                    placeholder="Ex.: Entrada R$ 15 mil"
                    className="w-full px-3 py-2 text-sm bg-[#121215] border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
              </div>
              {manualError && (
                <p className="text-xs text-red-400 font-medium">{manualError}</p>
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddForm(false);
                    setManualError(null);
                  }}
                  className="px-3 py-2 text-xs font-semibold text-zinc-400 hover:text-zinc-100 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                >
                  Salvar contato
                </button>
              </div>
            </form>
          )}

          {/* Search & Filters */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nome, telefone ou veículo..."
                aria-label="Buscar contatos captados"
                className="w-full pl-9 pr-3 py-2 text-sm bg-[#121215] border border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-zinc-900 rounded-lg overflow-x-auto no-scrollbar max-w-full">
              {(
                [
                  { id: 'all', label: `Todos (${capturedContacts.length})` },
                  { id: 'whatsapp', label: 'Via WhatsApp' },
                  { id: 'ficha', label: 'Ficha completa' },
                  { id: 'recent_7d', label: 'Últimos 7 dias' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filter === opt.id
                      ? 'bg-zinc-700 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Contact List */}
        {filteredContacts.length === 0 ? (
          <div className="p-8 sm:p-12 text-center space-y-2">
            <p className="text-sm font-semibold text-zinc-100">
              {capturedContacts.length === 0
                ? 'Nenhum contato captado ainda'
                : 'Nenhum contato encontrado com esse filtro'}
            </p>
            <p className="text-xs text-zinc-400 max-w-md mx-auto">
              Assim que um cliente preencher nome e WhatsApp para simular qualquer veículo da vitrine ou da aba Financiamento, o contato dele aparecerá aqui automaticamente.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Cards (< lg) */}
            <div className="lg:hidden divide-y divide-zinc-800">
              {filteredContacts.map((contact) => {
                const lead = contact.latestLead;
                const greeting = `Olá ${contact.name}! Aqui é da ${profile.brandName}. Vi seu interesse em simular ${contact.vehicleTitle}. Podemos dar continuidade ao seu atendimento?`;

                return (
                  <div key={contact.key} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-white text-sm truncate">
                          {contact.name}
                        </p>
                        <p className="font-mono tabular-nums text-sm font-semibold text-emerald-400 mt-0.5">
                          {contact.phone}
                        </p>
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          {contact.channelLabel} · {contact.displayDateTime}
                          {contact.interactionsCount > 1
                            ? ` · ${contact.interactionsCount} simulações`
                            : ''}
                        </p>
                      </div>
                      {onDeleteLead && (
                        confirmDeleteKey === contact.key ? (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleConfirmDeleteContact(contact)}
                              className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer"
                            >
                              Excluir
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="px-2 py-1 text-[11px] font-medium text-zinc-400 bg-zinc-900 rounded cursor-pointer"
                            >
                              Não
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(contact.key)}
                            aria-label={`Remover contato ${contact.name}`}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )
                      )}
                    </div>

                    <div className="p-3 rounded-lg bg-zinc-900/80 border border-zinc-800 text-xs space-y-1">
                      <p className="font-semibold text-zinc-100">{contact.vehicleTitle}</p>
                      {lead.vehiclePrice > 0 && (
                        <p className="font-mono tabular-nums text-zinc-400">
                          Entrada: {formatBRL(lead.downPayment)} · Financiar:{' '}
                          <strong className="text-zinc-100">{formatBRL(lead.financedAmount)}</strong> ({lead.months}x)
                        </p>
                      )}
                      {contact.allVehicles.length > 1 && (
                        <p className="text-[11px] text-zinc-400">
                          Outros consultados: {contact.allVehicles.slice(1).join(', ')}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <a
                        href={buildWhatsAppHref(contact.phone, greeting)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopySinglePhone(contact)}
                        className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-zinc-300 bg-[#121215] border border-zinc-700 hover:bg-zinc-900/80 rounded-lg cursor-pointer"
                      >
                        {copiedKey === contact.key ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            Copiado
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Número
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadLeadVCard(lead)}
                        className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-zinc-300 bg-[#121215] border border-zinc-700 hover:bg-zinc-900/80 rounded-lg cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Agenda
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (lg+) */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-800 bg-zinc-900/70 text-xs font-semibold text-zinc-400">
                    <th className="py-3 px-4">Nome</th>
                    <th className="py-3 px-4">WhatsApp / Número</th>
                    <th className="py-3 px-4">Veículo / Simulação</th>
                    <th className="py-3 px-4">Origem e Data</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800 text-sm">
                  {filteredContacts.map((contact) => {
                    const lead = contact.latestLead;
                    const greeting = `Olá ${contact.name}! Aqui é da ${profile.brandName}. Vi seu interesse em simular ${contact.vehicleTitle}. Podemos dar continuidade ao seu atendimento?`;

                    return (
                      <tr key={contact.key} className="hover:bg-zinc-900/70 transition-colors">
                        <td className="py-3.5 px-4 align-top">
                          <p className="font-semibold text-white">{contact.name}</p>
                          {contact.cpf && (
                            <p className="text-xs font-mono tabular-nums text-zinc-400 mt-0.5">
                              CPF: {contact.cpf}
                            </p>
                          )}
                          {contact.interactionsCount > 1 && (
                            <p className="text-[11px] font-medium text-blue-400 mt-0.5">
                              {contact.interactionsCount} simulações registradas
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 align-top whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <span className="font-mono tabular-nums font-semibold text-zinc-100">
                              {contact.phone}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopySinglePhone(contact)}
                              title="Copiar número"
                              className="p-1 text-slate-400 hover:text-zinc-300 rounded cursor-pointer"
                            >
                              {copiedKey === contact.key ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <p className="font-medium text-zinc-100">{contact.vehicleTitle}</p>
                          {lead.vehiclePrice > 0 ? (
                            <p className="text-xs font-mono tabular-nums text-zinc-400 mt-0.5">
                              Entrada {formatBRL(lead.downPayment)} · Financiar{' '}
                              <strong className="text-zinc-100">{formatBRL(lead.financedAmount)}</strong> ({lead.months}x)
                            </p>
                          ) : (
                            <p className="text-xs text-zinc-400 mt-0.5 max-w-sm truncate">
                              {contact.notes}
                            </p>
                          )}
                          {contact.allVehicles.length > 1 && (
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              Também consultou: {contact.allVehicles.slice(1).join(', ')}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 align-top whitespace-nowrap">
                          <p className="text-xs font-semibold text-zinc-200">
                            {contact.channelLabel}
                          </p>
                          <p className="text-xs font-mono tabular-nums text-zinc-400 mt-0.5">
                            {contact.displayDateTime}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <a
                              href={buildWhatsAppHref(contact.phone, greeting)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              WhatsApp
                            </a>
                            <button
                              type="button"
                              onClick={() => downloadLeadVCard(lead)}
                              title="Baixar contato (.vcf) para agenda"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-zinc-300 border border-zinc-700 hover:bg-zinc-900/80 rounded-lg transition-colors cursor-pointer"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              Agenda
                            </button>
                            {onDeleteLead && (
                              confirmDeleteKey === contact.key ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmDeleteContact(contact)}
                                    className="px-2 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md cursor-pointer"
                                  >
                                    Confirmar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteKey(null)}
                                    className="px-2 py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 cursor-pointer"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(contact.key)}
                                  title="Excluir contato"
                                  className="p-1.5 text-slate-400 hover:text-red-600 border border-transparent hover:border-red-800/80 rounded-lg transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )
                            )}
                          </div>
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
