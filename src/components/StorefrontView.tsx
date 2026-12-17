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
  const [catalogPreviewOpen, setCatalogPreviewOpen] = useState<boolean>(false);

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
      <section className="bg-[#111114] border-b border-zinc-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-7 sm:pt-8 sm:pb-10 lg:pt-14 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-stretch">
            <div className="lg:col-span-5 flex flex-col justify-center space-y-4 sm:space-y-6">
              <p className="text-xs font-medium text-blue-400">
                {profile.city} · {profile.tagline}
              </p>

              <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-[1.1] [text-wrap:balance]">
                Precisa comprar um veículo e não tem onde financiar?
              </h1>

              <p className="text-sm sm:text-base text-zinc-400 leading-relaxed max-w-xl">
                Fale conosco, realizamos o seu financiamento para a aquisição do seu novo veículo. Atendemos com vendas, compras, consignação de carros particulares e refinanciamento pelos principais bancos.
              </p>

              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('financiamento')}
                  className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Simular financiamento
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('vender')}
                  className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center px-5 py-3 text-sm font-semibold text-blue-300 bg-blue-950/60 border border-blue-800/70 hover:bg-blue-900/60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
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
                  className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center px-4 py-2.5 text-sm font-semibold text-zinc-200 bg-zinc-800 hover:bg-zinc-700 hover:text-white rounded-lg transition-colors whitespace-nowrap"
                >
                  Ver veículos disponíveis ↓
                </a>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="w-full h-52 sm:h-72 md:h-80 lg:h-full lg:min-h-[400px] rounded-xl overflow-hidden border border-zinc-800 bg-black">
                <VehicleImage
                  src={HERO_IMAGE_PATH}
                  alt="SUV seminovo selecionado em vitrine particular com financiamento"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* Full-width 4-column quantitative proof strip */}
          <div className="mt-7 lg:mt-10 pt-6 lg:pt-8 border-t border-zinc-800 grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-6">
            <div>
              <p className="font-mono tabular-nums text-2xl font-bold text-white">
                {publishedVehicles.length} veículos
              </p>
              <p className="text-xs text-zinc-400 mt-1">
                Carros e motos direto de particulares
              </p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-2xl font-bold text-white">
                Até 60x
              </p>
              <p className="text-xs text-zinc-400 mt-1">
                Financiamento nos principais bancos
              </p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-2xl font-bold text-white">
                100% Direto
              </p>
              <p className="text-xs text-zinc-400 mt-1">
                Negociação transparente com proprietários
              </p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-2xl font-bold text-white">
                Até 2h
              </p>
              <p className="text-xs text-zinc-400 mt-1">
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
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                Estoque selecionado
              </h2>
              <p className="text-sm text-zinc-400 mt-1">
                Carros e motos particulares disponíveis para compra à vista, financiada ou troca sob avaliação.
              </p>
            </div>
            {(activeMaxPrice !== null || searchQuery.trim() || bodyFilter !== 'Todos') && (
              <div className="inline-flex items-center gap-2 text-xs text-zinc-200 bg-zinc-900 border border-zinc-800 px-3 py-1.5 rounded-lg self-start sm:self-auto">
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
                  className="inline-flex items-center gap-0.5 font-semibold text-blue-400 hover:text-blue-300 cursor-pointer"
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
                <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar modelo, marca ou ano..."
                  aria-label="Buscar veículo"
                  className="w-full pl-9 pr-3 py-2.5 sm:py-2 text-sm bg-[#121215] border border-zinc-800 text-zinc-100 placeholder:text-zinc-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>

              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                <div className="relative flex items-center flex-1 sm:flex-initial">
                  <Banknote className="w-3.5 h-3.5 text-emerald-400 absolute left-3 pointer-events-none" />
                  <select
                    aria-label="Filtrar por valor máximo"
                    value={maxPricePreset}
                    onChange={(e) => setMaxPricePreset(e.target.value)}
                    className={`w-full sm:w-auto pl-8 pr-7 py-2.5 sm:py-2 min-h-[40px] sm:min-h-0 text-xs font-semibold border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer ${
                      activeMaxPrice !== null
                        ? 'bg-emerald-950/70 border-emerald-700 text-emerald-200'
                        : 'bg-[#121215] border-zinc-800 text-zinc-200'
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
                    <span className="text-xs font-semibold text-zinc-400 absolute left-2.5 pointer-events-none">
                      R$
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={customMaxPrice}
                      onChange={(e) => setCustomMaxPrice(e.target.value)}
                      placeholder="Ex: 35000"
                      aria-label="Valor máximo personalizado"
                      className="w-full pl-8 pr-2.5 py-2 text-xs font-semibold bg-[#121215] text-zinc-100 border border-emerald-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                )}

                <div className="relative flex items-center flex-1 sm:flex-initial">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-400 absolute left-3 pointer-events-none" />
                  <select
                    aria-label="Ordenar veículos"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    className="w-full sm:w-auto pl-8 pr-7 py-2.5 sm:py-2 min-h-[40px] sm:min-h-0 text-xs font-medium bg-[#121215] border border-zinc-800 rounded-lg text-zinc-200 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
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
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 min-h-[40px] sm:min-h-0 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                    Ver Catálogo
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#121215] border border-zinc-800 rounded-lg overflow-x-auto no-scrollbar max-w-full">
              {BODY_FILTERS.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setBodyFilter(type)}
                  className={`flex-1 sm:flex-initial px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-[36px] text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    bodyFilter === type
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-white'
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
          <div className="bg-[#121215] border border-zinc-800 rounded-xl p-12 text-center space-y-3">
            <p className="text-base font-semibold text-white">
              Nenhum veículo encontrado com esse filtro
            </p>
            <p className="text-sm text-zinc-400">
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
              className="mt-2 inline-flex items-center px-4 py-2 text-sm font-semibold text-blue-400 hover:text-blue-300 cursor-pointer"
            >
              Limpar filtros
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 lg:gap-6">
            {filteredVehicles.map((vehicle) => {
              const listingPrice = calculateListingPrice(vehicle);
              const hasMorePhotos = (vehicle.photos?.length ?? 0) > 1 || Boolean(vehicle.hasCloudGallery);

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
                  className="group bg-[#121215] border border-zinc-800 hover:border-zinc-700 rounded-xl overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(0,0,0,0.55)] cursor-pointer flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  {/* 16:9 Uncut Image Dominant Area */}
                  <div className="relative aspect-video bg-black overflow-hidden">
                    <VehicleImage
                      src={vehicle.imageUrl}
                      fallbackSrcs={vehicle.photos?.map((p) => p.dataUrl)}
                      alt={`${vehicle.brand} ${vehicle.model} ${vehicle.year}`}
                      title={`${vehicle.brand} ${vehicle.model}`}
                      fit="contain"
                      className="transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                    {hasMorePhotos && (
                      <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/80 to-transparent pointer-events-none flex items-end justify-end px-2.5 pb-1.5">
                        <span className="font-mono tabular-nums text-[11px] font-medium text-zinc-200">
                          {(vehicle.photos?.length ?? 0) > 1
                            ? `${vehicle.photos?.length} fotos`
                            : 'Ver mais fotos'}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Clean Card Body — Identical field order, zero pill badges */}
                  <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-zinc-400">
                        {vehicle.brand} · {vehicle.bodyType} · {vehicle.city}
                      </p>
                      <h3 className="font-display text-lg font-bold text-white leading-snug group-hover:text-blue-400 transition-colors">
                        {vehicle.model} {vehicle.version}
                      </h3>
                      <p className="text-xs text-zinc-400 font-mono tabular-nums">
                        {vehicle.year} · {formatMileage(vehicle.mileage)} · {vehicle.transmission} · {vehicle.fuel}
                      </p>
                    </div>

                    <div className="pt-4 border-t border-zinc-800 flex flex-wrap items-end justify-between gap-2.5">
                      <div>
                        <p className="font-mono tabular-nums text-xl font-bold text-white">
                          {formatListingPrice(listingPrice)}
                        </p>
                        <p className="text-xs text-zinc-400 mt-0.5">
                          {listingPrice <= 0
                            ? 'Analisamos propostas à vista'
                            : vehicle.fipePrice > 0 && listingPrice < vehicle.fipePrice
                              ? `Abaixo da FIPE (${formatBRL(vehicle.fipePrice)}) · à vista/financiado`
                              : vehicle.fipePrice > 0 && listingPrice === vehicle.fipePrice
                                ? 'Preço Tabela FIPE · à vista ou financiado'
                                : 'Valor à vista ou financiado'}
                        </p>
                        <p className="text-[11px] text-zinc-500 mt-0.5">
                          {formatNegotiationSummary(vehicle)}
                        </p>
                      </div>
                      <span className="inline-flex items-center px-3 py-2 text-xs font-semibold text-blue-300 bg-blue-950/60 border border-blue-800/70 group-hover:bg-blue-600 group-hover:text-white group-hover:border-blue-600 rounded-lg transition-colors whitespace-nowrap shrink-0">
                        {listingPrice > 0 ? 'Ver e simular →' : 'Enviar proposta →'}
                      </span>
                    </div>

                    {/* Share / Send to someone action bar */}
                    <div
                      className="pt-3 border-t border-zinc-800 flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <a
                        href={buildWhatsAppShareHref(buildVehicleShareMessage(vehicle, profile))}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-800/70 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Share2 className="w-3.5 h-3.5 shrink-0" />
                        Enviar para alguém
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopyVehicleLink(vehicle)}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {copiedVehicleId === vehicle.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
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
        <div className="bg-[#121215] border border-zinc-800 text-white rounded-xl p-6 sm:p-10 lg:p-12 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
          <div className="lg:col-span-8 space-y-3">
            <p className="text-xs font-medium text-blue-400 tracking-wide">
              Para proprietários particulares
            </p>
            <h2 className="font-display text-xl sm:text-3xl font-bold tracking-tight [text-wrap:balance]">
              Quer vender seu carro ou moto pelo preço justo sem perder venda por falta de financiamento?
            </h2>
            <p className="text-sm sm:text-base text-zinc-400 leading-relaxed max-w-2xl">
              Na consignação virtual da {profile.brandName}, o veículo continua na sua garagem enquanto anunciamos nos principais canais, filtramos curiosos e aprovamos financiamento bancário para o comprador. Você só paga comissão quando a venda é concluída.
            </p>
          </div>
          <div className="lg:col-span-4 flex lg:justify-end">
            <button
              type="button"
              onClick={() => onNavigate('vender')}
              className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold text-zinc-950 bg-white hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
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
        defaultViewMode="single"
        onEnsureVehiclePhotos={onEnsureVehiclePhotos}
        onUpdateCatalogPhotos={onUpdateCatalogPhotos}
        onClose={() => setCatalogPreviewOpen(false)}
      />
    </div>
  );
}
