import { useMemo, useState, type MouseEvent } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  MessageCircle,
  Search,
  Share2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { BodyType, BrokerProfile, BuyerLead, Vehicle } from '../types';
import {
  buildVehicleShareUrl,
  buildWhatsAppHref,
  calculateListingPrice,
  copyTextSafely,
  downloadBrokerVCard,
  formatBRL,
  formatListingPrice,
  formatMileage,
} from '../utils/formatters';
import { buildVehicleCatalogDetails, buildVehicleCatalogPdf } from '../utils/catalogPdf';
import { VehicleImage } from './VehicleImage';
import { VerifiedSeal } from './Header';
import { VipInlineBanner } from './VipLeadCapture';

interface StandaloneCatalogViewProps {
  vehicles: Vehicle[];
  profile: BrokerProfile;
  onSelectVehicle: (vehicle: Vehicle) => void;
  onEnsureVehiclePhotos?: (vehicleId: string) => void | Promise<unknown>;
  onCreateLead: (lead: Omit<BuyerLead, 'id' | 'createdAt' | 'stage'>) => void;
}

type CatalogBodyFilter = 'Todos' | 'Carros' | 'Motos' | BodyType;
type CatalogSortOption = 'recentes' | 'menor-preco' | 'menor-km';

const CATEGORY_TABS: CatalogBodyFilter[] = [
  'Todos',
  'Carros',
  'Motos',
  'SUV',
  'Picape',
  'Sedan',
  'Hatch',
];

export function StandaloneCatalogView({
  vehicles,
  profile,
  onSelectVehicle,
  onEnsureVehiclePhotos,
  onCreateLead,
}: StandaloneCatalogViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [bodyFilter, setBodyFilter] = useState<CatalogBodyFilter>('Todos');
  const [maxPricePreset, setMaxPricePreset] = useState<string>('');
  const [sortBy, setSortBy] = useState<CatalogSortOption>('recentes');
  const [copiedVehicleId, setCopiedVehicleId] = useState<string | null>(null);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{ done: number; total: number } | null>(null);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);
  const [cardPhotoIndex, setCardPhotoIndex] = useState<Record<string, number>>({});
  const [loadingPhotoCardId, setLoadingPhotoCardId] = useState<string | null>(null);

  const publishedVehicles = useMemo(
    () => vehicles.filter((v) => v.status === 'published'),
    [vehicles]
  );

  const activeMaxPrice = useMemo(() => {
    if (!maxPricePreset) return null;
    const parsed = Number(maxPricePreset);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [maxPricePreset]);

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
      const searchable = `${v.brand} ${v.model} ${v.version} ${v.year} ${v.color} ${v.city} ${v.highlights.join(' ')}`.toLowerCase();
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

  const hasActiveFilters =
    bodyFilter !== 'Todos' || activeMaxPrice !== null || searchQuery.trim().length > 0;

  const generalWhatsAppHref = buildWhatsAppHref(
    profile.whatsappNumber,
    `Olá! Vim pelo catálogo online da ${profile.brandName} e gostaria de informações sobre os veículos disponíveis e simulação de financiamento.`
  );

  const handleCopyVehicleLink = async (vehicleId: string) => {
    const shareUrl = buildVehicleShareUrl(vehicleId);
    const ok = await copyTextSafely(shareUrl);
    if (ok) {
      setCopiedVehicleId(vehicleId);
      setTimeout(() => {
        setCopiedVehicleId((cur) => (cur === vehicleId ? null : cur));
      }, 2200);
    }
  };

  const handleCycleCardPhoto = async (
    e: MouseEvent<HTMLButtonElement>,
    vehicle: Vehicle,
    direction: 1 | -1
  ) => {
    e.stopPropagation();
    const currentPhotos =
      Array.isArray(vehicle.photos) && vehicle.photos.length > 0
        ? vehicle.photos
        : vehicle.imageUrl
          ? [{ slotId: 'cover', label: 'Foto principal', dataUrl: vehicle.imageUrl }]
          : [];

    if (currentPhotos.length > 1) {
      const currentIdx = cardPhotoIndex[vehicle.id] ?? 0;
      const nextIdx = (currentIdx + direction + currentPhotos.length) % currentPhotos.length;
      setCardPhotoIndex((prev) => ({ ...prev, [vehicle.id]: nextIdx }));
      return;
    }

    if (!onEnsureVehiclePhotos || loadingPhotoCardId === vehicle.id) return;
    setLoadingPhotoCardId(vehicle.id);
    try {
      const hydrated = (await onEnsureVehiclePhotos(vehicle.id)) as Vehicle | null | undefined;
      const loadedCount = hydrated?.photos?.length ?? 0;
      if (loadedCount > 1) {
        const nextIdx = direction === 1 ? 1 : loadedCount - 1;
        setCardPhotoIndex((prev) => ({ ...prev, [vehicle.id]: nextIdx }));
      }
    } finally {
      setLoadingPhotoCardId((cur) => (cur === vehicle.id ? null : cur));
    }
  };

  const handleDownloadCatalogPdf = async () => {
    const targetList = filteredVehicles.length > 0 ? filteredVehicles : publishedVehicles;
    if (targetList.length === 0 || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    setPdfProgress({ done: 0, total: targetList.length });
    setPdfNotice(null);

    try {
      const filterParts: string[] = [];
      if (bodyFilter !== 'Todos') filterParts.push(bodyFilter);
      if (activeMaxPrice !== null) filterParts.push(`Até ${formatBRL(activeMaxPrice)}`);
      if (searchQuery.trim()) filterParts.push(`Busca: ${searchQuery.trim()}`);

      const { file } = await buildVehicleCatalogPdf({
        vehicles: targetList,
        profile,
        filterLabel: filterParts.join(' · ') || undefined,
        useVisualSelection: false,
        onEnsureVehiclePhotos,
        onProgress: (done, total) => setPdfProgress({ done, total }),
      });

      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setPdfNotice('Catálogo em PDF baixado com sucesso!');
      setTimeout(() => setPdfNotice(null), 5000);
    } catch {
      setPdfNotice('Não foi possível gerar o PDF agora. Tente novamente em instantes.');
    } finally {
      setIsDownloadingPdf(false);
      setPdfProgress(null);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#09090B] text-zinc-100">
      {/* Slim 1-row Exclusive Catalog Header (zero admin links) */}
      <header className="sticky top-0 z-40 bg-[#09090B]/95 backdrop-blur-sm border-b border-zinc-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="min-w-0 flex items-center gap-1.5">
            <span className="font-display text-sm sm:text-base font-bold tracking-tight text-white truncate">
              {profile.brandName}
            </span>
            <VerifiedSeal className="w-4 h-4 shrink-0" />
          </div>

          <a
            href={generalWhatsAppHref}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>WhatsApp</span>
          </a>
        </div>
      </header>

      <main className="flex-1">
        {/* Clean Editorial Catalog Intro */}
        <section className="bg-[#111114] border-b border-zinc-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
              <div className="space-y-2 max-w-3xl">
                <p className="text-xs font-medium text-blue-400">
                  {profile.city} · Catálogo oficial atualizado
                </p>
                <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
                  Catálogo de Veículos Disponíveis
                </h1>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Financiamos em até 60x pelos principais bancos · Facilitamos a entrada no cartão de crédito em até 12x · Documentos em dia, só transferir · Analisamos trocas.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadCatalogPdf}
                  disabled={isDownloadingPdf || publishedVehicles.length === 0}
                  className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-zinc-100 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {isDownloadingPdf ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      {pdfProgress && pdfProgress.total > 0
                        ? `Gerando PDF (${pdfProgress.done}/${pdfProgress.total})...`
                        : 'Gerando PDF...'}
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4 shrink-0" />
                      Baixar catálogo PDF
                    </>
                  )}
                </button>
              </div>
            </div>

            {pdfNotice && (
              <p className="mt-3 text-xs font-medium text-emerald-400">
                {pdfNotice}
              </p>
            )}
          </div>
        </section>

        {/* Search, Category Filters & Showroom Grid */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
          {/* Filter Controls */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-6 relative">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar marca, modelo, ano ou item (ex: Corolla, Civic, Hilux, ar)..."
                  aria-label="Buscar veículos no catálogo"
                  className="w-full min-h-[44px] pl-10 pr-9 py-2.5 text-sm bg-[#121215] border border-zinc-800 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Limpar busca"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="md:col-span-3">
                <select
                  value={maxPricePreset}
                  onChange={(e) => setMaxPricePreset(e.target.value)}
                  aria-label="Filtrar por faixa de valor"
                  className="w-full min-h-[44px] px-3 py-2.5 text-sm bg-[#121215] border border-zinc-800 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="">Qualquer valor</option>
                  <option value="35000">Até R$ 35.000</option>
                  <option value="50000">Até R$ 50.000</option>
                  <option value="70000">Até R$ 70.000</option>
                  <option value="100000">Até R$ 100.000</option>
                  <option value="150000">Até R$ 150.000</option>
                </select>
              </div>

              <div className="md:col-span-3 flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-zinc-500 shrink-0 hidden sm:block" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as CatalogSortOption)}
                  aria-label="Ordenar veículos"
                  className="w-full min-h-[44px] px-3 py-2.5 text-sm bg-[#121215] border border-zinc-800 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="recentes">Mais recentes</option>
                  <option value="menor-preco">Menor preço</option>
                  <option value="menor-km">Menor quilometragem</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-[#121215] border border-zinc-800 rounded-lg overflow-x-auto max-w-full">
                {CATEGORY_TABS.map((tab) => {
                  const active = bodyFilter === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setBodyFilter(tab)}
                      className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-zinc-800 text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {tab}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-3 text-xs text-zinc-400">
                <span className="font-mono tabular-nums font-medium text-zinc-200">
                  {filteredVehicles.length} veículo{filteredVehicles.length === 1 ? '' : 's'} disponíve
                  {filteredVehicles.length === 1 ? 'l' : 'is'}
                </span>
                {hasActiveFilters && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setBodyFilter('Todos');
                        setMaxPricePreset('');
                      }}
                      className="font-semibold text-blue-400 hover:text-blue-300 cursor-pointer"
                    >
                      Limpar filtros
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Vehicle Grid */}
          {filteredVehicles.length === 0 ? (
            <div className="bg-[#121215] border border-zinc-800 rounded-xl p-8 sm:p-12 text-center space-y-3">
              <p className="font-display text-lg font-bold text-white">
                Nenhum veículo encontrado com esse filtro
              </p>
              <p className="text-sm text-zinc-400 max-w-md mx-auto">
                Limpe os filtros para ver todo o catálogo ou fale conosco no WhatsApp informando o modelo que você procura.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setBodyFilter('Todos');
                      setMaxPricePreset('');
                    }}
                    className="min-h-[42px] px-4 py-2 text-sm font-semibold text-zinc-100 bg-zinc-800 hover:bg-zinc-700 rounded-lg transition-colors cursor-pointer"
                  >
                    Ver todos os veículos
                  </button>
                )}
                <a
                  href={generalWhatsAppHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  Falar no WhatsApp
                </a>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
              {filteredVehicles.map((vehicle) => {
                const listingPrice = calculateListingPrice(vehicle);
                const details = buildVehicleCatalogDetails(vehicle);
                const combinedSpecs = [...details.equipmentTags, ...details.extraDescriptions];
                const featuresLine = combinedSpecs.slice(0, 4).join(' · ');
                const waVehicleHref = buildWhatsAppHref(
                  profile.whatsappNumber,
                  `Olá! Vi no catálogo online o *${vehicle.brand} ${vehicle.model} ${vehicle.version} ${vehicle.year}* (${formatListingPrice(listingPrice)}) e quero mais detalhes e simulação de financiamento.`
                );

                const loadedPhotos =
                  Array.isArray(vehicle.photos) && vehicle.photos.length > 0
                    ? vehicle.photos
                    : vehicle.imageUrl
                      ? [{ slotId: 'cover', label: 'Foto principal', dataUrl: vehicle.imageUrl }]
                      : [];
                const activeIdx = Math.min(cardPhotoIndex[vehicle.id] ?? 0, Math.max(0, loadedPhotos.length - 1));
                const activePhotoSrc = loadedPhotos[activeIdx]?.dataUrl || vehicle.imageUrl;
                const hasMorePhotos = loadedPhotos.length > 1 || Boolean(vehicle.hasCloudGallery);
                const isCardLoadingPhoto = loadingPhotoCardId === vehicle.id;

                return (
                  <article
                    key={vehicle.id}
                    className="group bg-[#121215] border border-zinc-800 hover:border-zinc-700 rounded-xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(0,0,0,0.55)]"
                  >
                    {/* Lead with Imagery (4:3 uniform aspect ratio) + inline multi-photo arrows */}
                    <div className="relative w-full aspect-[4/3] bg-black overflow-hidden">
                      <button
                        type="button"
                        onClick={() => onSelectVehicle(vehicle)}
                        aria-label={`Abrir galeria de ${vehicle.brand} ${vehicle.model} ${vehicle.year}`}
                        className="block w-full h-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <VehicleImage
                          src={activePhotoSrc}
                          alt={`${vehicle.brand} ${vehicle.model} ${vehicle.year}`}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      </button>

                      {hasMorePhotos && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => handleCycleCardPhoto(e, vehicle, -1)}
                            disabled={isCardLoadingPhoto}
                            aria-label="Foto anterior"
                            className="absolute left-2 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-black/70 hover:bg-black/90 border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
                          >
                            {isCardLoadingPhoto ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <ChevronLeft className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleCycleCardPhoto(e, vehicle, 1)}
                            disabled={isCardLoadingPhoto}
                            aria-label="Próxima foto"
                            className="absolute right-2 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-black/70 hover:bg-black/90 border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
                          >
                            {isCardLoadingPhoto ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </button>
                          <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none flex items-end justify-end px-3 pb-2">
                            <span className="font-mono tabular-nums text-[11px] font-medium text-zinc-100">
                              {loadedPhotos.length > 1
                                ? `${activeIdx + 1}/${loadedPhotos.length} fotos`
                                : 'Mais fotos ›'}
                            </span>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Clean Unboxed Metadata + Pricing + Actions */}
                    <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-2">
                        <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-xs text-zinc-400">
                          <span className="font-mono tabular-nums font-medium text-zinc-200">
                            {vehicle.year}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{formatMileage(vehicle.mileage)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{vehicle.transmission}</span>
                          <span aria-hidden="true">·</span>
                          <span>{vehicle.fuel}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => onSelectVehicle(vehicle)}
                          className="block text-left cursor-pointer"
                        >
                          <h2 className="font-display text-lg font-bold text-white leading-snug group-hover:text-blue-400 transition-colors">
                            {vehicle.brand} {vehicle.model}
                          </h2>
                          {vehicle.version && (
                            <p className="text-xs text-zinc-400 mt-0.5 truncate">
                              {vehicle.version}
                              {vehicle.color ? ` · ${vehicle.color}` : ''}
                            </p>
                          )}
                        </button>

                        {featuresLine && (
                          <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">
                            {featuresLine}
                          </p>
                        )}
                      </div>

                      <div className="pt-3 border-t border-zinc-800 space-y-3">
                        <div className="flex items-baseline justify-between gap-2">
                          <div>
                            <p className="font-mono tabular-nums text-xl font-bold text-white">
                              {formatListingPrice(listingPrice)}
                            </p>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              Financiamos · Entrada até 12x no cartão
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleCopyVehicleLink(vehicle.id)}
                            title="Copiar link deste veículo"
                            aria-label={`Copiar link de ${vehicle.brand} ${vehicle.model}`}
                            className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer shrink-0"
                          >
                            {copiedVehicleId === vehicle.id ? (
                              <Check className="w-4 h-4 text-emerald-400" />
                            ) : (
                              <Share2 className="w-4 h-4" />
                            )}
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectVehicle(vehicle)}
                            className="min-h-[42px] px-3 py-2 text-xs font-semibold text-zinc-100 bg-zinc-800 hover:bg-zinc-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Ver fotos e simular
                          </button>
                          <a
                            href={waVehicleHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap"
                          >
                            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                            WhatsApp
                          </a>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-2">
          <VipInlineBanner
            profile={profile}
            channel="lista_vip_catalogo"
            onCreateLead={onCreateLead}
          />
        </section>
      </main>

      {/* Quiet Customer-Only Footer (zero admin/broker links) */}
      <footer className="bg-[#111114] border-t border-zinc-800 mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-zinc-400">
          <div className="space-y-0.5">
            <p className="inline-flex items-center gap-1.5 font-display text-sm font-bold text-white">
              <span>{profile.brandName}</span>
              <VerifiedSeal className="w-4 h-4" />
            </p>
            <p className="text-zinc-300">
              {profile.city} · WhatsApp {profile.whatsappNumber}
            </p>
            <p>
              Financiamento em até 60x · Entrada facilitada no cartão até 12x · Documentos em dia
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => downloadBrokerVCard(profile)}
              className="font-semibold text-blue-400 hover:text-blue-300 transition-colors cursor-pointer"
            >
              Salvar contato (.vcf)
            </button>
            <a
              href={generalWhatsAppHref}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Chamar no WhatsApp
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
