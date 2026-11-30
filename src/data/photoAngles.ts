import type { BodyType, VehiclePhoto } from '../types';

export interface PhotoAngleSlot {
  id: string;
  order: string;
  label: string;
  instruction: string;
  exampleImageUrl?: string;
  isCover?: boolean;
}

export const CAR_PHOTO_ANGLES: PhotoAngleSlot[] = [
  {
    id: 'dianteira-esquerda',
    order: '01',
    label: 'Dianteira 3/4 Esquerda (Capa)',
    instruction: 'Frente + lateral do motorista na diagonal',
    exampleImageUrl: '/assets/angles/01_dianteira_esquerda.jpg',
    isCover: true,
  },
  {
    id: 'frente-reta',
    order: '02',
    label: 'Frente Reta',
    instruction: 'De frente pegando capô, faróis e para-choque',
    exampleImageUrl: '/assets/angles/02_frente_reta.jpg',
  },
  {
    id: 'dianteira-direita',
    order: '03',
    label: 'Dianteira 3/4 Direita',
    instruction: 'Frente + lateral do passageiro na diagonal',
    exampleImageUrl: '/assets/angles/03_dianteira_direita.jpg',
  },
  {
    id: 'traseira-direita',
    order: '04',
    label: 'Traseira 3/4 Direita',
    instruction: 'Traseira + lateral do passageiro na diagonal',
    exampleImageUrl: '/assets/angles/04_traseira_direita.jpg',
  },
  {
    id: 'traseira-reta',
    order: '05',
    label: 'Traseira Reta',
    instruction: 'De frente para o porta-malas, lanternas e placa',
    exampleImageUrl: '/assets/angles/05_traseira_reta.jpg',
  },
  {
    id: 'traseira-esquerda',
    order: '06',
    label: 'Traseira 3/4 Esquerda',
    instruction: 'Traseira + lateral do motorista na diagonal',
    exampleImageUrl: '/assets/angles/06_traseira_esquerda.jpg',
  },
  {
    id: 'bancos-dianteiros',
    order: '07',
    label: 'Bancos Dianteiros',
    instruction: 'Porta do motorista aberta mostrando bancos e volante',
    exampleImageUrl: '/assets/angles/07_bancos_dianteiros.jpg',
  },
  {
    id: 'bancos-traseiros',
    order: '08',
    label: 'Bancos Traseiros',
    instruction: 'Porta traseira aberta mostrando estofamento e espaço',
    exampleImageUrl: '/assets/angles/08_bancos_traseiros.jpg',
  },
  {
    id: 'painel-completo',
    order: '09',
    label: 'Painel Completo',
    instruction: 'Do banco de trás pegando volante, painel e câmbio',
    exampleImageUrl: '/assets/angles/09_painel_completo.jpg',
  },
  {
    id: 'velocimetro-km',
    order: '10',
    label: 'Painel / Quilometragem',
    instruction: 'Close no velocímetro ligado mostrando a km atual',
    exampleImageUrl: '/assets/angles/10_velocimetro_km.jpg',
  },
];

export const MOTO_PHOTO_ANGLES: PhotoAngleSlot[] = [
  {
    id: 'moto-lateral-direita',
    order: '01',
    label: 'Lateral Direita (Capa)',
    instruction: 'Moto inteira de lado mostrando escapamento e motor',
    exampleImageUrl: '/assets/angles/moto_01_lateral_direita.jpg',
    isCover: true,
  },
  {
    id: 'moto-frente',
    order: '02',
    label: 'Frente / Farol',
    instruction: 'De frente pegando farol, guidão, setas e pneu dianteiro',
    exampleImageUrl: '/assets/angles/moto_02_frente.jpg',
  },
  {
    id: 'moto-lateral-esquerda',
    order: '03',
    label: 'Lateral Esquerda',
    instruction: 'Moto inteira pelo lado esquerdo mostrando relação e banco',
    exampleImageUrl: '/assets/angles/moto_03_lateral_esquerda.jpg',
  },
  {
    id: 'moto-traseira',
    order: '04',
    label: 'Traseira / Rabeta',
    instruction: 'De trás mostrando banco, lanterna e escapamento (cubra a placa se preferir)',
    exampleImageUrl: '/assets/angles/moto_04_traseira.jpg',
  },
  {
    id: 'moto-painel-km',
    order: '05',
    label: 'Painel / Quilometragem (opcional)',
    instruction: 'Close no painel ligado mostrando a km atual da moto',
  },
  {
    id: 'moto-detalhe-extra',
    order: '06',
    label: 'Detalhe Extra (opcional)',
    instruction: 'Foto adicional do motor, pneus ou chave reserva',
  },
];

export function getPhotoAnglesForBodyType(bodyType: BodyType): PhotoAngleSlot[] {
  return bodyType === 'Moto' ? MOTO_PHOTO_ANGLES : CAR_PHOTO_ANGLES;
}

/**
 * Compresses an uploaded smartphone photo into a lightweight JPEG data URL
 * (~70-110 KB) so up to 10 photos per vehicle load fast and use minimal storage.
 */
export async function compressImageFile(
  file: File,
  maxDimension = 1080,
  quality = 0.76
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler a imagem'));
    reader.onload = () => {
      const rawDataUrl = reader.result;
      if (typeof rawDataUrl !== 'string') {
        reject(new Error('Formato de imagem inválido'));
        return;
      }

      const img = new Image();
      img.onerror = () => resolve(rawDataUrl);
      img.onload = () => {
        try {
          let width = img.naturalWidth || img.width;
          let height = img.naturalHeight || img.height;

          if (width > maxDimension || height > maxDimension) {
            if (width >= height) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            } else {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', quality);
          resolve(compressed);
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function downloadVehiclePhoto(photo: VehiclePhoto, vehicleSlug: string, index: number): void {
  const link = document.createElement('a');
  link.href = photo.dataUrl;
  const order = String(index + 1).padStart(2, '0');
  link.download = `${vehicleSlug}-${order}-${photo.slotId}.jpg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
