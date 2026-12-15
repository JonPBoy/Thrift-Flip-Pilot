export type ItemCondition = 'new' | 'like_new' | 'good' | 'fair' | 'parts' | 'unknown';
export type FulfillmentMode = 'ship' | 'local' | 'both';
export type LifecycleStatus = 'researching' | 'draft_ready' | 'listed' | 'partially_sold' | 'sold' | 'archived';
export type PhotoLabel = 'front' | 'label' | 'flaw' | 'detail' | 'reference';
export const MARKETPLACES = ['facebook', 'ebay', 'craigslist', 'offerup'] as const;
export type MarketplaceKey = (typeof MARKETPLACES)[number];
export type SaleMarketplace = MarketplaceKey | 'local_cash' | 'other';
export type ListingStatus = 'draft' | 'posted' | 'paused' | 'sold' | 'ended';
export type CompPriceType = 'verified_sold' | 'asking_price' | 'unknown_accepted_offer';
export type ResearchStatus = 'idle' | 'identified' | 'researched' | 'sparse' | 'failed';

export interface UserProfile {
  ownerUid: string;
  displayName: string;
  defaultFeePercent: number;
  defaultShippingCents: number;
  defaultTargetProfitCents: number;
  defaultCityZip: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InventoryItem {
  id: string;
  ownerUid: string;
  name: string;
  sku: string;
  brand: string;
  model: string;
  category: string;
  condition: ItemCondition;
  conditionNotes: string;
  /** Integer cents. 0 = free item ($0.00). null = unknown acquisition cost. */
  unitCostCents: number | null;
  quantity: number;
  quantitySold: number;
  acquisitionDate: string;
  storageLocation: string;
  cityZip: string;
  fulfillmentMode: FulfillmentMode;
  estimatedLowCents: number | null;
  estimatedHighCents: number | null;
  quickSaleCents: number | null;
  recommendedAskCents: number | null;
  feePercent: number;
  shippingAssumptionCents: number;
  targetProfitCents: number;
  notes: string;
  confirmedMeasurements: string;
  confirmedTesting: string;
  includedAccessories: string;
  lifecycleStatus: LifecycleStatus;
  coverPhotoId: string | null;
  photoCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface PhotoReference {
  id: string;
  ownerUid: string;
  itemId: string;
  storageKey: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  label: PhotoLabel;
  isCover: boolean;
  isReference: boolean;
  sortOrder: number;
  createdAt?: unknown;
  /** Only populated in explicit Demo Mode for bundled demo assets */
  demoUrl?: string;
}

export interface CandidateModel {
  modelName: string;
  brand: string;
  distinguishingDetail: string;
}

export interface CompEntry {
  id: string;
  title: string;
  url: string;
  sourceName: string;
  priceCents: number | null;
  currency: string;
  priceType: CompPriceType;
  condition: string;
  observedDate: string;
  isManual: boolean;
}

export interface SearchSource {
  title: string;
  uri: string;
}

export interface ResearchRecord {
  id: string;
  ownerUid: string;
  itemId: string;
  status: ResearchStatus;
  suggestedName: string;
  suggestedCategory: string;
  suggestedBrand: string;
  suggestedModel: string;
  suggestedCondition: string;
  visibleConditionDetails: string;
  candidates: CandidateModel[];
  distinguishingQuestion: string;
  comps: CompEntry[];
  rangeLowCents: number | null;
  rangeHighCents: number | null;
  quickSaleCents: number | null;
  recommendedAskCents: number | null;
  biggestRangeFactor: string;
  sparseReason: string;
  searchSources: SearchSource[];
  updatedAt?: unknown;
}

export interface MarketplaceListing {
  id: string;
  ownerUid: string;
  itemId: string;
  marketplace: MarketplaceKey;
  title: string;
  description: string;
  ebayHtml: string;
  useHtml: boolean;
  askingPriceCents: number | null;
  selectedPhotoIds: string[];
  listingUrl: string;
  status: ListingStatus;
  manuallyEdited: boolean;
  postedAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SaleRecord {
  id: string;
  ownerUid: string;
  itemId: string;
  itemNameSnapshot: string;
  marketplace: SaleMarketplace;
  quantitySold: number;
  saleDate: string;
  unitSalePriceCents: number;
  shippingCollectedCents: number;
  marketplaceFeesCents: number;
  sellerPaidShippingCents: number;
  otherDirectCostsCents: number;
  unitCostSnapshotCents: number | null;
  itemRevenueCents: number;
  costOfUnitsSoldCents: number | null;
  netProfitCents: number | null;
  profitComplete: boolean;
  notes: string;
  idempotencyKey: string;
  createdAt?: unknown;
  createdAtMs?: number;
}

export const ITEM_CATEGORIES = [
  'Electronics & Audio',
  'Clothing & Shoes',
  'Kitchen & Dining',
  'Home & Decor',
  'Tools & Hardware',
  'Collectibles & Vintage',
  'Sports & Outdoors',
  'Toys & Games',
  'Books & Media',
  'Furniture',
  'Other',
] as const;

export const CONDITION_LABELS: Record<ItemCondition, string> = {
  new: 'New / Sealed',
  like_new: 'Like New',
  good: 'Good Used',
  fair: 'Fair / Visible Wear',
  parts: 'For Parts / Untested',
  unknown: 'Unknown',
};

export const LIFECYCLE_LABELS: Record<LifecycleStatus, string> = {
  researching: 'Researching',
  draft_ready: 'Draft Ready',
  listed: 'Listed',
  partially_sold: 'Partially Sold',
  sold: 'Sold',
  archived: 'Archived',
};

export const MARKETPLACE_LABELS: Record<SaleMarketplace, string> = {
  facebook: 'Facebook Marketplace',
  ebay: 'eBay',
  craigslist: 'Craigslist',
  offerup: 'OfferUp',
  local_cash: 'Local Cash',
  other: 'Other',
};

export const LISTING_STATUS_LABELS: Record<ListingStatus, string> = {
  draft: 'Draft',
  posted: 'Posted',
  paused: 'Paused',
  sold: 'Sold',
  ended: 'Ended',
};

export const PHOTO_LABEL_NAMES: Record<PhotoLabel, string> = {
  front: 'Front view',
  label: 'Model label',
  flaw: 'Flaw / wear',
  detail: 'Detail',
  reference: 'Reference photo',
};
