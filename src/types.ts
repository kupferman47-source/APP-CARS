export type BodyType = 'SUV' | 'Sedan' | 'Hatch' | 'Picape' | 'Caminhão' | 'Moto';

export type CommissionType = 'percent' | 'fixed';

export type NegotiationPreference = 'troca_moto_carro' | 'somente_venda';

export type TradeInVehicleType = 'Moto ou Carro' | 'Somente Moto' | 'Somente Carro';

export type VehicleStatus = 'pending' | 'published' | 'sold';

export type LeadStage = 'novo' | 'simulacao' | 'aprovado' | 'visita' | 'fechado';

export type ProspectStatus = 'abordado' | 'interessado' | 'autorizado' | 'recusado';

export type ProspectSource = 'Marketplace' | 'OLX' | 'Instagram' | 'Indicação';

export type AppSection = 'vitrine' | 'vender' | 'financiamento' | 'painel';

export type BrokerTab = 'estoque' | 'anuncios' | 'captacao' | 'leads' | 'contatos';

export interface VehiclePhoto {
  slotId: string;
  label: string;
  dataUrl: string;
  /** Original unmasked photo with license plate visible — broker panel only */
  originalDataUrl?: string;
}

export interface Vehicle {
  id: string;
  brand: string;
  model: string;
  version: string;
  year: number;
  mileage: number;
  transmission: 'Automático' | 'CVT' | 'Manual';
  fuel: 'Flex' | 'Gasolina' | 'Híbrido' | 'Diesel';
  color: string;
  bodyType: BodyType;
  city: string;
  /** Private license plate — visible only inside the PIN-protected Broker Panel */
  licensePlate?: string;
  highlights: string[];
  imageUrl: string;
  photos?: VehiclePhoto[];
  ownerName: string;
  ownerPhone: string;
  fipePrice: number;
  listingPrice: number;
  commissionType: CommissionType;
  commissionValue: number;
  status: VehicleStatus;
  hasInspection: boolean;
  acceptsTradeIn: boolean;
  negotiationPreference?: NegotiationPreference;
  tradeInAcceptedTypes?: TradeInVehicleType;
  tradeInMaxValue?: number;
  hasCloudGallery?: boolean;
  cloudGalleryLoaded?: boolean;
  /** Number of gallery photos confirmed written in /vehicles/{id}/photos */
  cloudPhotoCount?: number;
  /** Cloud image quality schema version (5 = tiered WebP: 960px cover, 5 primary 1200px HD + photos 6-10 920px eco) */
  cloudPhotoQuality?: number;
  coverSlotId?: string;
  coverLabel?: string;
  /** Ordered slotIds for the 3 catalog PDF photos: [Externa 1, Externa 2, Painel inteiro] */
  catalogPhotoSlotIds?: string[];
  /** True when the broker manually chose/locked the 3 catalog photos in preview */
  catalogPhotosLocked?: boolean;
  createdAt: string;
}

export type IncomeProfile = 'CLT' | 'Autônomo / MEI' | 'Empresário' | 'Aposentado / Pensionista';

export type CreditOperationType = 'Financiamento' | 'Refinanciamento';

export type BuyerTradeInKind = 'Carro' | 'Moto';

export type LeadCaptureChannel =
  | 'whatsapp_vitrine'
  | 'formulario_vitrine'
  | 'whatsapp_financiamento'
  | 'formulario_financiamento'
  | 'lista_vip_vitrine'
  | 'lista_vip_catalogo'
  | 'manual';

export interface BuyerLead {
  id: string;
  name: string;
  cpf: string;
  birthDate: string;
  phone: string;
  operationType: CreditOperationType;
  vehicleId: string | null;
  vehicleTitle: string;
  vehiclePrice: number;
  downPayment: number;
  financedAmount: number;
  months: number;
  hasCnh: boolean;
  incomeProfile: IncomeProfile;
  hasTradeIn: boolean;
  tradeInKind?: BuyerTradeInKind;
  tradeInValue?: number;
  approvedBank?: string;
  approvedInstallment?: number;
  stage: LeadStage;
  notes: string;
  captureChannel?: LeadCaptureChannel;
  capturedAt?: string;
  createdAt: string;
}

export interface SellerProspect {
  id: string;
  ownerName: string;
  phone: string;
  vehicleInfo: string;
  source: ProspectSource;
  askingPrice: number;
  status: ProspectStatus;
  notes: string;
  createdAt: string;
}

export interface BrokerProfile {
  brandName: string;
  tagline: string;
  brokerName: string;
  whatsappNumber: string;
  city: string;
  defaultCommissionType: CommissionType;
  defaultCommissionValue: number;
  partnerBanks: string;
  /** 4-digit PIN that locks the private Broker Panel (plates, CPFs, commissions) */
  panelPin?: string;
}
