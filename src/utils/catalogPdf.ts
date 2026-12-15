import { jsPDF } from 'jspdf';
import type { BrokerProfile, Vehicle } from '../types';
import {
  buildWhatsAppHref,
  calculateListingPrice,
  formatListingPrice,
  formatMileage,
  inferVehicleCompleteness,
} from './formatters';
import { getPublicVehiclePhotos } from './instagramPost';

function toPdfSafeText(input: string): string {
  return (input || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/[•●▪]/g, '·')
    .replace(/[—–]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function loadPdfImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao carregar imagem'));
    img.src = src;
  });
}

async function renderCoverJpegForPdf(
  src: string,
  targetW: number,
  targetH: number,
  quality: number
): Promise<string | null> {
  try {
    const img = await loadPdfImage(src);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return null;

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, targetW, targetH);

    // Draw full vehicle without aggressive crop (subtle dark fill if aspect differs)
    const containScale = Math.min(targetW / natW, targetH / natH);
    const coverScale = Math.max(targetW / natW, targetH / natH);
    const useScale = coverScale / containScale <= 1.28 ? coverScale : containScale;

    if (useScale === containScale) {
      ctx.save();
      try {
        ctx.filter = 'blur(12px) brightness(0.45)';
      } catch {
        // Ignore if canvas filter unavailable
      }
      const bgW = natW * coverScale;
      const bgH = natH * coverScale;
      ctx.drawImage(img, (targetW - bgW) / 2, (targetH - bgH) / 2, bgW, bgH);
      ctx.restore();
    }

    const drawW = natW * useScale;
    const drawH = natH * useScale;
    ctx.drawImage(img, (targetW - drawW) / 2, (targetH - drawH) / 2, drawW, drawH);

    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return null;
  }
}

export async function buildVehicleCatalogPdf(params: {
  vehicles: Vehicle[];
  profile: BrokerProfile;
  filterLabel?: string;
  onProgress?: (done: number, total: number) => void;
}): Promise<{ file: File; pageCount: number; vehicleCount: number }> {
  const { vehicles, profile, filterLabel, onProgress } = params;
  const list = vehicles.filter((v) => v.status !== 'sold');
  if (list.length === 0) {
    throw new Error('Nenhum veículo disponível para montar o catálogo em PDF.');
  }

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = 210;
  const pageH = 297;
  const marginX = 12;
  const contentW = pageW - marginX * 2;
  const cardsPerPage = 2;
  const totalPages = Math.ceil(list.length / cardsPerPage);
  const generatedDate = new Date().toLocaleDateString('pt-BR');
  const brandTitle = toPdfSafeText(profile.brandName || 'Classificados Paraíso-TO e Região');
  const cityLabel = toPdfSafeText(profile.city || 'Paraíso-TO');
  const waNumber = toPdfSafeText(profile.whatsappNumber || '(66) 99680-9480');

  const drawPageChrome = (pageNumber: number) => {
    // Top Header Band
    doc.setFillColor(15, 23, 42); // slate-950
    doc.rect(0, 0, pageW, 24, 'F');
    doc.setFillColor(16, 185, 129); // emerald-500 accent
    doc.rect(0, 24, pageW, 1.4, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.text(brandTitle, marginX, 10.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    const subtitleParts = [
      'Catálogo de Veículos (Fotos, Descrições e WhatsApp)',
      `${list.length} veículo(s)`,
      filterLabel ? toPdfSafeText(filterLabel) : '',
    ].filter(Boolean);
    doc.text(subtitleParts.join('  ·  '), marginX, 17.5);

    // Header clickable WhatsApp pill on top right
    const headerWaW = 50;
    const headerWaH = 11;
    const headerWaX = pageW - marginX - headerWaW;
    const headerWaY = 6.5;
    doc.setFillColor(5, 150, 105);
    doc.roundedRect(headerWaX, headerWaY, headerWaW, headerWaH, 2, 2, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(`WhatsApp: ${waNumber}`, headerWaX + headerWaW / 2, headerWaY + 7, {
      align: 'center',
    });
    doc.link(headerWaX, headerWaY, headerWaW, headerWaH, {
      url: buildWhatsAppHref(
        profile.whatsappNumber,
        `Olá! Vi o catálogo de veículos em PDF da ${profile.brandName} e gostaria de atendimento.`
      ),
    });

    // Bottom Footer
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(marginX, pageH - 13, pageW - marginX, pageH - 13);

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(
      `${cityLabel} · Atualizado em ${generatedDate} · Clique no botão verde de qualquer veículo para falar no WhatsApp`,
      marginX,
      pageH - 7.5
    );
    doc.setFont('helvetica', 'bold');
    doc.text(`Pág. ${pageNumber}/${totalPages}`, pageW - marginX, pageH - 7.5, {
      align: 'right',
    });
  };

  for (let i = 0; i < list.length; i++) {
    const vehicle = list[i];
    const slotOnPage = i % cardsPerPage;
    const pageNumber = Math.floor(i / cardsPerPage) + 1;

    if (i > 0 && slotOnPage === 0) {
      doc.addPage();
    }
    if (slotOnPage === 0) {
      drawPageChrome(pageNumber);
    }

    onProgress?.(i + 1, list.length);

    // Card frame: 2 spacious cards per A4 page (y = 32mm and y = 158mm, height = 118mm)
    const cardX = marginX;
    const cardY = slotOnPage === 0 ? 32 : 158;
    const cardW = contentW;
    const cardH = 118;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.4);
    doc.roundedRect(cardX, cardY, cardW, cardH, 3, 3, 'FD');

    // Left Photo Column (width = 74mm)
    const photoColX = cardX + 5;
    const photoColY = cardY + 5;
    const photoColW = 74;
    const publicPhotos = getPublicVehiclePhotos(vehicle).slice(0, 3);
    const hasExtraPhotos = publicPhotos.length > 1;
    const mainPhotoH = hasExtraPhotos ? 58 : 82;

    const mainJpeg = publicPhotos[0]
      ? await renderCoverJpegForPdf(publicPhotos[0].url, 560, hasExtraPhotos ? 420 : 480, 0.72)
      : null;

    if (mainJpeg) {
      doc.addImage(mainJpeg, 'JPEG', photoColX, photoColY, photoColW, mainPhotoH);
      doc.setDrawColor(226, 232, 240);
      doc.rect(photoColX, photoColY, photoColW, mainPhotoH);
    } else {
      doc.setFillColor(241, 245, 249);
      doc.rect(photoColX, photoColY, photoColW, mainPhotoH, 'F');
      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.text('Foto indisponível', photoColX + photoColW / 2, photoColY + mainPhotoH / 2, {
        align: 'center',
      });
    }

    // Up to 2 secondary thumbnails below main photo
    if (hasExtraPhotos) {
      const thumbY = photoColY + mainPhotoH + 3;
      const thumbH = 26;
      const thumbGap = 3;
      const thumbW = (photoColW - thumbGap) / 2;

      for (let t = 0; t < 2; t++) {
        const extra = publicPhotos[t + 1];
        const thumbX = photoColX + t * (thumbW + thumbGap);
        if (!extra) {
          doc.setFillColor(248, 250, 252);
          doc.rect(thumbX, thumbY, thumbW, thumbH, 'F');
          continue;
        }
        const thumbJpeg = await renderCoverJpegForPdf(extra.url, 320, 240, 0.66);
        if (thumbJpeg) {
          doc.addImage(thumbJpeg, 'JPEG', thumbX, thumbY, thumbW, thumbH);
          doc.setDrawColor(226, 232, 240);
          doc.rect(thumbX, thumbY, thumbW, thumbH);
        }
      }
    }

    // Photo count caption under photos
    const totalCount = vehicle.photos?.length || publicPhotos.length || 1;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      totalCount > 1
        ? `${publicPhotos.length} de ${totalCount} foto(s) exibida(s) · Peça mais no WhatsApp`
        : 'Foto do veículo · Peça vídeo completo no WhatsApp',
      photoColX,
      cardY + cardH - 5
    );

    // Right Details Column (x = cardX + 84, width = 97mm)
    const infoX = cardX + 84;
    const infoW = cardW - 89;
    let cursorY = cardY + 9;

    const isMoto = vehicle.bodyType === 'Moto';
    const completeness = inferVehicleCompleteness(vehicle);
    const completenessLabel =
      completeness === 'completo'
        ? isMoto
          ? 'Completa'
          : 'Completo'
        : isMoto
          ? 'Básica'
          : 'Básico';

    // Top metadata line
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(29, 78, 216); // blue-700
    const metaLine = toPdfSafeText(
      `${vehicle.brand.toUpperCase()} · ANO ${vehicle.year} · ${vehicle.bodyType.toUpperCase()} · ${completenessLabel.toUpperCase()}`
    );
    doc.text(doc.splitTextToSize(metaLine, infoW)[0] || metaLine, infoX, cursorY);
    cursorY += 6;

    // Vehicle Model + Version Title
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(15, 23, 42);
    const rawTitle = toPdfSafeText(`${vehicle.model} ${vehicle.version}`.trim() || vehicle.brand);
    const titleLines = doc.splitTextToSize(rawTitle, infoW).slice(0, 2);
    doc.text(titleLines, infoX, cursorY);
    cursorY += titleLines.length * 6 + 2;

    // Listing Price
    const listingPrice = calculateListingPrice(vehicle);
    const priceLabel = toPdfSafeText(formatListingPrice(listingPrice));
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.setTextColor(5, 150, 105); // emerald-600
    doc.text(priceLabel, infoX, cursorY);
    const priceWidth = doc.getTextWidth(priceLabel);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    const finNote = 'À vista ou financiado em até 60x';
    if (priceWidth + 4 + doc.getTextWidth(finNote) <= infoW) {
      doc.text(finNote, infoX + priceWidth + 4, cursorY - 0.5);
    }
    cursorY += 7.5;

    // Key Specs Line
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    const specsLine = toPdfSafeText(
      [
        formatMileage(vehicle.mileage),
        vehicle.transmission,
        vehicle.fuel,
        vehicle.color,
        vehicle.city,
      ]
        .filter(Boolean)
        .join(' · ')
    );
    const specsWrapped = doc.splitTextToSize(specsLine, infoW).slice(0, 2);
    doc.text(specsWrapped, infoX, cursorY);
    cursorY += specsWrapped.length * 4.2 + 3.5;

    // Divider
    doc.setDrawColor(226, 232, 240);
    doc.line(infoX, cursorY - 1.5, infoX + infoW, cursorY - 1.5);
    cursorY += 3;

    // Clean Public Descriptions / Highlights (up to 4 bullets)
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(30, 41, 59);
    const bullets: string[] = [];
    for (const h of vehicle.highlights) {
      const clean = toPdfSafeText(h);
      if (clean && bullets.length < 3) bullets.push(clean);
    }
    if (bullets.length < 3) {
      bullets.push(vehicle.acceptsTradeIn ? 'Aceita troca sob avaliação' : 'Somente venda');
    }
    if (vehicle.hasInspection && bullets.length < 4) {
      bullets.push('Laudo cautelar aprovado');
    }

    for (const b of bullets.slice(0, 3)) {
      const lines = doc.splitTextToSize(`- ${b}`, infoW).slice(0, 2);
      if (cursorY + lines.length * 4.2 <= cardY + cardH - 22) {
        doc.text(lines, infoX, cursorY);
        cursorY += lines.length * 4.3 + 1;
      }
    }

    // Bottom of card: Clickable WhatsApp CTA Button (strictly no plate / no owner info)
    const btnX = infoX;
    const btnY = cardY + cardH - 18;
    const btnW = infoW;
    const btnH = 12.5;

    doc.setFillColor(5, 150, 105); // emerald-600
    doc.roundedRect(btnX, btnY, btnW, btnH, 2.2, 2.2, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(
      `FALAR NO WHATSAPP SOBRE ESTE VEÍCULO · ${waNumber}`,
      btnX + btnW / 2,
      btnY + 8,
      { align: 'center' }
    );

    const waHref = buildWhatsAppHref(
      profile.whatsappNumber,
      `Olá! Vi o catálogo em PDF e tenho interesse no ${vehicle.brand} ${vehicle.model} ${vehicle.year} (${formatListingPrice(listingPrice)}). Pode me enviar mais fotos e simular o financiamento?`
    );
    doc.link(btnX, btnY, btnW, btnH, { url: waHref });
  }

  const pdfBlob = doc.output('blob');
  const dateSlug = new Date().toISOString().slice(0, 10);
  const file = new File([pdfBlob], `catalogo-veiculos-${dateSlug}.pdf`, {
    type: 'application/pdf',
  });

  return {
    file,
    pageCount: totalPages,
    vehicleCount: list.length,
  };
}
