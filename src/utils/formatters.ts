import type { BrokerProfile, BuyerLead, CommissionType, Vehicle } from '../types';

export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}

export function formatListingPrice(value: number): string {
  if (!value || value <= 0) return 'Sob consulta';
  return formatBRL(value);
}

export function formatMileage(km: number): string {
  if (!km || km <= 0) return 'Km sob consulta';
  return `${new Intl.NumberFormat('pt-BR').format(Math.round(km))} km`;
}

export function calculateListingPrice(
  vehicle: Pick<Vehicle, 'fipePrice' | 'listingPrice'>
): number {
  return Math.max(0, Math.round(vehicle.listingPrice));
}

export function calculateCommissionAmount(
  salePrice: number,
  commissionType: CommissionType,
  commissionValue: number
): number {
  if (commissionType === 'percent') {
    return Math.round((salePrice * commissionValue) / 100);
  }
  return Math.min(Math.round(commissionValue), Math.round(salePrice));
}

export function calculateOwnerNetPrice(
  vehicle: Pick<Vehicle, 'fipePrice' | 'listingPrice' | 'commissionType' | 'commissionValue'>
): number {
  const listingPrice = calculateListingPrice(vehicle);
  const commission = calculateCommissionAmount(
    listingPrice,
    vehicle.commissionType,
    vehicle.commissionValue
  );
  return Math.max(0, listingPrice - commission);
}

export function formatNegotiationSummary(
  vehicle: Pick<
    Vehicle,
    'acceptsTradeIn' | 'negotiationPreference' | 'tradeInAcceptedTypes' | 'tradeInMaxValue'
  >
): string {
  if (vehicle.negotiationPreference === 'somente_venda' || !vehicle.acceptsTradeIn) {
    return 'Somente venda · analisa propostas à vista';
  }
  const typeLabel =
    vehicle.tradeInAcceptedTypes === 'Somente Moto'
      ? 'moto'
      : vehicle.tradeInAcceptedTypes === 'Somente Carro'
        ? 'carro'
        : 'moto ou carro';

  if (vehicle.tradeInMaxValue && vehicle.tradeInMaxValue > 0) {
    return `Pega ${typeLabel} até ${formatBRL(vehicle.tradeInMaxValue)} na troca`;
  }
  return `Pega ${typeLabel} na troca (volta sob avaliação)`;
}

export function formatCPFInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

export function formatDateInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function formatPhoneInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 2) return digits.length ? `(${digits}` : '';
  if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function sanitizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '5566996809480';
  return digits.startsWith('55') ? digits : `55${digits}`;
}

export function buildWhatsAppHref(phone: string, message: string): string {
  const clean = sanitizePhone(phone);
  return `https://wa.me/${clean}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppShareHref(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export const PUBLIC_CATALOG_ORIGIN_STORAGE_KEY = 'paraiso_public_catalog_origin_v1';
export const PUBLIC_CATALOG_DEFAULT_ORIGIN = 'https://usadofacil.vercel.app';

export function isAiStudioPreviewHost(hostname?: string): boolean {
  const host =
    hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  return /\.run\.app$/i.test(host) && /^ais-(dev|pre)-/i.test(host);
}

export function normalizeOriginInput(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    return parsed.origin;
  } catch {
    return trimmed.replace(/\/catalogo.*$/i, '');
  }
}

export function loadSavedPublicCatalogOrigin(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem(PUBLIC_CATALOG_ORIGIN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function savePublicCatalogOrigin(raw: string): string {
  const normalized = normalizeOriginInput(raw);
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        localStorage.setItem(PUBLIC_CATALOG_ORIGIN_STORAGE_KEY, normalized);
      } else {
        localStorage.removeItem(PUBLIC_CATALOG_ORIGIN_STORAGE_KEY);
      }
    } catch {
      // Ignore storage error
    }
  }
  return normalized;
}

export function getExclusiveCatalogUrl(customOrigin?: string): string {
  const cleanCustom = normalizeOriginInput(customOrigin || '');
  if (cleanCustom) {
    return `${cleanCustom}/catalogo`;
  }
  if (typeof window === 'undefined') {
    return `${PUBLIC_CATALOG_DEFAULT_ORIGIN}/catalogo`;
  }
  if (!isAiStudioPreviewHost(window.location.hostname)) {
    return `${window.location.origin}/catalogo`;
  }
  const saved = normalizeOriginInput(loadSavedPublicCatalogOrigin());
  return `${saved || PUBLIC_CATALOG_DEFAULT_ORIGIN}/catalogo`;
}

export function buildCatalogStatusShareText(
  profile: BrokerProfile,
  vehicleCount: number,
  catalogUrl: string
): string {
  const countLine =
    vehicleCount > 0
      ? `Confira nosso catálogo atualizado com ${vehicleCount} veículo${vehicleCount === 1 ? '' : 's'} disponíveis:`
      : 'Confira nosso catálogo atualizado de veículos disponíveis:';

  return `${profile.brandName}
${countLine}
${catalogUrl}

Financiamos em até 60x · Facilitamos entrada no cartão em até 12x · Documentos em dia, só transferir!
WhatsApp: ${profile.whatsappNumber}`;
}

export function buildVehicleShareUrl(vehicleId: string): string {
  if (typeof window === 'undefined') return `?veiculo=${encodeURIComponent(vehicleId)}`;
  const url = new URL(window.location.href);
  url.searchParams.set('veiculo', vehicleId);
  return url.toString();
}

export async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback (e.g., restricted iframe or older iOS Safari)
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export function buildVehicleShareMessage(
  vehicle: Vehicle,
  profile: BrokerProfile
): string {
  const listingPrice = calculateListingPrice(vehicle);
  const priceLabel =
    listingPrice > 0 ? formatBRL(listingPrice) : 'Sob consulta (analisamos propostas à vista)';
  const shareUrl = buildVehicleShareUrl(vehicle.id);
  return `Olha esse veículo na ${profile.brandName}:

*${vehicle.brand} ${vehicle.model} ${vehicle.version} — ${vehicle.year}*
${formatMileage(vehicle.mileage)} · ${vehicle.transmission} · ${vehicle.fuel}
Valor: *${priceLabel}*

Veja as fotos e simule o financiamento:
${shareUrl}`;
}

function escapeVCardValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

export function downloadVCard(params: {
  fullName: string;
  organization?: string;
  phone: string;
  note?: string;
  fileName: string;
}): void {
  const cleanDigits = sanitizePhone(params.phone);
  const internationalPhone = `+${cleanDigits}`;
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:;${escapeVCardValue(params.fullName)};;;`,
    `FN:${escapeVCardValue(params.fullName)}`,
  ];

  if (params.organization) {
    lines.push(`ORG:${escapeVCardValue(params.organization)}`);
  }
  lines.push(`TEL;TYPE=CELL,VOICE:${internationalPhone}`);
  if (params.note) {
    lines.push(`NOTE:${escapeVCardValue(params.note)}`);
  }
  lines.push('END:VCARD');

  const vcardContent = `${lines.join('\r\n')}\r\n`;
  const blob = new Blob([vcardContent], { type: 'text/vcard;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = params.fileName.endsWith('.vcf') ? params.fileName : `${params.fileName}.vcf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadBrokerVCard(profile: BrokerProfile): void {
  const safeName = profile.brandName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  downloadVCard({
    fullName: profile.brandName,
    organization: profile.brandName,
    phone: profile.whatsappNumber,
    note: `${profile.tagline} — ${profile.city}`,
    fileName: `${safeName || 'contato'}.vcf`,
  });
}

export function downloadLeadVCard(lead: BuyerLead): void {
  const safeName = lead.name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  const noteParts = [lead.operationType, lead.vehicleTitle];
  if (lead.downPayment > 0) noteParts.push(`Entrada: ${formatBRL(lead.downPayment)}`);
  if (lead.cpf && lead.cpf !== 'Não informado') noteParts.push(`CPF: ${lead.cpf}`);

  downloadVCard({
    fullName: `${lead.name} (Cliente Veículo)`,
    phone: lead.phone,
    note: noteParts.filter(Boolean).join(' · '),
    fileName: `contato-${safeName || 'cliente'}.vcf`,
  });
}

export interface ExportableContact {
  name: string;
  phone: string;
  cpf?: string;
  vehicleTitle: string;
  channelLabel: string;
  interactionsCount: number;
  lastContactLabel: string;
  notes?: string;
}

export function downloadContactsVCard(
  contacts: ExportableContact[],
  brandName: string
): void {
  if (contacts.length === 0) return;
  const blocks = contacts.map((contact) => {
    const cleanDigits = sanitizePhone(contact.phone);
    const internationalPhone = `+${cleanDigits}`;
    const noteParts = [
      `Interesse: ${contact.vehicleTitle}`,
      `Origem: ${contact.channelLabel}`,
      contact.cpf && contact.cpf !== 'Não informado' ? `CPF: ${contact.cpf}` : '',
    ].filter(Boolean);

    return [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `N:;${escapeVCardValue(contact.name)};;;`,
      `FN:${escapeVCardValue(`${contact.name} (Simulação)`)}`,
      `ORG:${escapeVCardValue(brandName)}`,
      `TEL;TYPE=CELL,VOICE:${internationalPhone}`,
      `NOTE:${escapeVCardValue(noteParts.join(' · '))}`,
      'END:VCARD',
    ].join('\r\n');
  });

  const vcardContent = `${blocks.join('\r\n')}\r\n`;
  const blob = new Blob([vcardContent], { type: 'text/vcard;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `contatos-simulacao-${new Date().toISOString().slice(0, 10)}.vcf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadContactsCsv(contacts: ExportableContact[]): void {
  if (contacts.length === 0) return;
  const escapeCsv = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const header = [
    'Nome',
    'WhatsApp / Telefone',
    'CPF',
    'Último Veículo de Interesse',
    'Origem',
    'Simulações',
    'Último Contato',
    'Observações',
  ];
  const rows = contacts.map((c) => [
    escapeCsv(c.name),
    escapeCsv(c.phone),
    escapeCsv(c.cpf && c.cpf !== 'Não informado' ? c.cpf : ''),
    escapeCsv(c.vehicleTitle),
    escapeCsv(c.channelLabel),
    String(c.interactionsCount),
    escapeCsv(c.lastContactLabel),
    escapeCsv(c.notes || ''),
  ]);
  const csvContent = `\uFEFF${[header.map(escapeCsv).join(';'), ...rows.map((r) => r.join(';'))].join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `contatos-simulacao-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type AdChannel = 'marketplace' | 'instagram' | 'whatsapp_grupo' | 'whatsapp_status';

export interface AdGeneratorOptions {
  channel: AdChannel;
  includeFinancingHook: boolean;
  includeCardDownPayment: boolean;
  includeZeroDownOption: boolean;
  completeness?: 'auto' | 'completo' | 'basico';
  includeVehicleLink?: boolean;
}

export function inferVehicleCompleteness(
  vehicle: Vehicle,
  override: 'auto' | 'completo' | 'basico' = 'auto'
): 'completo' | 'basico' {
  if (override === 'completo' || override === 'basico') return override;

  const combined = `${vehicle.version || ''} ${vehicle.highlights.join(' ')}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (/\bbasic[oa]\b|\bpelad[oa]\b/.test(combined)) return 'basico';
  if (/\bcomplet[oa]\b/.test(combined)) return 'completo';

  if (vehicle.bodyType === 'Moto') {
    const hasElectricOrInjection =
      /\b(partida eletrica|injecao|abs|cbs|freio a disco|painel digital|completa)\b/.test(combined);
    return hasElectricOrInjection ? 'completo' : 'basico';
  }

  if (vehicle.transmission === 'Automático' || vehicle.transmission === 'CVT') {
    return 'completo';
  }

  let comfortSignals = 0;
  if (/\bar[- ]?condicionado|\bar quente|\bar digital\b/.test(combined)) comfortSignals += 1;
  if (/\bdirecao\b|\bhidraulica\b|\beletrica\b/.test(combined)) comfortSignals += 1;
  if (/\bvidro|\btrava|\balarme|\bmultimidia|\bmylink|\bkit eletrico\b/.test(combined)) {
    comfortSignals += 1;
  }

  return comfortSignals >= 2 ? 'completo' : 'basico';
}

export function generateVehicleAdCopy(
  vehicle: Vehicle,
  profile: BrokerProfile,
  options: AdGeneratorOptions
): { title: string; body: string } {
  const listingPrice = calculateListingPrice(vehicle);
  const priceText =
    listingPrice > 0 ? formatBRL(listingPrice) : 'Sob consulta';

  const fullTitle = `${vehicle.brand} ${vehicle.model} ${vehicle.version} ${vehicle.year} ${vehicle.transmission}`
    .replace(/\s+/g, ' ')
    .trim();
  const highlightsList = vehicle.highlights.map((item) => `- ${item}`).join('\n');
  const inspectionLine = vehicle.hasInspection ? 'Laudo cautelar aprovado' : '';
  const negotiationSummary = formatNegotiationSummary(vehicle);
  const tradeLine = vehicle.acceptsTradeIn
    ? `${negotiationSummary} (em trocas, avaliamos valor diferenciado ou volta adequada)`
    : `${negotiationSummary} ou financiamento bancário`;

  const shareUrl = options.includeVehicleLink ? buildVehicleShareUrl(vehicle.id) : '';

  if (options.channel === 'marketplace') {
    const isMoto = vehicle.bodyType === 'Moto';
    const completeness = inferVehicleCompleteness(vehicle, options.completeness);
    const completenessLabel =
      completeness === 'completo'
        ? isMoto
          ? 'Completa'
          : 'Completo'
        : isMoto
          ? 'Básica'
          : 'Básico';

    const cleanBullets: string[] = [];
    for (const item of vehicle.highlights) {
      const trimmed = item.trim();
      if (!trimmed) continue;
      if (cleanBullets.length < 3) cleanBullets.push(trimmed);
    }

    const fallbackFacts = [
      `${formatMileage(vehicle.mileage)} · ${vehicle.transmission} · ${vehicle.fuel}`,
      vehicle.acceptsTradeIn ? 'Aceita troca sob avaliação' : 'Somente venda',
      vehicle.hasInspection ? 'Laudo cautelar aprovado' : '',
    ].filter(Boolean);

    for (const fact of fallbackFacts) {
      if (cleanBullets.length >= 3) break;
      if (!cleanBullets.some((existing) => existing.toLowerCase() === fact.toLowerCase())) {
        cleanBullets.push(fact);
      }
    }

    const financingShortParts: string[] = [];
    if (options.includeFinancingHook) {
      financingShortParts.push(
        `Financiamos em até 60x (BV, Omni, Santander, Bradesco, Itaú, Pan)`
      );
      if (options.includeCardDownPayment) {
        financingShortParts.push('cartão em até 12x');
      }
      if (options.includeZeroDownOption) {
        financingShortParts.push('consulte opção sem entrada no CPF');
      }
    }

    const lines: string[] = [
      `${[vehicle.brand, vehicle.model, vehicle.version, vehicle.year].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()} — ${completenessLabel}`,
      `Valor: ${priceText}`,
      '',
      ...cleanBullets.slice(0, 3).map((item) => `- ${item}`),
    ];

    if (financingShortParts.length > 0) {
      lines.push('', financingShortParts.join(' · '));
    }

    lines.push(`WhatsApp: ${profile.whatsappNumber}`);

    if (shareUrl) {
      lines.push(`Mais fotos e simulação: ${shareUrl}`);
    }

    return {
      title: fullTitle,
      body: lines.join('\n'),
    };
  }

  if (options.channel === 'instagram') {
    const toHashtagSlug = (value: string) =>
      value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

    const carNameSlug =
      toHashtagSlug(vehicle.model) ||
      toHashtagSlug(`${vehicle.brand} ${vehicle.model}`) ||
      'veiculo';

    const titleLine = [vehicle.brand, vehicle.model, vehicle.version]
      .filter((part) => typeof part === 'string' && part.trim().length > 0)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    const detailLines: string[] = [];
    if (highlightsList) detailLines.push(highlightsList);
    if (inspectionLine) detailLines.push(`- ${inspectionLine}`);
    if (tradeLine) detailLines.push(`- ${tradeLine}`);

    const paymentNotes: string[] = [];
    if (options.includeZeroDownOption) {
      paymentNotes.push('Possibilidade sem entrada (conforme análise de CPF).');
    }
    if (options.includeCardDownPayment) {
      paymentNotes.push('Entrada facilitada no cartão de crédito em até 12x.');
    }

    const financingSection = options.includeFinancingHook
      ? `Financiamos em até 6 bancos diferentes:
BV, Omni, Santander, Bradesco, Itaú, Pan${paymentNotes.length > 0 ? `\n${paymentNotes.join(' ')}` : ''}`
      : `Condições especiais à vista ou financiamento bancário.${paymentNotes.length > 0 ? `\n${paymentNotes.join(' ')}` : ''}`;

    return {
      title: `Legenda Instagram (Feed / Reels) — ${vehicle.brand} ${vehicle.model}`,
      body: `${titleLine} — ${vehicle.year}
Valor: ${priceText}

${formatMileage(vehicle.mileage)} | ${vehicle.transmission} | ${vehicle.fuel}${vehicle.color ? ` | ${vehicle.color}` : ''}

Destaques e detalhes do veículo:
${detailLines.join('\n')}

${financingSection}

Comente "QUERO" para receber o link para simulação ou chame no WhatsApp ${profile.whatsappNumber}.

#${carNameSlug} #paraisodotocantins #palmastocantins #marianopolistocantins #araguainatocantins`,
    };
  }

  if (options.channel === 'whatsapp_grupo') {
    return {
      title: `Mensagem curta para Grupos — ${vehicle.brand} ${vehicle.model}`,
      body: `*${vehicle.brand} ${vehicle.model} ${vehicle.version} — ${vehicle.year}*
${formatMileage(vehicle.mileage)} · ${vehicle.transmission} · ${vehicle.fuel} · ${vehicle.city}

Valor à vista/financiado: *${priceText}*
Negociação: ${negotiationSummary}${vehicle.acceptsTradeIn ? ' (em trocas, avaliamos valor ou volta adequada)' : ''}

Destaques: ${vehicle.highlights.slice(0, 3).join(', ')}.${inspectionLine ? ` ${inspectionLine}.` : ''}
${options.includeFinancingHook ? `Financiamento em até 60x (${profile.partnerBanks})${options.includeCardDownPayment ? ' · Entrada no cartão em até 12x' : ''}.` : ''}

Interessados, chamar no privado para vídeo e simulação:
${profile.brandName}
WhatsApp: ${profile.whatsappNumber}${shareUrl ? `\nVer fotos e simular: ${shareUrl}` : ''}`,
    };
  }

  return {
    title: `Sequência de 3 telas para WhatsApp Status — ${vehicle.brand} ${vehicle.model}`,
    body: `[TELA 1 — Foto 3/4 externa do veículo]
Novidade particular disponível:
${vehicle.brand} ${vehicle.model} ${vehicle.year} (${formatMileage(vehicle.mileage)})
Valor à vista/financiado: ${priceText}

[TELA 2 — Vídeo curto 15s mostrando interior e painel]
${vehicle.version} · ${vehicle.transmission} · ${vehicle.fuel}
${vehicle.highlights.slice(0, 3).join(' · ')}
${inspectionLine ? `${inspectionLine} · ` : ''}Trocas sob avaliação

[TELA 3 — Chamada direta para simulação real]
Precisa comprar e não tem onde financiar?
Realizamos seu financiamento pelos bancos ${profile.partnerBanks}.
Chame no WhatsApp ${profile.whatsappNumber} — ${profile.brandName}.`,
  };
}

export function getOutreachScripts(profile: BrokerProfile) {
  return [
    {
      id: 'script-marketplace',
      title: '1. Primeira abordagem (Marketplace / OLX)',
      context: 'Envie para donos particulares que anunciaram há mais de 5 dias.',
      text: `Olá, tudo bem? Vi o anúncio do seu veículo e parece muito bem conservado.

Aqui é da ${profile.brandName}. Trabalhamos com consignação de veículos particulares e temos clientes buscando exatamente esse perfil — mas a maioria precisa financiar pelo banco.

Como pessoa física geralmente perde essas vendas por não conseguir financiar, anunciamos seu veículo no valor combinado com você, filtramos os curiosos e aprovamos o financiamento para o comprador. Você continua com o veículo na garagem, recebe à vista na conta no fechamento, e nossa comissão só existe se a venda acontecer.

Podemos conversar 2 minutos para te explicar como funciona sem compromisso?`,
    },
    {
      id: 'script-financiamento',
      title: '2. Quebra de objeção (Por que vender com a gente em vez de loja?)',
      context: 'Use quando o dono perguntar sobre comissão ou valor de venda.',
      text: `Se você tentar vender para uma loja/garagem, normalmente pagam 15% a 20% abaixo da Tabela FIPE. Na nossa consignação, anunciamos no valor combinado com você (usando a FIPE como referência de mercado) e oferecemos financiamento bancário para o comprador.

Assim seu veículo vende muito mais rápido, você coloca muito mais dinheiro no bolso — e só paga comissão quando fecharmos a venda.`,
    },
    {
      id: 'script-autorizacao',
      title: '3. Fechamento da autorização + coleta de fotos',
      context: 'Use assim que o proprietário concordar em anunciar com você.',
      text: `Perfeito! Para eu já colocar seu veículo na vitrine da ${profile.brandName}, no Instagram e iniciar o atendimento aos compradores com financiamento, preciso só de 3 coisas simples:

1. Confirmação do valor pedido para o anúncio e da nossa comissão acordada;
2. Fotos nítidas de dia seguindo os ângulos do nosso site + um vídeo curto de 20 segundos dando a volta no veículo;
3. Um cadastro rápido na nossa página de venda para registrarmos os dados e a autorização de divulgação sem exclusividade.

Assim que receber, já subo o anúncio hoje mesmo e só levo comprador realmente qualificado ou com crédito aprovado para ver o veículo.`,
    },
  ];
}
