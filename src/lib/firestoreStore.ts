import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  deleteDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { buildFallbackListingDrafts, computeRealizedSaleMath, sanitizeBasicEbayHtml } from './money';
import type {
  InventoryItem,
  LifecycleStatus,
  ListingStatus,
  MarketplaceKey,
  MarketplaceListing,
  PhotoLabel,
  PhotoReference,
  ResearchRecord,
  SaleMarketplace,
  SaleRecord,
  UserProfile,
} from '../types/models';

export function createStableId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

function clampStr(val: string | null | undefined, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

function clampNullableInt(val: number | null | undefined, min: number, max: number): number | null {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const rounded = Math.round(val);
  return Math.max(min, Math.min(max, rounded));
}

function clampInt(val: number | null | undefined, min: number, max: number, fallback = 0): number {
  if (val === null || val === undefined || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export async function ensureUserProfile(uid: string, displayName: string): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        ownerUid: uid,
        displayName: clampStr(displayName, 120),
        defaultFeePercent: 13.25,
        defaultShippingCents: 1200,
        defaultTargetProfitCents: 2500,
        defaultCityZip: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<Pick<UserProfile, 'displayName' | 'defaultFeePercent' | 'defaultShippingCents' | 'defaultTargetProfitCents' | 'defaultCityZip'>>,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...(updates.displayName !== undefined ? { displayName: clampStr(updates.displayName, 120) } : {}),
      ...(updates.defaultFeePercent !== undefined
        ? { defaultFeePercent: Math.max(0, Math.min(50, Number(updates.defaultFeePercent) || 0)) }
        : {}),
      ...(updates.defaultShippingCents !== undefined
        ? { defaultShippingCents: clampInt(updates.defaultShippingCents, 0, 1000000) }
        : {}),
      ...(updates.defaultTargetProfitCents !== undefined
        ? { defaultTargetProfitCents: clampInt(updates.defaultTargetProfitCents, 0, 10000000) }
        : {}),
      ...(updates.defaultCityZip !== undefined ? { defaultCityZip: clampStr(updates.defaultCityZip, 60) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function normalizeItemForCreate(uid: string, item: InventoryItem): Record<string, unknown> {
  return {
    id: item.id,
    ownerUid: uid,
    name: clampStr(item.name || 'Untitled Item', 180) || 'Untitled Item',
    sku: clampStr(item.sku, 64),
    brand: clampStr(item.brand, 100),
    model: clampStr(item.model, 120),
    category: clampStr(item.category || 'Other', 80),
    condition: item.condition || 'unknown',
    conditionNotes: clampStr(item.conditionNotes, 1500),
    unitCostCents: clampNullableInt(item.unitCostCents, 0, 100000000),
    quantity: clampInt(item.quantity, 0, 99999, 1),
    quantitySold: clampInt(item.quantitySold, 0, 99999, 0),
    acquisitionDate: clampStr(item.acquisitionDate, 32),
    storageLocation: clampStr(item.storageLocation, 120),
    cityZip: clampStr(item.cityZip, 60),
    fulfillmentMode: item.fulfillmentMode || 'both',
    estimatedLowCents: clampNullableInt(item.estimatedLowCents, 0, 100000000),
    estimatedHighCents: clampNullableInt(item.estimatedHighCents, 0, 100000000),
    quickSaleCents: clampNullableInt(item.quickSaleCents, 0, 100000000),
    recommendedAskCents: clampNullableInt(item.recommendedAskCents, 0, 100000000),
    feePercent: Math.max(0, Math.min(50, Number(item.feePercent) || 0)),
    shippingAssumptionCents: clampInt(item.shippingAssumptionCents, 0, 1000000, 0),
    targetProfitCents: clampInt(item.targetProfitCents, 0, 10000000, 2500),
    notes: clampStr(item.notes, 3000),
    confirmedMeasurements: clampStr(item.confirmedMeasurements, 500),
    confirmedTesting: clampStr(item.confirmedTesting, 500),
    includedAccessories: clampStr(item.includedAccessories, 500),
    lifecycleStatus: item.lifecycleStatus || 'researching',
    coverPhotoId: item.coverPhotoId ? clampStr(item.coverPhotoId, 128) : null,
    photoCount: clampInt(item.photoCount, 0, 50, 0),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function normalizeItemForUpdate(item: InventoryItem): Record<string, unknown> {
  return {
    name: clampStr(item.name || 'Untitled Item', 180) || 'Untitled Item',
    sku: clampStr(item.sku, 64),
    brand: clampStr(item.brand, 100),
    model: clampStr(item.model, 120),
    category: clampStr(item.category || 'Other', 80),
    condition: item.condition || 'unknown',
    conditionNotes: clampStr(item.conditionNotes, 1500),
    unitCostCents: clampNullableInt(item.unitCostCents, 0, 100000000),
    quantity: clampInt(item.quantity, 0, 99999, 1),
    acquisitionDate: clampStr(item.acquisitionDate, 32),
    storageLocation: clampStr(item.storageLocation, 120),
    cityZip: clampStr(item.cityZip, 60),
    fulfillmentMode: item.fulfillmentMode || 'both',
    estimatedLowCents: clampNullableInt(item.estimatedLowCents, 0, 100000000),
    estimatedHighCents: clampNullableInt(item.estimatedHighCents, 0, 100000000),
    quickSaleCents: clampNullableInt(item.quickSaleCents, 0, 100000000),
    recommendedAskCents: clampNullableInt(item.recommendedAskCents, 0, 100000000),
    feePercent: Math.max(0, Math.min(50, Number(item.feePercent) || 0)),
    shippingAssumptionCents: clampInt(item.shippingAssumptionCents, 0, 1000000, 0),
    targetProfitCents: clampInt(item.targetProfitCents, 0, 10000000, 2500),
    notes: clampStr(item.notes, 3000),
    confirmedMeasurements: clampStr(item.confirmedMeasurements, 500),
    confirmedTesting: clampStr(item.confirmedTesting, 500),
    includedAccessories: clampStr(item.includedAccessories, 500),
    lifecycleStatus: item.lifecycleStatus || 'researching',
    coverPhotoId: item.coverPhotoId ? clampStr(item.coverPhotoId, 128) : null,
    photoCount: clampInt(item.photoCount, 0, 50, 0),
    updatedAt: serverTimestamp(),
  };
}

export async function saveInventoryItem(uid: string, item: InventoryItem, _existsHint?: boolean): Promise<void> {
  const path = `users/${uid}/items/${item.id}`;
  const ref = doc(db, 'users', uid, 'items', item.id);
  let existsInDb = Boolean(_existsHint);
  try {
    const existingSnap = await getDoc(ref);
    existsInDb = existingSnap.exists();
    if (!existsInDb) {
      await setDoc(ref, normalizeItemForCreate(uid, item));
    } else {
      await updateDoc(ref, normalizeItemForUpdate(item));
    }
  } catch (err) {
    handleFirestoreError(err, existsInDb ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function createPhotoReference(
  uid: string,
  photo: Omit<PhotoReference, 'ownerUid' | 'createdAt'>,
  parentItem: InventoryItem,
): Promise<void> {
  const path = `users/${uid}/photos/${photo.id}`;
  try {
    const itemRef = doc(db, 'users', uid, 'items', parentItem.id);
    const existingItemSnap = await getDoc(itemRef);
    const batch = writeBatch(db);

    if (!existingItemSnap.exists()) {
      batch.set(itemRef, normalizeItemForCreate(uid, parentItem));
    } else {
      batch.update(itemRef, {
        coverPhotoId: parentItem.coverPhotoId ? clampStr(parentItem.coverPhotoId, 128) : null,
        photoCount: clampInt(parentItem.photoCount, 0, 50, 0),
        updatedAt: serverTimestamp(),
      });
    }

    const photoRef = doc(db, 'users', uid, 'photos', photo.id);
    batch.set(photoRef, {
      id: photo.id,
      ownerUid: uid,
      itemId: photo.itemId,
      storageKey: clampStr(photo.storageKey, 256),
      originalName: clampStr(photo.originalName, 200),
      contentType: clampStr(photo.contentType, 64),
      sizeBytes: clampInt(photo.sizeBytes, 0, 20000000, 0),
      label: photo.label,
      isCover: Boolean(photo.isCover),
      isReference: Boolean(photo.isReference),
      sortOrder: clampInt(photo.sortOrder, 0, 100, 0),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updatePhotoMetadata(
  uid: string,
  photoId: string,
  updates: Partial<{ label: PhotoLabel; isCover: boolean; isReference: boolean; sortOrder: number }>,
): Promise<void> {
  const path = `users/${uid}/photos/${photoId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'photos', photoId), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function setItemCoverPhoto(
  uid: string,
  itemId: string,
  newCoverPhotoId: string,
  itemPhotos: PhotoReference[],
): Promise<void> {
  const path = `users/${uid}/items/${itemId}`;
  try {
    const batch = writeBatch(db);
    for (const p of itemPhotos) {
      const shouldBeCover = p.id === newCoverPhotoId;
      if (p.isCover !== shouldBeCover) {
        batch.update(doc(db, 'users', uid, 'photos', p.id), { isCover: shouldBeCover });
      }
    }
    batch.update(doc(db, 'users', uid, 'items', itemId), {
      coverPhotoId: newCoverPhotoId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function reorderItemPhotos(
  uid: string,
  orderedPhotos: PhotoReference[],
): Promise<void> {
  const path = `users/${uid}/photos`;
  try {
    const batch = writeBatch(db);
    orderedPhotos.forEach((p, index) => {
      batch.update(doc(db, 'users', uid, 'photos', p.id), { sortOrder: index });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deletePhotoReference(uid: string, photoId: string): Promise<void> {
  const path = `users/${uid}/photos/${photoId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'photos', photoId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveResearchRecord(uid: string, record: ResearchRecord): Promise<void> {
  const path = `users/${uid}/research/${record.itemId}`;
  const ref = doc(db, 'users', uid, 'research', record.itemId);
  try {
    const mutableFields = {
      status: record.status,
      suggestedName: clampStr(record.suggestedName, 180),
      suggestedCategory: clampStr(record.suggestedCategory, 80),
      suggestedBrand: clampStr(record.suggestedBrand, 100),
      suggestedModel: clampStr(record.suggestedModel, 120),
      suggestedCondition: clampStr(record.suggestedCondition, 40),
      visibleConditionDetails: clampStr(record.visibleConditionDetails, 1000),
      candidates: (record.candidates || []).slice(0, 8),
      distinguishingQuestion: clampStr(record.distinguishingQuestion, 400),
      comps: (record.comps || []).slice(0, 30),
      rangeLowCents: clampNullableInt(record.rangeLowCents, 0, 100000000),
      rangeHighCents: clampNullableInt(record.rangeHighCents, 0, 100000000),
      quickSaleCents: clampNullableInt(record.quickSaleCents, 0, 100000000),
      recommendedAskCents: clampNullableInt(record.recommendedAskCents, 0, 100000000),
      biggestRangeFactor: clampStr(record.biggestRangeFactor, 600),
      sparseReason: clampStr(record.sparseReason, 600),
      searchSources: (record.searchSources || []).slice(0, 25),
      updatedAt: serverTimestamp(),
    };
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, mutableFields);
    } else {
      await setDoc(ref, {
        id: record.itemId,
        ownerUid: uid,
        itemId: record.itemId,
        ...mutableFields,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Ensures one stable inventory record + deterministic marketplace draft records
 * (${itemId}_facebook, ${itemId}_ebay, ${itemId}_craigslist).
 * Clicking "List it" multiple times NEVER duplicates the item or drafts.
 */
export async function ensureListingDraftsForItem(
  uid: string,
  item: InventoryItem,
  _existsHint: boolean,
  existingListings: MarketplaceListing[],
  actualPhotoIds: string[],
): Promise<void> {
  const path = `users/${uid}/listings`;
  try {
    const itemRef = doc(db, 'users', uid, 'items', item.id);
    const existingItemSnap = await getDoc(itemRef);
    const batch = writeBatch(db);
    const nextStatus = item.lifecycleStatus === 'researching' ? 'draft_ready' : item.lifecycleStatus;
    const itemToSave: InventoryItem = { ...item, lifecycleStatus: nextStatus };

    if (!existingItemSnap.exists()) {
      batch.set(itemRef, normalizeItemForCreate(uid, itemToSave));
    } else {
      batch.update(itemRef, normalizeItemForUpdate(itemToSave));
    }

    const fallback = buildFallbackListingDrafts(itemToSave);
    const marketplaces: MarketplaceKey[] = ['facebook', 'ebay', 'craigslist'];

    for (const mp of marketplaces) {
      const listingId = `${item.id}_${mp}`;
      const existing = existingListings.find((l) => l.id === listingId);
      if (!existing) {
        const ref = doc(db, 'users', uid, 'listings', listingId);
        const draftCopy = fallback[mp];
        batch.set(ref, {
          id: listingId,
          ownerUid: uid,
          itemId: item.id,
          marketplace: mp,
          title: clampStr(draftCopy.title, 200),
          description: clampStr(draftCopy.description, 8000),
          ebayHtml: mp === 'ebay' ? sanitizeBasicEbayHtml(fallback.ebay.ebayHtml) : '',
          useHtml: false,
          askingPriceCents: clampNullableInt(item.recommendedAskCents ?? item.quickSaleCents, 0, 100000000),
          selectedPhotoIds: actualPhotoIds.slice(0, 20),
          listingUrl: '',
          status: 'draft' as ListingStatus,
          manuallyEdited: false,
          postedAt: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateMarketplaceListing(
  uid: string,
  listingId: string,
  updates: Partial<{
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
  }>,
  parentItemUpdate?: { itemId: string; lifecycleStatus: InventoryItem['lifecycleStatus'] },
): Promise<void> {
  const path = `users/${uid}/listings/${listingId}`;
  try {
    const batch = writeBatch(db);
    const cleanUpdates: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.title !== undefined) cleanUpdates.title = clampStr(updates.title, 200);
    if (updates.description !== undefined) cleanUpdates.description = clampStr(updates.description, 8000);
    if (updates.ebayHtml !== undefined) cleanUpdates.ebayHtml = sanitizeBasicEbayHtml(updates.ebayHtml).slice(0, 12000);
    if (updates.useHtml !== undefined) cleanUpdates.useHtml = Boolean(updates.useHtml);
    if (updates.askingPriceCents !== undefined)
      cleanUpdates.askingPriceCents = clampNullableInt(updates.askingPriceCents, 0, 100000000);
    if (updates.selectedPhotoIds !== undefined)
      cleanUpdates.selectedPhotoIds = updates.selectedPhotoIds.slice(0, 20);
    if (updates.listingUrl !== undefined) cleanUpdates.listingUrl = clampStr(updates.listingUrl, 500);
    if (updates.status !== undefined) cleanUpdates.status = updates.status;
    if (updates.manuallyEdited !== undefined) cleanUpdates.manuallyEdited = Boolean(updates.manuallyEdited);
    if (updates.postedAt !== undefined) cleanUpdates.postedAt = clampStr(updates.postedAt, 40);

    batch.update(doc(db, 'users', uid, 'listings', listingId), cleanUpdates);

    if (parentItemUpdate) {
      batch.update(doc(db, 'users', uid, 'items', parentItemUpdate.itemId), {
        lifecycleStatus: parentItemUpdate.lifecycleStatus,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export interface RecordSaleInput {
  saleId: string;
  idempotencyKey: string;
  itemId: string;
  marketplace: SaleMarketplace;
  quantitySold: number;
  saleDate: string;
  unitSalePriceCents: number;
  shippingCollectedCents: number;
  marketplaceFeesCents: number;
  sellerPaidShippingCents: number;
  otherDirectCostsCents: number;
  notes: string;
  markMarketplaceListingSold?: MarketplaceKey | null;
}

export interface RecordSaleOutcome {
  sale: SaleRecord;
  remainingQuantity: number;
  alreadyRecorded: boolean;
}

/**
 * Atomically records a sale and deducts inventory stock in a single Firestore transaction.
 * Stops overselling, guards against duplicate submissions via deterministic saleId,
 * and preserves remaining units on partial sales.
 */
export async function recordSaleTransaction(uid: string, input: RecordSaleInput): Promise<RecordSaleOutcome> {
  const path = `users/${uid}/sales/${input.saleId}`;
  try {
    return await runTransaction(db, async (tx) => {
      const saleRef = doc(db, 'users', uid, 'sales', input.saleId);
      const existingSale = await tx.get(saleRef);
      if (existingSale.exists()) {
        const data = existingSale.data() as SaleRecord;
        const itemSnap = await tx.get(doc(db, 'users', uid, 'items', input.itemId));
        return {
          sale: data,
          remainingQuantity: itemSnap.exists() ? Number(itemSnap.data().quantity ?? 0) : 0,
          alreadyRecorded: true,
        };
      }

      const itemRef = doc(db, 'users', uid, 'items', input.itemId);
      const itemSnap = await tx.get(itemRef);
      if (!itemSnap.exists()) {
        throw new Error('Inventory item no longer exists.');
      }

      const itemData = itemSnap.data() as InventoryItem;
      const currentQty = Number(itemData.quantity ?? 0);
      const currentSold = Number(itemData.quantitySold ?? 0);
      const qtyToSell = Math.round(input.quantitySold);

      if (qtyToSell < 1) {
        throw new Error('Quantity sold must be at least 1.');
      }
      if (qtyToSell > currentQty) {
        throw new Error(`Cannot sell ${qtyToSell} units — only ${currentQty} left in stock.`);
      }

      const remainingQuantity = currentQty - qtyToSell;
      const nextSold = currentSold + qtyToSell;
      const nextLifecycle: InventoryItem['lifecycleStatus'] =
        remainingQuantity === 0 ? 'sold' : 'partially_sold';

      const unitCostSnapshotCents =
        itemData.unitCostCents === null || itemData.unitCostCents === undefined
          ? null
          : Math.round(Number(itemData.unitCostCents));

      const unitSalePriceCents = clampInt(input.unitSalePriceCents, 0, 100000000);
      const shippingCollectedCents = clampInt(input.shippingCollectedCents, 0, 10000000);
      const marketplaceFeesCents = clampInt(input.marketplaceFeesCents, 0, 10000000);
      const sellerPaidShippingCents = clampInt(input.sellerPaidShippingCents, 0, 10000000);
      const otherDirectCostsCents = clampInt(input.otherDirectCostsCents, 0, 10000000);

      const math = computeRealizedSaleMath({
        quantitySold: qtyToSell,
        unitSalePriceCents,
        shippingCollectedCents,
        marketplaceFeesCents,
        sellerPaidShippingCents,
        otherDirectCostsCents,
        unitCostCents: unitCostSnapshotCents,
      });

      const salePayload: SaleRecord = {
        id: input.saleId,
        ownerUid: uid,
        itemId: input.itemId,
        itemNameSnapshot: clampStr(itemData.name || 'Item', 180),
        marketplace: input.marketplace,
        quantitySold: qtyToSell,
        saleDate: clampStr(input.saleDate, 32),
        unitSalePriceCents,
        shippingCollectedCents,
        marketplaceFeesCents,
        sellerPaidShippingCents,
        otherDirectCostsCents,
        unitCostSnapshotCents,
        itemRevenueCents: math.itemRevenueCents,
        costOfUnitsSoldCents: math.costOfUnitsSoldCents,
        netProfitCents: math.netProfitCents,
        profitComplete: math.profitComplete,
        notes: clampStr(input.notes, 1000),
        idempotencyKey: clampStr(input.idempotencyKey, 128),
        createdAt: serverTimestamp(),
      };

      // Optional: if sold on a tracked marketplace and final unit sold, mark that listing as sold
      let soldListingRef = null;
      if (
        remainingQuantity === 0 &&
        input.markMarketplaceListingSold &&
        ['facebook', 'ebay', 'craigslist'].includes(input.markMarketplaceListingSold)
      ) {
        const candidateRef = doc(db, 'users', uid, 'listings', `${input.itemId}_${input.markMarketplaceListingSold}`);
        const listingSnap = await tx.get(candidateRef);
        if (listingSnap.exists()) {
          soldListingRef = candidateRef;
        }
      }

      tx.update(itemRef, {
        quantity: remainingQuantity,
        quantitySold: nextSold,
        lifecycleStatus: nextLifecycle,
        updatedAt: serverTimestamp(),
      });

      tx.set(saleRef, salePayload);

      if (soldListingRef) {
        tx.update(soldListingRef, {
          status: 'sold',
          updatedAt: serverTimestamp(),
        });
      }

      return {
        sale: salePayload,
        remainingQuantity,
        alreadyRecorded: false,
      };
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('Cannot sell') || err.message.includes('Quantity sold'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteInventoryItemCascade(
  uid: string,
  itemId: string,
  photoIds: string[],
  listingIds: string[],
  hasResearch: boolean,
): Promise<void> {
  const path = `users/${uid}/items/${itemId}`;
  try {
    const batch = writeBatch(db);
    for (const pid of photoIds) {
      batch.delete(doc(db, 'users', uid, 'photos', pid));
    }
    for (const lid of listingIds) {
      batch.delete(doc(db, 'users', uid, 'listings', lid));
    }
    if (hasResearch) {
      batch.delete(doc(db, 'users', uid, 'research', itemId));
    }
    batch.delete(doc(db, 'users', uid, 'items', itemId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

const VALID_LIFECYCLE_STATUSES: ReadonlySet<LifecycleStatus> = new Set([
  'researching',
  'draft_ready',
  'listed',
  'partially_sold',
  'sold',
  'archived',
]);

const FIRESTORE_BATCH_CHUNK_SIZE = 400;

export async function bulkUpdateInventoryStatus(
  uid: string,
  itemIds: string[],
  lifecycleStatus: LifecycleStatus,
): Promise<void> {
  if (!VALID_LIFECYCLE_STATUSES.has(lifecycleStatus)) {
    throw new Error('Invalid lifecycle status.');
  }
  const uniqueIds = Array.from(new Set(itemIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const path = `users/${uid}/items`;
  try {
    for (let i = 0; i < uniqueIds.length; i += FIRESTORE_BATCH_CHUNK_SIZE) {
      const chunk = uniqueIds.slice(i, i + FIRESTORE_BATCH_CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const itemId of chunk) {
        batch.update(doc(db, 'users', uid, 'items', itemId), {
          lifecycleStatus,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export interface BulkDeleteTarget {
  itemId: string;
  photoIds: string[];
  listingIds: string[];
  hasResearch: boolean;
}

export async function bulkDeleteInventoryItemsCascade(
  uid: string,
  targets: BulkDeleteTarget[],
): Promise<void> {
  if (targets.length === 0) return;

  const path = `users/${uid}/items`;
  try {
    const refsToDelete = [];
    for (const target of targets) {
      for (const pid of target.photoIds) {
        refsToDelete.push(doc(db, 'users', uid, 'photos', pid));
      }
      for (const lid of target.listingIds) {
        refsToDelete.push(doc(db, 'users', uid, 'listings', lid));
      }
      if (target.hasResearch) {
        refsToDelete.push(doc(db, 'users', uid, 'research', target.itemId));
      }
      refsToDelete.push(doc(db, 'users', uid, 'items', target.itemId));
    }

    for (let i = 0; i < refsToDelete.length; i += FIRESTORE_BATCH_CHUNK_SIZE) {
      const chunk = refsToDelete.slice(i, i + FIRESTORE_BATCH_CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
