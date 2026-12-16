import { useMemo, useState } from 'react';
import { ArrowRight, Banknote, Check, Eye, Link2, Search, Share2, SlidersHorizontal, X } from 'lucide-react';
import type { AppSection, BodyType, BrokerProfile, Vehicle } from '../types';
import { HERO_IMAGE_PATH } from '../data/initialData';
import {
  buildVehicleShareMessage,
  buildVehicleShareUrl,
  buildWhatsAppShareHref,
  calculateListingPrice,
  copyTextSafely,
  formatBRL,
  formatListingPrice,
  formatMileage,
  formatNegotiationSummary,
} from '../utils/formatters';
import { CatalogPdfPreviewModal } from './CatalogPdfPreviewModal';
import { VehicleImage } from './VehicleImage';

interface StorefrontViewProps {
  vehicles: Vehicle[];
  profile: BrokerProfile;
  onSelectVehicle: (vehicle: Vehicle) => void;
  onEnsureVehiclePhotos?: (vehicleId: string) => void | Promise<unknown>;
  onUpdateCatalogPhotos?: (vehicleId: string, slotIds: string[], locked: boolean) => void;
  onNavigate: (section: AppSection) => void;
}

type BodyFilter = 'Todos' | 'Carros' | 'Motos' | BodyType;
type SortOption = 'recentes' | 'menor-preco' | 'menor-km';

const BODY_FILTERS: BodyFilter[] = ['Todos', 'Carros', 'Motos', 'SUV', 'Sedan', 'Hatch', 'Picape', 'Caminhão'];

const MAX_PRICE_PRESETS = [
  { value: '', label: 'Qualquer valor' },
  { value: '20000', label: 'Até R$ 20 mil' },
  { value: '25000', label: 'Até R$ 25 mil' },
  { value: '35000', label: 'Até R$ 35 mil' },
  { value: '45000', label: 'Até R$ 45 mil' },
  { value: '60000', label: 'Até R$ 60 mil' },
  { value: '80000', label: 'Até R$ 80 mil' },
  { value: '100000', label: 'Até R$ 100 mil' },
  { value: '150000', label: 'Até R$ 150 mil' },
  { value: 'custom', label: 'Outro valor...' },
] as const;

export function StorefrontView({
  vehicles,
  profile,
  onSelectVehicle,
  onEnsureVehiclePhotos,
  onUpdateCatalogPhotos,
  onNavigate,
}: StorefrontViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [bodyFilter, setBodyFilter] = useState<BodyFilter>('Todos');
  const [maxPricePreset, setMaxPricePreset] = useState<string>('');
  const [customMaxPrice, setCustomMaxPrice] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortOption>('recentes');
  const [copiedVehicleId, setCopiedVehicleId] = useState<string | null>(null);
  const [openedFromDirectLink] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase();
    const params = new URLSearchParams(window.location.search);
    const hash = window.location.hash.toLowerCase();
    return (
      path === '/catalogo' ||
      path.startsWith('/catalogo/') ||
      params.get('catalogo') === '1' ||
      params.has('catalogo') ||
      hash === '#catalogo'
    );
  });
  const [catalogPreviewOpen, setCatalogPreviewOpen] = useState<boolean>(() => openedFromDirectLink);

  const activeMaxPrice = useMemo(() => {
    if (!maxPricePreset) return null;
    if (maxPricePreset === 'custom') {
      const digits = customMaxPrice.replace(/\D/g, '');
      const parsed = digits ? Number(digits) : 0;
      return parsed > 0 ? parsed : null;
    }
    const parsed = Number(maxPricePreset);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [maxPricePreset, customMaxPrice]);

  const handleCopyVehicleLink = async (vehicle: Vehicle) => {
    const shareUrl = buildVehicleShareUrl(vehicle.id);
    const ok = await copyTextSafely(shareUrl);
    if (ok) {
      setCopiedVehicleId(vehicle.id);
      setTimeout(() => {
        setCopiedVehicleId((current) => (current === vehicle.id ? null : current));
      }, 2200);
    }
  };

  const publishedVehicles = useMemo(
    () => vehicles.filter((v) => v.status === 'published'),
    [vehicles]
  );

  const filteredVehicles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = publishedVehicles.filter((v) => {
      const matchesBody =
        bodyFilter === 'Todos'
          ? true
          : bodyFilter === 'Carros'
            ? v.bodyType !== 'Moto'
            : bodyFilter === 'Motos'
              ? v.bodyType === 'Moto'
              : v.bodyType === bodyFilter;
      const searchable = `${v.brand} ${v.model} ${v.version} ${v.year} ${v.city}`.toLowerCase();
      const matchesSearch = !q || searchable.includes(q);
      const listingPrice = calculateListingPrice(v);
      const matchesMaxPrice =
        activeMaxPrice === null || (listingPrice > 0 && listingPrice <= activeMaxPrice);
      return matchesBody && matchesSearch && matchesMaxPrice;
    });

    if (sortBy === 'menor-preco') {
      return [...list].sort(
        (a, b) =>
          (calculateListingPrice(a) || Number.MAX_SAFE_INTEGER) -
          (calculateListingPrice(b) || Number.MAX_SAFE_INTEGER)
      );
    }
    if (sortBy === 'menor-km') {
      return [...list].sort((a, b) => a.mileage - b.mileage);
    }
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [publishedVehicles, searchQuery, bodyFilter, activeMaxPrice, sortBy]);

  const catalogPreviewVehicles = useMemo(
    () => (filteredVehicles.length > 0 ? filteredVehicles : publishedVehicles),
    [filteredVehicles, publishedVehicles]
  );

  const catalogFilterLabel = useMemo(() => {
    const filterParts: string[] = [];
    if (bodyFilter !== 'Todos') filterParts.push(bodyFilter);
    if (activeMaxPrice !== null) filterParts.push(`Até ${formatBRL(activeMaxPrice)}`);
    if (searchQuery.trim()) filterParts.push(`Busca: ${searchQuery.trim()}`);
    return filterParts.join(' · ') || undefined;
  }, [bodyFilter, activeMaxPrice, searchQuery]);

  return (
    <div className="space-y-8 sm:space-y-12 lg:space-y-16 pb-10 lg:pb-20">
      {/* Section 1: Storefront Hero (2-column balanced split + full-width 4-column proof strip) */}
      <section className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-7 sm:pt-8 sm:pb-10 lg:pt-14 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-stretch">
            <div className="lg:col-span-5 flex flex-col justify-center space-y-4 sm:space-y-6">
              <p className="text-xs font-medium text-blue-700">
                {profile.city} · {profile.tagline}
              </p>

              <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-950 leading-[1.1] [text-wrap:balance]">
                Precisa comprar um veículo e não tem onde financiar?
              </h1>

              <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                Fale conosco, realizamos o seu financiamento para a aquisição do seu novo veículo. Atendemos com vendas, compras, consignação de carros particulares e refinanciamento pelos principais bancos.
              </p>

              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('financiamento')}
                  className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Simular financiamento
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('vender')}
                  className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center px-5 py-3 text-sm font-semibold text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Vender meu carro ou moto
                </button>
                <a
                  href="#estoque-vitrine"
                  onClick={(e) => {
                    const target = document.getElementById('estoque-vitrine');
                    if (target) {
                      e.preventDefault();
                      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                  }}
                  className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center px-4 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 hover:text-slate-950 rounded-lg transition-colors whitespace-nowrap"
                >
                  Ver veículos disponíveis ↓
                </a>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="w-full h-52 sm:h-72 md:h-80 lg:h-full lg:min-h-[400px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                <VehicleImage
                  src={HERO_IMAGE_PATH}
                  alt="SUV seminovo selecionado em vitrine particular com financiamento"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* Full-width 4-column quantitative proof strip */}
          <div className="mt-7 lg:mt-10 pt-6 lg:pt-8 border-t border-slate-200 grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-6">
            <div>
              <p className="font-mono tabular-nums text-2xl font-bold text-slate-950">
                {publishedVehicles.length} veículos
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Carros e motos direto de particulares
              </p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-2xl font-bold text-slate-950">
                Até 60x
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Financiamento nos principais bancos
              </p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-2xl font-bold text-slate-950">
                100% Direto
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Negociação transparente com proprietários
              </p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-2xl font-bold text-slate-950">
                Até 2h
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Retorno médio na análise de crédito
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Featured Collection & Filters */}
      <section id="estoque-vitrine" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-950 tracking-tight">
                Estoque selecionado
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Carros e motos particulares disponíveis para compra à vista, financiada ou troca sob avaliação.
              </p>
            </div>
            {(activeMaxPrice !== null || searchQuery.trim() || bodyFilter !== 'Todos') && (
              <div className="inline-flex items-center gap-2 text-xs text-slate-700 bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-lg self-start sm:self-auto">
                <span>
                  <strong>{filteredVehicles.length}</strong> veículo(s)
                  {activeMaxPrice !== null ? ` até ${formatBRL(activeMaxPrice)}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setBodyFilter('Todos');
                    setMaxPricePreset('');
                    setCustomMaxPrice('');
                  }}
                  className="inline-flex items-center gap-0.5 font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Limpar
                </button>
              </div>
            )}
          </div>

          {/* Filter & Search Toolbar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
              <div className="relative flex-1 sm:max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar modelo, marca ou ano..."
                  aria-label="Buscar veículo"
                  className="w-full pl-9 pr-3 py-2.5 sm:py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:border-blue-700"
                />
              </div>

              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                <div className="relative flex items-center flex-1 sm:flex-initial">
                  <Banknote className="w-3.5 h-3.5 text-emerald-700 absolute left-3 pointer-events-none" />
                  <select
                    aria-label="Filtrar por valor máximo"
                    value={maxPricePreset}
                    onChange={(e) => setMaxPricePreset(e.target.value)}
                    className={`w-full sm:w-auto pl-8 pr-7 py-2.5 sm:py-2 min-h-[40px] sm:min-h-0 text-xs font-semibold border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 cursor-pointer ${
                      activeMaxPrice !== null
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                        : 'bg-white border-slate-300 text-slate-700'
                    }`}
                  >
                    {MAX_PRICE_PRESETS.map((opt) => (
                      <option key={opt.value || 'all'} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {maxPricePreset === 'custom' && (
                  <div className="relative flex items-center w-36">
                    <span className="text-xs font-semibold text-slate-500 absolute left-2.5 pointer-events-none">
                      R$
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={customMaxPrice}
                      onChange={(e) => setCustomMaxPrice(e.target.value)}
                      placeholder="Ex: 35000"
                      aria-label="Valor máximo personalizado"
                      className="w-full pl-8 pr-2.5 py-2 text-xs font-semibold bg-white border border-emerald-400 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                    />
                  </div>
                )}

                <div className="relative flex items-center flex-1 sm:flex-initial">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500 absolute left-3 pointer-events-none" />
                  <select
                    aria-label="Ordenar veículos"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    className="w-full sm:w-auto pl-8 pr-7 py-2.5 sm:py-2 min-h-[40px] sm:min-h-0 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-700 cursor-pointer"
                  >
                    <option value="recentes">Mais recentes</option>
                    <option value="menor-preco">Menor preço</option>
                    <option value="menor-km">Menor km</option>
                  </select>
                </div>

                {publishedVehicles.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCatalogPreviewOpen(true)}
                    title="Ver prévia do catálogo em PDF com fotos, descrições e botão WhatsApp antes de baixar"
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 min-h-[40px] sm:min-h-0 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                    Ver Catálogo
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto no-scrollbar max-w-full">
              {BODY_FILTERS.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setBodyFilter(type)}
                  className={`flex-1 sm:flex-initial px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-[36px] text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    bodyFilter === type
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 3-Column Vehicle Grid */}
        {filteredVehicles.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
            <p className="text-base font-semibold text-slate-900">
              Nenhum veículo encontrado com esse filtro
            </p>
            <p className="text-sm text-slate-600">
              Limpe os filtros ou ajuste o valor máximo para ver mais veículos disponíveis.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setBodyFilter('Todos');
                setMaxPricePreset('');
                setCustomMaxPrice('');
              }}
              className="mt-2 inline-flex items-center px-4 py-2 text-sm font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
            >
              Limpar filtros
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 lg:gap-6">
            {filteredVehicles.map((vehicle) => {
              const listingPrice = calculateListingPrice(vehicle);

              return (
                <article
                  key={vehicle.id}
                  onClick={() => onSelectVehicle(vehicle)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectVehicle(vehicle);
                    }
                  }}
                  tabIndex={0}
                  role="button"
                  aria-label={`Ver detalhes de ${vehicle.brand} ${vehicle.model} ${vehicle.year}`}
                  className="group bg-white border border-slate-200 rounded-xl overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-slate-300 cursor-pointer flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                >
                  {/* 16:9 Uncut Image Dominant Area */}
                  <div className="aspect-video bg-slate-900 overflow-hidden">
                    <VehicleImage
                      src={vehicle.imageUrl}
                      fallbackSrcs={vehicle.photos?.map((p) => p.dataUrl)}
                      alt={`${vehicle.brand} ${vehicle.model} ${vehicle.year}`}
                      title={`${vehicle.brand} ${vehicle.model}`}
                      fit="contain"
                      className="transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  </div>

                  {/* Clean Card Body — Identical field order, zero pill badges */}
                  <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-slate-500">
                        {vehicle.brand} · {vehicle.bodyType} · {vehicle.city}
                      </p>
                      <h3 className="font-display text-lg font-bold text-slate-950 leading-snug">
                        {vehicle.model} {vehicle.version}
                      </h3>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        {vehicle.year} · {formatMileage(vehicle.mileage)} · {vehicle.transmission} · {vehicle.fuel}
                      </p>
                    </div>

                    <div className="pt-4 border-t border-slate-100 flex flex-wrap items-end justify-between gap-2.5">
                      <div>
                        <p className="font-mono tabular-nums text-xl font-bold text-slate-950">
                          {formatListingPrice(listingPrice)}
                        </p>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {listingPrice <= 0
                            ? 'Analisamos propostas à vista'
                            : vehicle.fipePrice > 0 && listingPrice < vehicle.fipePrice
                              ? `Abaixo da FIPE (${formatBRL(vehicle.fipePrice)}) · à vista/financiado`
                              : vehicle.fipePrice > 0 && listingPrice === vehicle.fipePrice
                                ? 'Preço Tabela FIPE · à vista ou financiado'
                                : 'Valor à vista ou financiado'}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {formatNegotiationSummary(vehicle)}
                        </p>
                      </div>
                      <span className="inline-flex items-center px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 group-hover:bg-blue-700 group-hover:text-white group-hover:border-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0">
                        {listingPrice > 0 ? 'Ver e simular →' : 'Enviar proposta →'}
                      </span>
                    </div>

                    {/* Share / Send to someone action bar */}
                    <div
                      className="pt-3 border-t border-slate-100 flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <a
                        href={buildWhatsAppShareHref(buildVehicleShareMessage(vehicle, profile))}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Share2 className="w-3.5 h-3.5 shrink-0" />
                        Enviar para alguém
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopyVehicleLink(vehicle)}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {copiedVehicleId === vehicle.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            Copiado!
                          </>
                        ) : (
                          <>
                            <Link2 className="w-3.5 h-3.5 shrink-0" />
                            Copiar link
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 3: Private Owner Consignment Bridge */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-slate-950 text-white rounded-xl p-6 sm:p-10 lg:p-12 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
          <div className="lg:col-span-8 space-y-3">
            <p className="text-xs font-medium text-slate-300 tracking-wide">
              Para proprietários particulares
            </p>
            <h2 className="font-display text-xl sm:text-3xl font-bold tracking-tight [text-wrap:balance]">
              Quer vender seu carro ou moto pelo preço justo sem perder venda por falta de financiamento?
            </h2>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
              Na consignação virtual da {profile.brandName}, o veículo continua na sua garagem enquanto anunciamos nos principais canais, filtramos curiosos e aprovamos financiamento bancário para o comprador. Você só paga comissão quando a venda é concluída.
            </p>
          </div>
          <div className="lg:col-span-4 flex lg:justify-end">
            <button
              type="button"
              onClick={() => onNavigate('vender')}
              className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold text-slate-950 bg-white hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Cadastrar meu veículo
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>
      <CatalogPdfPreviewModal
        isOpen={catalogPreviewOpen}
        vehicles={catalogPreviewVehicles}
        profile={profile}
        filterLabel={catalogFilterLabel}
        readOnly
        defaultViewMode={openedFromDirectLink ? 'all' : 'single'}
        onEnsureVehiclePhotos={onEnsureVehiclePhotos}
        onUpdateCatalogPhotos={onUpdateCatalogPhotos}
        onClose={() => {
          setCatalogPreviewOpen(false);
          try {
            const url = new URL(window.location.href);
            if (url.pathname.toLowerCase().startsWith('/catalogo') || url.searchParams.has('catalogo')) {
              url.pathname = '/';
              url.searchParams.delete('catalogo');
              url.hash = '';
              window.history.replaceState({}, '', url.toString());
            }
          } catch {
            // Ignore history API restrictions
          }
        }}
      />
    </div>
  );
}
