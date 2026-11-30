import { useMemo, useState, type FormEvent } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  Megaphone,
  MessageCircle,
  Plus,
  RotateCcw,
  Settings,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  BodyType,
  BrokerProfile,
  BrokerTab,
  BuyerLead,
  CommissionType,
  LeadStage,
  NegotiationPreference,
  ProspectStatus,
  SellerProspect,
  TradeInVehicleType,
  Vehicle,
  VehicleStatus,
} from '../types';
import {
  buildWhatsAppHref,
  calculateCommissionAmount,
  calculateListingPrice,
  calculateOwnerNetPrice,
  downloadLeadVCard,
  formatBRL,
  formatMileage,
  formatNegotiationSummary,
} from '../utils/formatters';
import { PARTNER_BANKS_LIST } from '../data/initialData';
import { downloadVehiclePhoto } from '../data/photoAngles';
import { BrokerAdStudio } from './BrokerAdStudio';
import { BrokerProspectsTab } from './BrokerProspectsTab';

interface BrokerPanelViewProps {
  vehicles: Vehicle[];
  leads: BuyerLead[];
  prospects: SellerProspect[];
  profile: BrokerProfile;
  onUpdateVehicleStatus: (id: string, status: VehicleStatus) => void;
  onUpdateVehicleCommission: (
    id: string,
    commissionType: CommissionType,
    commissionValue: number,
    fipePrice: number,
    listingPrice: number
  ) => void;
  onAddVehicleManually: (vehicle: Omit<Vehicle, 'id' | 'createdAt' | 'status'>) => void;
  onUpdateLeadStage: (id: string, stage: LeadStage) => void;
  onUpdateLeadApproval: (id: string, approvedBank: string, approvedInstallment: number) => void;
  onAddProspect: (prospect: Omit<SellerProspect, 'id' | 'createdAt'>) => void;
  onUpdateProspectStatus: (id: string, status: ProspectStatus) => void;
  onUpdateProfile: (profile: BrokerProfile) => void;
  onResetDemoData: () => void;
}

const VEHICLE_STATUS_LABEL: Record<VehicleStatus, { label: string; className: string }> = {
  pending: { label: 'Pendente de aprovação', className: 'text-amber-700' },
  published: { label: 'Publicado na vitrine', className: 'text-emerald-700' },
  sold: { label: 'Vendido', className: 'text-slate-500' },
};

const LEAD_STAGE_LABEL: Record<LeadStage, { label: string; className: string }> = {
  novo: { label: 'Novo lead', className: 'text-blue-700' },
  simulacao: { label: 'Simulação enviada', className: 'text-slate-700' },
  aprovado: { label: 'Crédito aprovado', className: 'text-emerald-700' },
  visita: { label: 'Visita agendada', className: 'text-amber-700' },
  fechado: { label: 'Venda fechada', className: 'text-emerald-800' },
};

export function BrokerPanelView({
  vehicles,
  leads,
  prospects,
  profile,
  onUpdateVehicleStatus,
  onUpdateVehicleCommission,
  onAddVehicleManually,
  onUpdateLeadStage,
  onUpdateLeadApproval,
  onAddProspect,
  onUpdateProspectStatus,
  onUpdateProfile,
  onResetDemoData,
}: BrokerPanelViewProps) {
  const [activeTab, setActiveTab] = useState<BrokerTab>('estoque');
  const [adStudioVehicleId, setAdStudioVehicleId] = useState<string | null>(null);
  const [inventoryFilter, setInventoryFilter] = useState<'all' | VehicleStatus>('all');
  const [leadFilter, setLeadFilter] = useState<'all' | LeadStage>('all');

  // Inline FIPE & commission editing
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);
  const [editFipePrice, setEditFipePrice] = useState('');
  const [editListingPrice, setEditListingPrice] = useState('');
  const [editCommissionType, setEditCommissionType] = useState<CommissionType>('percent');
  const [editCommissionValue, setEditCommissionValue] = useState('5');

  // Inline real bank approval editing for leads
  const [editingLeadId, setEditingLeadId] = useState<string | null>(null);
  const [editLeadBank, setEditLeadBank] = useState('');
  const [editLeadInstallment, setEditLeadInstallment] = useState('');
  const [copiedLeadId, setCopiedLeadId] = useState<string | null>(null);

  // Settings, Photo Gallery & Manual Vehicle Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<BrokerProfile>(profile);
  const [addCarOpen, setAddCarOpen] = useState(false);
  const [viewingPhotosVehicle, setViewingPhotosVehicle] = useState<Vehicle | null>(null);

  // Manual car form
  const [newBrand, setNewBrand] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newVersion, setNewVersion] = useState('');
  const [newYear, setNewYear] = useState('2022');
  const [newKm, setNewKm] = useState('40000');
  const [newBody, setNewBody] = useState<BodyType>('SUV');
  const [newOwnerName, setNewOwnerName] = useState('');
  const [newOwnerPhone, setNewOwnerPhone] = useState('');
  const [newFipePrice, setNewFipePrice] = useState('90000');
  const [newListingPrice, setNewListingPrice] = useState('90000');
  const [newCommType, setNewCommType] = useState<CommissionType>(profile.defaultCommissionType);
  const [newCommVal, setNewCommVal] = useState(String(profile.defaultCommissionValue));
  const [newNegotiationPref, setNewNegotiationPref] =
    useState<NegotiationPreference>('troca_moto_carro');
  const [newTradeInTypes, setNewTradeInTypes] = useState<TradeInVehicleType>('Moto ou Carro');
  const [newTradeInMax, setNewTradeInMax] = useState('30000');

  // Financial & Operational KPIs
  const kpis = useMemo(() => {
    const published = vehicles.filter((v) => v.status === 'published');
    const pending = vehicles.filter((v) => v.status === 'pending');
    const sold = vehicles.filter((v) => v.status === 'sold');

    const projectedCommission = published.reduce(
      (sum, v) =>
        sum +
        calculateCommissionAmount(
          calculateListingPrice(v),
          v.commissionType,
          v.commissionValue
        ),
      0
    );

    const realizedCommission = sold.reduce(
      (sum, v) =>
        sum +
        calculateCommissionAmount(
          calculateListingPrice(v),
          v.commissionType,
          v.commissionValue
        ),
      0
    );

    const activeLeads = leads.filter((l) => l.stage !== 'fechado').length;

    return {
      projectedCommission,
      realizedCommission,
      pendingCount: pending.length,
      publishedCount: published.length,
      activeLeads,
    };
  }, [vehicles, leads]);

  const filteredVehicles = useMemo(() => {
    if (inventoryFilter === 'all') return vehicles;
    return vehicles.filter((v) => v.status === inventoryFilter);
  }, [vehicles, inventoryFilter]);

  const filteredLeads = useMemo(() => {
    if (leadFilter === 'all') return leads;
    return leads.filter((l) => l.stage === leadFilter);
  }, [leads, leadFilter]);

  const startEditingCommission = (v: Vehicle) => {
    setEditingVehicleId(v.id);
    setEditFipePrice(String(v.fipePrice));
    setEditListingPrice(String(calculateListingPrice(v)));
    setEditCommissionType(v.commissionType);
    setEditCommissionValue(String(v.commissionValue));
  };

  const saveCommissionEdit = (id: string) => {
    const fipe = Math.max(0, Number(editFipePrice) || 0);
    const listing = Math.max(0, Number(editListingPrice) || 0);
    if (fipe <= 0 || listing <= 0) return;
    onUpdateVehicleCommission(
      id,
      editCommissionType,
      Math.max(0, Number(editCommissionValue) || 0),
      fipe,
      listing
    );
    setEditingVehicleId(null);
  };

  const startEditingLeadApproval = (lead: BuyerLead) => {
    setEditingLeadId(lead.id);
    setEditLeadBank(lead.approvedBank || PARTNER_BANKS_LIST[0]);
    setEditLeadInstallment(lead.approvedInstallment ? String(lead.approvedInstallment) : '');
  };

  const saveLeadApproval = (id: string) => {
    const parsedInstallment = Math.max(0, Number(editLeadInstallment) || 0);
    onUpdateLeadApproval(id, editLeadBank.trim(), parsedInstallment);
    setEditingLeadId(null);
  };

  const handleCopyLeadSheet = async (lead: BuyerLead) => {
    const text = `Ficha para simulação (${lead.operationType})
Nome completo: ${lead.name}
CPF: ${lead.cpf}
Data de nascimento: ${lead.birthDate}
Telefone: ${lead.phone}
CNH: ${lead.hasCnh ? 'Sim' : 'Não'} | Renda: ${lead.incomeProfile}
Veículo: ${lead.vehicleTitle} (${formatBRL(lead.vehiclePrice)})
Entrada: ${formatBRL(lead.downPayment)} | Financiar: ${formatBRL(lead.financedAmount)} (${lead.months}x)`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLeadId(lead.id);
      setTimeout(() => setCopiedLeadId(null), 2000);
    } catch {
      // Ignore if clipboard unavailable
    }
  };

  const openAdGeneratorFor = (vehicleId: string) => {
    setAdStudioVehicleId(vehicleId);
    setActiveTab('anuncios');
  };

  const handleSaveSettings = (e: FormEvent) => {
    e.preventDefault();
    onUpdateProfile(settingsDraft);
    setSettingsOpen(false);
  };

  const parsedNewFipe = Math.max(0, Number(newFipePrice) || 0);
  const parsedNewListing = Math.max(0, Number(newListingPrice) || 0);

  const handleManualCarSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (
      !newBrand.trim() ||
      !newModel.trim() ||
      !newOwnerName.trim() ||
      parsedNewFipe <= 0 ||
      parsedNewListing <= 0
    ) {
      return;
    }

    const acceptsTradeIn = newNegotiationPref === 'troca_moto_carro';
    const parsedTradeMax = acceptsTradeIn ? Math.max(0, Number(newTradeInMax) || 0) : undefined;

    onAddVehicleManually({
      brand: newBrand.trim(),
      model: newModel.trim(),
      version: newVersion.trim() || 'Completo',
      year: Number(newYear) || 2022,
      mileage: Number(newKm) || 40000,
      transmission: 'Automático',
      fuel: 'Flex',
      color: 'A confirmar',
      bodyType: newBody,
      city: profile.city,
      highlights: [
        'Veículo particular captado pelo corretor',
        'Disponível para financiamento bancário em até 60x',
        'Agendamento de visita acompanhado',
      ],
      imageUrl: '',
      ownerName: newOwnerName.trim(),
      ownerPhone: newOwnerPhone.trim() || '(63) 99999-0000',
      fipePrice: parsedNewFipe,
      listingPrice: parsedNewListing,
      commissionType: newCommType,
      commissionValue: Number(newCommVal) || 0,
      hasInspection: true,
      acceptsTradeIn,
      negotiationPreference: newNegotiationPref,
      tradeInAcceptedTypes: acceptsTradeIn ? newTradeInTypes : undefined,
      tradeInMaxValue: parsedTradeMax && parsedTradeMax > 0 ? parsedTradeMax : undefined,
    });

    setNewBrand('');
    setNewModel('');
    setNewVersion('');
    setNewOwnerName('');
    setNewOwnerPhone('');
    setAddCarOpen(false);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10 space-y-8">
      {/* Workspace Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Área privada do corretor · {profile.brokerName} · {profile.city}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-950 tracking-tight mt-1">
            Gestão de Consignados e Comissões
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSettingsDraft(profile);
              setSettingsOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 sm:py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            Configurar marca e comissão
          </button>
          <button
            type="button"
            onClick={() => setAddCarOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 sm:py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Novo veículo
          </button>
        </div>
      </div>

      {/* 4-Column Financial & Pipeline Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <p className="text-xs text-slate-500">Comissão projetada (estoque ativo)</p>
          <p className="font-mono tabular-nums text-lg sm:text-2xl font-bold text-slate-950 mt-1.5">
            {formatBRL(kpis.projectedCommission)}
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {kpis.publishedCount} veículos publicados
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <p className="text-xs text-slate-500">Comissões realizadas</p>
          <p className="font-mono tabular-nums text-lg sm:text-2xl font-bold text-emerald-700 mt-1.5">
            {formatBRL(kpis.realizedCommission)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Marque vendas no estoque para somar
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <p className="text-xs text-slate-500">Aguardando aprovação</p>
          <p className="font-mono tabular-nums text-lg sm:text-2xl font-bold text-amber-700 mt-1.5">
            {kpis.pendingCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Enviados por donos particulares
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <p className="text-xs text-slate-500">Leads em financiamento</p>
          <p className="font-mono tabular-nums text-lg sm:text-2xl font-bold text-blue-700 mt-1.5">
            {kpis.activeLeads}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Em atendimento no funil
          </p>
        </div>
      </div>

      {/* Workspace Segmented Navigation Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
        {(
          [
            { id: 'estoque', label: `Estoque e Comissões (${vehicles.length})` },
            { id: 'anuncios', label: 'Gerador de Anúncios' },
            { id: 'captacao', label: `Captação de Particulares (${prospects.length})` },
            { id: 'leads', label: `Leads e Financiamentos (${leads.length})` },
          ] as { id: BrokerTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === tab.id
                ? 'bg-white text-slate-950 shadow-xs'
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: INVENTORY & COMMISSIONS */}
      {activeTab === 'estoque' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-950">
                Controle de veículos consignados e margens
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Sua comissão é calculada dentro do preço anunciado. Contatos dos donos ficam visíveis apenas aqui.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'pending', label: 'Pendentes' },
                  { id: 'published', label: 'Publicados' },
                  { id: 'sold', label: 'Vendidos' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setInventoryFilter(f.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    inventoryFilter === f.id
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Veículo</th>
                  <th className="py-3 px-4">Proprietário (Privado)</th>
                  <th className="py-3 px-4 text-right">FIPE / Anúncio</th>
                  <th className="py-3 px-4 text-right">Sua Comissão</th>
                  <th className="py-3 px-4 text-right">Líquido Dono</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredVehicles.map((v) => {
                  const listingPrice = calculateListingPrice(v);
                  const commissionAmount = calculateCommissionAmount(
                    listingPrice,
                    v.commissionType,
                    v.commissionValue
                  );
                  const ownerNetPrice = calculateOwnerNetPrice(v);
                  const statusMeta = VEHICLE_STATUS_LABEL[v.status];
                  const isEditing = editingVehicleId === v.id;

                  return (
                    <tr key={v.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 align-top">
                        <p className="font-semibold text-slate-950">
                          {v.brand} {v.model} {v.version}
                        </p>
                        <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                          {v.year} · {formatMileage(v.mileage)} · {v.city}
                        </p>
                        <p className="text-[11px] text-slate-600 mt-1">
                          {formatNegotiationSummary(v)}
                        </p>
                      </td>

                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <p className="font-medium text-slate-900">{v.ownerName}</p>
                        <a
                          href={buildWhatsAppHref(
                            v.ownerPhone,
                            `Olá ${v.ownerName}, aqui é ${profile.brokerName} da ${profile.brandName} sobre o seu ${v.brand} ${v.model} ${v.year}.`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-emerald-700 hover:underline mt-0.5"
                        >
                          <MessageCircle className="w-3 h-3" />
                          {v.ownerPhone}
                        </a>
                      </td>

                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex flex-col items-end gap-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] text-slate-500">FIPE</span>
                              <input
                                type="number"
                                aria-label="Valor Tabela FIPE"
                                value={editFipePrice}
                                onChange={(e) => setEditFipePrice(e.target.value)}
                                className="w-24 px-2 py-1 text-xs font-mono tabular-nums text-right border border-slate-300 rounded-md"
                              />
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] text-slate-500">Anúncio</span>
                              <input
                                type="number"
                                aria-label="Valor anunciado"
                                value={editListingPrice}
                                onChange={(e) => setEditListingPrice(e.target.value)}
                                className="w-24 px-2 py-1 text-xs font-mono tabular-nums text-right border border-slate-300 rounded-md"
                              />
                            </div>
                          </div>
                        ) : (
                          <div>
                            <p className="font-mono tabular-nums font-bold text-slate-950">
                              {formatBRL(listingPrice)}
                            </p>
                            <p className="text-[11px] font-mono tabular-nums text-slate-500">
                              FIPE {formatBRL(v.fipePrice)}
                            </p>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <select
                              aria-label="Tipo de comissão"
                              value={editCommissionType}
                              onChange={(e) =>
                                setEditCommissionType(e.target.value as CommissionType)
                              }
                              className="px-1.5 py-1 text-xs border border-slate-300 rounded-md bg-white"
                            >
                              <option value="fixed">R$</option>
                              <option value="percent">%</option>
                            </select>
                            <input
                              type="number"
                              aria-label="Valor da comissão"
                              value={editCommissionValue}
                              onChange={(e) => setEditCommissionValue(e.target.value)}
                              className="w-20 px-2 py-1 text-xs font-mono tabular-nums text-right border border-slate-300 rounded-md"
                            />
                          </div>
                        ) : (
                          <div>
                            <p className="font-mono tabular-nums font-semibold text-emerald-700">
                              {formatBRL(commissionAmount)}
                            </p>
                            <p className="text-[11px] font-mono tabular-nums text-slate-400">
                              {v.commissionType === 'percent'
                                ? `${v.commissionValue}% inclusa`
                                : 'Fixa inclusa'}
                            </p>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {formatBRL(ownerNetPrice)}
                      </td>

                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span className={`text-xs font-semibold ${statusMeta.className}`}>
                          {statusMeta.label}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => saveCommissionEdit(v.id)}
                                className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer"
                              >
                                Salvar
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingVehicleId(null)}
                                className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </>
                          ) : (
                            <>
                              {v.status === 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => onUpdateVehicleStatus(v.id, 'published')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  Aprovar
                                </button>
                              )}
                              {v.status === 'published' && (
                                <button
                                  type="button"
                                  onClick={() => onUpdateVehicleStatus(v.id, 'sold')}
                                  className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                                >
                                  Marcar vendido
                                </button>
                              )}
                              {v.status === 'sold' && (
                                <button
                                  type="button"
                                  onClick={() => onUpdateVehicleStatus(v.id, 'published')}
                                  className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                                >
                                  Republicar
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => startEditingCommission(v)}
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
                              >
                                Comissão
                              </button>
                              {v.photos && v.photos.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setViewingPhotosVehicle(v)}
                                  title="Ver e baixar as fotos enviadas pelo proprietário"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                                >
                                  <Camera className="w-3.5 h-3.5" />
                                  Fotos ({v.photos.length})
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openAdGeneratorFor(v.id)}
                                title="Gerar textos prontos para Marketplace, Instagram e WhatsApp"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors cursor-pointer"
                              >
                                <Megaphone className="w-3.5 h-3.5" />
                                Anunciar
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: MULTI-CHANNEL AD GENERATOR */}
      {activeTab === 'anuncios' && (
        <BrokerAdStudio
          vehicles={vehicles}
          profile={profile}
          initialVehicleId={adStudioVehicleId}
        />
      )}

      {/* TAB 3: PRIVATE OWNER PROSPECTION */}
      {activeTab === 'captacao' && (
        <BrokerProspectsTab
          prospects={prospects}
          profile={profile}
          onAddProspect={onAddProspect}
          onUpdateProspectStatus={onUpdateProspectStatus}
        />
      )}

      {/* TAB 4: BUYER LEADS & FINANCING PIPELINE */}
      {activeTab === 'leads' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-950">
                Funil de compradores e aprovações bancárias
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Toda pré-análise enviada cai aqui com perfil de crédito pronto para rodar nos bancos. Depois da aprovação real, registre o banco e a parcela aprovada.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'novo', label: 'Novos' },
                  { id: 'simulacao', label: 'Em análise' },
                  { id: 'aprovado', label: 'Aprovados' },
                  { id: 'visita', label: 'Visita' },
                  { id: 'fechado', label: 'Fechados' },
                ] as const
              ).map((stage) => (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => setLeadFilter(stage.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    leadFilter === stage.id
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {stage.label}
                </button>
              ))}
            </div>
          </div>

          {filteredLeads.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Nenhum lead nesta etapa no momento.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Comprador e Perfil</th>
                    <th className="py-3 px-4">Veículo de interesse</th>
                    <th className="py-3 px-4 text-right">Saldo / Retorno Banco</th>
                    <th className="py-3 px-4">Etapa</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredLeads.map((lead) => {
                    const stageMeta = LEAD_STAGE_LABEL[lead.stage];
                    const isEditingApproval = editingLeadId === lead.id;

                    const replyMessage =
                      lead.approvedBank && lead.approvedInstallment
                        ? `Olá ${lead.name}! Aqui é da ${profile.brandName}. Fizemos a simulação no seu CPF para ${lead.vehicleTitle} e tivemos retorno pelo ${lead.approvedBank}: entrada de ${formatBRL(lead.downPayment)} + ${lead.months}x de ${formatBRL(lead.approvedInstallment)}. Podemos conversar agora?`
                        : `Olá ${lead.name}! Aqui é da ${profile.brandName}. Recebemos sua ficha de ${lead.operationType.toLowerCase()} para ${lead.vehicleTitle} (CPF ${lead.cpf}) e já estamos realizando a simulação nos bancos parceiros para te passar o resultado!`;

                    return (
                      <tr key={lead.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4 align-top whitespace-nowrap">
                          <p className="font-semibold text-slate-950">{lead.name}</p>
                          <p className="text-xs font-mono tabular-nums text-slate-700 mt-0.5">
                            CPF: {lead.cpf} · Nasc.: {lead.birthDate}
                          </p>
                          <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                            {lead.phone} · {lead.createdAt}
                          </p>
                          <p className="text-xs text-slate-600 mt-1">
                            {lead.operationType} · CNH: {lead.hasCnh ? 'Sim' : 'Não'} · {lead.incomeProfile}
                            {lead.hasTradeIn
                              ? lead.tradeInKind && lead.tradeInValue
                                ? ` · Entrada: ${lead.tradeInKind} (${formatBRL(lead.tradeInValue)})`
                                : lead.tradeInKind
                                  ? ` · Entrada: ${lead.tradeInKind}`
                                  : ' · Com troca'
                              : ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <p className="font-medium text-slate-900">{lead.vehicleTitle}</p>
                          <p className="text-xs text-slate-500 mt-0.5 max-w-md">
                            {lead.notes}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                          {isEditingApproval ? (
                            <div className="inline-flex flex-col items-end gap-1.5">
                              <select
                                aria-label="Banco aprovado"
                                value={editLeadBank}
                                onChange={(e) => setEditLeadBank(e.target.value)}
                                className="w-40 px-2 py-1 text-xs bg-white border border-slate-300 rounded-md"
                              >
                                {PARTNER_BANKS_LIST.map((bank) => (
                                  <option key={bank} value={bank}>
                                    {bank}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="number"
                                aria-label="Parcela real aprovada"
                                value={editLeadInstallment}
                                onChange={(e) => setEditLeadInstallment(e.target.value)}
                                placeholder="Parcela R$"
                                className="w-40 px-2 py-1 text-xs font-mono tabular-nums text-right bg-white border border-slate-300 rounded-md"
                              />
                            </div>
                          ) : (
                            <div>
                              <p className="font-mono tabular-nums text-xs text-slate-700">
                                {lead.operationType === 'Refinanciamento' ? (
                                  <>
                                    Refinanciar{' '}
                                    <strong className="text-slate-950">{formatBRL(lead.financedAmount)}</strong> ({lead.months}x)
                                  </>
                                ) : (
                                  <>
                                    Entrada {formatBRL(lead.downPayment)} (
                                    {lead.vehiclePrice > 0
                                      ? `${Math.round((lead.downPayment / lead.vehiclePrice) * 100)}%`
                                      : '0%'}
                                    ) · Financiar{' '}
                                    <strong className="text-slate-950">{formatBRL(lead.financedAmount)}</strong> ({lead.months}x)
                                  </>
                                )}
                              </p>
                              {lead.operationType === 'Financiamento' &&
                                lead.vehiclePrice > 0 &&
                                lead.downPayment / lead.vehiclePrice < 0.3 &&
                                !lead.approvedInstallment && (
                                  <p className="text-[11px] text-slate-500 mt-0.5">
                                    Entrada abaixo de 30% · oportunidade de oferecer alternativa na faixa
                                  </p>
                                )}
                              {lead.approvedBank && lead.approvedInstallment ? (
                                <p className="font-mono tabular-nums text-xs font-semibold text-emerald-700 mt-1">
                                  {lead.approvedBank}: {lead.months}x {formatBRL(lead.approvedInstallment)}
                                </p>
                              ) : (
                                <p className="text-xs text-amber-700 mt-1">
                                  Pronto para simular nos bancos
                                </p>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 align-top whitespace-nowrap">
                          <select
                            aria-label={`Etapa de ${lead.name}`}
                            value={lead.stage}
                            onChange={(e) =>
                              onUpdateLeadStage(lead.id, e.target.value as LeadStage)
                            }
                            className={`text-xs font-semibold bg-white border border-slate-300 rounded-md px-2.5 py-1.5 cursor-pointer ${stageMeta.className}`}
                          >
                            <option value="novo">Novo lead</option>
                            <option value="simulacao">Em análise no banco</option>
                            <option value="aprovado">Crédito aprovado</option>
                            <option value="visita">Visita agendada</option>
                            <option value="fechado">Venda fechada</option>
                          </select>
                        </td>
                        <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {isEditingApproval ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => saveLeadApproval(lead.id)}
                                  className="px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer"
                                >
                                  Salvar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingLeadId(null)}
                                  className="px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => downloadLeadVCard(lead)}
                                  title="Baixar cartão de contato (.vcf) para salvar na agenda"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                                >
                                  <UserPlus className="w-3.5 h-3.5" />
                                  Salvar agenda
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyLeadSheet(lead)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                                >
                                  {copiedLeadId === lead.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                                      Copiado
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      Copiar ficha
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => startEditingLeadApproval(lead)}
                                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                                >
                                  {lead.approvedInstallment ? 'Editar retorno' : 'Lançar retorno'}
                                </button>
                                <a
                                  href={buildWhatsAppHref(lead.phone, replyMessage)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  WhatsApp
                                </a>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Broker Settings Modal */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="settings-modal-title" className="font-display text-lg font-bold text-slate-950">
                Configurações da sua operação
              </h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Fechar configurações"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSettings} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cfg-brand" className="block text-xs font-medium text-slate-700 mb-1">
                    Nome da sua marca / loja
                  </label>
                  <input
                    id="cfg-brand"
                    type="text"
                    required
                    value={settingsDraft.brandName}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, brandName: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-broker" className="block text-xs font-medium text-slate-700 mb-1">
                    Seu nome (consultor)
                  </label>
                  <input
                    id="cfg-broker"
                    type="text"
                    required
                    value={settingsDraft.brokerName}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, brokerName: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="cfg-tagline" className="block text-xs font-medium text-slate-700 mb-1">
                  Serviços exibidos (subtítulo da marca)
                </label>
                <input
                  id="cfg-tagline"
                  type="text"
                  value={settingsDraft.tagline}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, tagline: e.target.value })
                  }
                  placeholder="Vendas · Compras · Consignação · Refinanciamento"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cfg-wa" className="block text-xs font-medium text-slate-700 mb-1">
                    WhatsApp comercial
                  </label>
                  <input
                    id="cfg-wa"
                    type="text"
                    required
                    value={settingsDraft.whatsappNumber}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, whatsappNumber: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-city" className="block text-xs font-medium text-slate-700 mb-1">
                    Cidade / Região
                  </label>
                  <input
                    id="cfg-city"
                    type="text"
                    required
                    value={settingsDraft.city}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, city: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
                <div>
                  <label htmlFor="cfg-ctype" className="block text-xs font-medium text-slate-700 mb-1">
                    Comissão padrão
                  </label>
                  <select
                    id="cfg-ctype"
                    value={settingsDraft.defaultCommissionType}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        defaultCommissionType: e.target.value as CommissionType,
                      })
                    }
                    className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="percent">Percentual (%)</option>
                    <option value="fixed">Valor fixo (R$)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="cfg-cval" className="block text-xs font-medium text-slate-700 mb-1">
                    Valor ({settingsDraft.defaultCommissionType === 'percent' ? '%' : 'R$'})
                  </label>
                  <input
                    id="cfg-cval"
                    type="number"
                    step="0.5"
                    value={settingsDraft.defaultCommissionValue}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        defaultCommissionValue: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="cfg-banks" className="block text-xs font-medium text-slate-700 mb-1">
                  Bancos parceiros de financiamento
                </label>
                <input
                  id="cfg-banks"
                  type="text"
                  value={settingsDraft.partnerBanks}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      partnerBanks: e.target.value,
                    })
                  }
                  placeholder="Banco Bradesco, Omni, Santander, BV, Itaú e Banco Pan"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onResetDemoData();
                    setSettingsOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-red-700 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restaurar dados iniciais
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                  >
                    Salvar alterações
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Vehicle Modal (for cars captured via phone / Marketplace) */}
      {addCarOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="addcar-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setAddCarOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="addcar-modal-title" className="font-display text-lg font-bold text-slate-950">
                Cadastrar veículo captado manualmente
              </h2>
              <button
                type="button"
                onClick={() => setAddCarOpen(false)}
                aria-label="Fechar cadastro"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleManualCarSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="m-brand" className="block text-xs font-medium text-slate-700 mb-1">
                    Marca *
                  </label>
                  <input
                    id="m-brand"
                    type="text"
                    required
                    value={newBrand}
                    onChange={(e) => setNewBrand(e.target.value)}
                    placeholder="Ex.: Honda, Yamaha, Toyota"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="m-model" className="block text-xs font-medium text-slate-700 mb-1">
                    Modelo *
                  </label>
                  <input
                    id="m-model"
                    type="text"
                    required
                    value={newModel}
                    onChange={(e) => setNewModel(e.target.value)}
                    placeholder="Ex.: CG 160, Corolla"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label htmlFor="m-version" className="block text-xs font-medium text-slate-700 mb-1">
                    Versão
                  </label>
                  <input
                    id="m-version"
                    type="text"
                    value={newVersion}
                    onChange={(e) => setNewVersion(e.target.value)}
                    placeholder="Ex.: Fan ESDI ou XEi 2.0 Flex CVT"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="m-body" className="block text-xs font-medium text-slate-700 mb-1">
                    Categoria
                  </label>
                  <select
                    id="m-body"
                    value={newBody}
                    onChange={(e) => setNewBody(e.target.value as BodyType)}
                    className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="SUV">SUV</option>
                    <option value="Sedan">Sedan</option>
                    <option value="Hatch">Hatch</option>
                    <option value="Moto">Moto</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="m-year" className="block text-xs font-medium text-slate-700 mb-1">
                    Ano
                  </label>
                  <input
                    id="m-year"
                    type="number"
                    value={newYear}
                    onChange={(e) => setNewYear(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="m-km" className="block text-xs font-medium text-slate-700 mb-1">
                    Quilometragem
                  </label>
                  <input
                    id="m-km"
                    type="number"
                    value={newKm}
                    onChange={(e) => setNewKm(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                <div>
                  <label htmlFor="m-owner" className="block text-xs font-medium text-slate-700 mb-1">
                    Nome do proprietário *
                  </label>
                  <input
                    id="m-owner"
                    type="text"
                    required
                    value={newOwnerName}
                    onChange={(e) => setNewOwnerName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="m-phone" className="block text-xs font-medium text-slate-700 mb-1">
                    WhatsApp do dono
                  </label>
                  <input
                    id="m-phone"
                    type="tel"
                    value={newOwnerPhone}
                    onChange={(e) => setNewOwnerPhone(e.target.value)}
                    placeholder="(19) 99999-0000"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                <div>
                  <label htmlFor="m-fipe" className="block text-xs font-medium text-slate-700 mb-1">
                    Tabela FIPE (R$, mín. 5 mil) *
                  </label>
                  <input
                    id="m-fipe"
                    type="number"
                    min={5000}
                    step={500}
                    required
                    value={newFipePrice}
                    onChange={(e) => {
                      setNewFipePrice(e.target.value);
                      setNewListingPrice(e.target.value);
                    }}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="m-listing" className="block text-xs font-medium text-slate-700 mb-1">
                    Valor anunciado (R$) *
                  </label>
                  <input
                    id="m-listing"
                    type="number"
                    min={5000}
                    step={500}
                    required
                    value={newListingPrice}
                    onChange={(e) => setNewListingPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="m-ctype" className="block text-xs font-medium text-slate-700 mb-1">
                    Comissão (inclusa)
                  </label>
                  <select
                    id="m-ctype"
                    value={newCommType}
                    onChange={(e) => setNewCommType(e.target.value as CommissionType)}
                    className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="percent">%</option>
                    <option value="fixed">Fixo (R$)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="m-cval" className="block text-xs font-medium text-slate-700 mb-1">
                    Valor da comissão
                  </label>
                  <input
                    id="m-cval"
                    type="number"
                    value={newCommVal}
                    onChange={(e) => setNewCommVal(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-200">
                <label htmlFor="m-neg" className="block text-xs font-medium text-slate-700">
                  Condição de negociação
                </label>
                <select
                  id="m-neg"
                  value={newNegotiationPref}
                  onChange={(e) => setNewNegotiationPref(e.target.value as NegotiationPreference)}
                  className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="troca_moto_carro">Pego moto ou carro até X valor na troca</option>
                  <option value="somente_venda">Somente venda (analiso propostas à vista)</option>
                </select>
                {newNegotiationPref === 'troca_moto_carro' && (
                  <div className="grid grid-cols-2 gap-3">
                    <select
                      aria-label="Tipo aceito na troca"
                      value={newTradeInTypes}
                      onChange={(e) => setNewTradeInTypes(e.target.value as TradeInVehicleType)}
                      className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="Moto ou Carro">Moto ou Carro</option>
                      <option value="Somente Moto">Somente Moto</option>
                      <option value="Somente Carro">Somente Carro</option>
                    </select>
                    <input
                      type="number"
                      min={3000}
                      step={1000}
                      aria-label="Valor máximo na troca"
                      value={newTradeInMax}
                      onChange={(e) => setNewTradeInMax(e.target.value)}
                      placeholder="Até R$"
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
              </div>

              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddCarOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Adicionar e publicar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Client Vehicle Photos Modal (for quick download to publish ads) */}
      {viewingPhotosVehicle && viewingPhotosVehicle.photos && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="photos-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs overflow-y-auto"
          onClick={() => setViewingPhotosVehicle(null)}
        >
          <div
            className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div>
                <p className="text-xs text-slate-500">
                  Fotos enviadas pelo proprietário ({viewingPhotosVehicle.ownerName})
                </p>
                <h2 id="photos-modal-title" className="font-display text-lg font-bold text-slate-950">
                  {viewingPhotosVehicle.brand} {viewingPhotosVehicle.model} {viewingPhotosVehicle.year} —{' '}
                  {viewingPhotosVehicle.photos.length} foto(s)
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const slug = `${viewingPhotosVehicle.brand}-${viewingPhotosVehicle.model}-${viewingPhotosVehicle.year}`
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-');
                    viewingPhotosVehicle.photos?.forEach((photo, idx) => {
                      setTimeout(() => downloadVehiclePhoto(photo, slug, idx), idx * 180);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Baixar todas ({viewingPhotosVehicle.photos.length})
                </button>
                <button
                  type="button"
                  onClick={() => setViewingPhotosVehicle(null)}
                  aria-label="Fechar galeria"
                  className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-4">
              {viewingPhotosVehicle.photos.map((photo, idx) => {
                const slug = `${viewingPhotosVehicle.brand}-${viewingPhotosVehicle.model}-${viewingPhotosVehicle.year}`
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-');
                return (
                  <div
                    key={photo.slotId}
                    className="rounded-lg border border-slate-200 overflow-hidden bg-slate-50 flex flex-col"
                  >
                    <div className="aspect-4/3 bg-slate-200 overflow-hidden">
                      <img
                        src={photo.dataUrl}
                        alt={photo.label}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-2.5 flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-800 truncate">
                        {String(idx + 1).padStart(2, '0')}. {photo.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => downloadVehiclePhoto(photo, slug, idx)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 shrink-0 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Salvar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
