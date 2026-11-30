import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  bulkDeleteInventoryItemsCascade,
  bulkUpdateInventoryStatus,
  createPhotoReference,
  createStableId,
  deleteInventoryItemCascade,
  deletePhotoReference,
  ensureListingDraftsForItem,
  ensureUserProfile,
  recordSaleTransaction,
  reorderItemPhotos,
  saveInventoryItem,
  saveResearchRecord,
  setItemCoverPhoto,
  updateMarketplaceListing,
  updatePhotoMetadata,
  updateUserProfile,
  type RecordSaleInput,
  type RecordSaleOutcome,
} from '../lib/firestoreStore';
import { clearPhotoBlobCache, deletePrivatePhoto, uploadPrivatePhoto } from '../lib/api';
import { createDemoSeedData } from '../lib/demoData';
import { buildFallbackListingDrafts, computeRealizedSaleMath, getTodayIsoDate } from '../lib/money';
import type {
  InventoryItem,
  LifecycleStatus,
  ListingStatus,
  MarketplaceKey,
  MarketplaceListing,
  PhotoLabel,
  PhotoReference,
  ResearchRecord,
  SaleRecord,
  UserProfile,
} from '../types/models';

export interface StoreContextValue {
  user: User | null;
  authReady: boolean;
  isDemoMode: boolean;
  loadingData: boolean;
  authError: string | null;
  profile: UserProfile | null;
  items: InventoryItem[];
  photos: PhotoReference[];
  researchMap: Record<string, ResearchRecord>;
  listings: MarketplaceListing[];
  sales: SaleRecord[];

  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  enterDemoMode: () => void;
  exitDemoMode: () => void;

  getItemPhotos: (itemId: string) => PhotoReference[];
  getItemListings: (itemId: string) => MarketplaceListing[];

  saveItem: (item: InventoryItem) => Promise<void>;
  uploadItemPhoto: (
    item: InventoryItem,
    file: File,
    label: PhotoLabel,
    isReference: boolean,
  ) => Promise<PhotoReference>;
  updatePhoto: (
    photoId: string,
    updates: Partial<{ label: PhotoLabel; isCover: boolean; isReference: boolean; sortOrder: number }>,
  ) => Promise<void>;
  setCoverPhoto: (itemId: string, photoId: string) => Promise<void>;
  reorderPhotos: (itemId: string, orderedPhotos: PhotoReference[]) => Promise<void>;
  removePhoto: (itemId: string, photoId: string) => Promise<void>;
  saveResearch: (record: ResearchRecord) => Promise<void>;
  openOrCreateListingsForItem: (item: InventoryItem) => Promise<void>;
  updateListing: (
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
  ) => Promise<void>;
  recordSale: (input: RecordSaleInput) => Promise<RecordSaleOutcome>;
  deleteItem: (itemId: string) => Promise<void>;
  bulkUpdateItemStatus: (itemIds: string[], status: LifecycleStatus) => Promise<void>;
  bulkDeleteItems: (itemIds: string[]) => Promise<void>;
  updateProfileSettings: (
    updates: Partial<
      Pick<
        UserProfile,
        'displayName' | 'defaultFeePercent' | 'defaultShippingCents' | 'defaultTargetProfitCents' | 'defaultCityZip'
      >
    >,
  ) => Promise<void>;
  createBlankItemDraft: () => InventoryItem;
}

const StoreContext = createContext<StoreContextValue | null>(null);

function extractTimestampMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [photos, setPhotos] = useState<PhotoReference[]>([]);
  const [researchMap, setResearchMap] = useState<Record<string, ResearchRecord>>({});
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        setIsDemoMode(false);
        setAuthError(null);
      } else {
        clearPhotoBlobCache();
      }
    });
    return () => unsub();
  }, []);

  // Live Firestore real-time subscriptions strictly scoped to the signed-in user's UID
  useEffect(() => {
    if (!authReady) return;
    if (isDemoMode) return;
    if (!user) {
      setProfile(null);
      setItems([]);
      setPhotos([]);
      setResearchMap({});
      setListings([]);
      setSales([]);
      setLoadingData(false);
      return;
    }

    const uid = user.uid;
    setLoadingData(true);

    void ensureUserProfile(uid, user.displayName || user.email || 'Seller').catch((err) => {
      console.error('Failed to ensure profile:', err);
    });

    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`),
    );

    const itemsQuery = query(collection(db, 'users', uid, 'items'), where('ownerUid', '==', uid));
    const unsubItems = onSnapshot(
      itemsQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const raw = d.data() as InventoryItem;
            return {
              ...raw,
              id: d.id,
              createdAtMs: extractTimestampMs(raw.createdAt),
              updatedAtMs: extractTimestampMs(raw.updatedAt),
            };
          })
          .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
        setItems(list);
        setLoadingData(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/items`),
    );

    const photosQuery = query(collection(db, 'users', uid, 'photos'), where('ownerUid', '==', uid));
    const unsubPhotos = onSnapshot(
      photosQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as PhotoReference), id: d.id }))
          .sort((a, b) => a.sortOrder - b.sortOrder);
        setPhotos(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/photos`),
    );

    const researchQuery = query(collection(db, 'users', uid, 'research'), where('ownerUid', '==', uid));
    const unsubResearch = onSnapshot(
      researchQuery,
      (snap) => {
        const map: Record<string, ResearchRecord> = {};
        for (const d of snap.docs) {
          const raw = d.data() as Partial<ResearchRecord>;
          map[d.id] = {
            id: d.id,
            ownerUid: typeof raw.ownerUid === 'string' ? raw.ownerUid : uid,
            itemId: typeof raw.itemId === 'string' ? raw.itemId : d.id,
            status: raw.status ?? 'idle',
            suggestedName: typeof raw.suggestedName === 'string' ? raw.suggestedName : '',
            suggestedCategory: typeof raw.suggestedCategory === 'string' ? raw.suggestedCategory : '',
            suggestedBrand: typeof raw.suggestedBrand === 'string' ? raw.suggestedBrand : '',
            suggestedModel: typeof raw.suggestedModel === 'string' ? raw.suggestedModel : '',
            suggestedCondition: typeof raw.suggestedCondition === 'string' ? raw.suggestedCondition : '',
            visibleConditionDetails: typeof raw.visibleConditionDetails === 'string' ? raw.visibleConditionDetails : '',
            candidates: Array.isArray(raw.candidates) ? raw.candidates : [],
            distinguishingQuestion: typeof raw.distinguishingQuestion === 'string' ? raw.distinguishingQuestion : '',
            comps: Array.isArray(raw.comps) ? raw.comps : [],
            rangeLowCents: typeof raw.rangeLowCents === 'number' ? raw.rangeLowCents : null,
            rangeHighCents: typeof raw.rangeHighCents === 'number' ? raw.rangeHighCents : null,
            quickSaleCents: typeof raw.quickSaleCents === 'number' ? raw.quickSaleCents : null,
            recommendedAskCents: typeof raw.recommendedAskCents === 'number' ? raw.recommendedAskCents : null,
            biggestRangeFactor: typeof raw.biggestRangeFactor === 'string' ? raw.biggestRangeFactor : '',
            sparseReason: typeof raw.sparseReason === 'string' ? raw.sparseReason : '',
            searchSources: Array.isArray(raw.searchSources) ? raw.searchSources : [],
            updatedAt: raw.updatedAt,
          };
        }
        setResearchMap(map);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/research`),
    );

    const listingsQuery = query(collection(db, 'users', uid, 'listings'), where('ownerUid', '==', uid));
    const unsubListings = onSnapshot(
      listingsQuery,
      (snap) => {
        setListings(
          snap.docs.map((d) => {
            const raw = d.data() as MarketplaceListing;
            return {
              ...raw,
              id: d.id,
              selectedPhotoIds: Array.isArray(raw.selectedPhotoIds) ? raw.selectedPhotoIds : [],
            };
          }),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/listings`),
    );

    const salesQuery = query(collection(db, 'users', uid, 'sales'), where('ownerUid', '==', uid));
    const unsubSales = onSnapshot(
      salesQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const raw = d.data() as SaleRecord;
            return {
              ...raw,
              id: d.id,
              createdAtMs: extractTimestampMs(raw.createdAt),
            };
          })
          .sort((a, b) => b.saleDate.localeCompare(a.saleDate) || (b.createdAtMs || 0) - (a.createdAtMs || 0));
        setSales(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/sales`),
    );

    return () => {
      unsubProfile();
      unsubItems();
      unsubPhotos();
      unsubResearch();
      unsubListings();
      unsubSales();
    };
  }, [authReady, isDemoMode, user]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setIsDemoMode(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setAuthError(msg);
      throw err;
    }
  }, []);

  const signOutUser = useCallback(async () => {
    clearPhotoBlobCache();
    setIsDemoMode(false);
    await signOut(auth);
  }, []);

  const enterDemoMode = useCallback(() => {
    const seed = createDemoSeedData();
    setProfile(seed.profile);
    setItems(seed.items);
    setPhotos(seed.photos);
    setResearchMap(seed.research);
    setListings(seed.listings);
    setSales(seed.sales);
    setIsDemoMode(true);
    setAuthError(null);
  }, []);

  const exitDemoMode = useCallback(() => {
    setIsDemoMode(false);
    if (!user) {
      setProfile(null);
      setItems([]);
      setPhotos([]);
      setResearchMap({});
      setListings([]);
      setSales([]);
    }
  }, [user]);

  const getItemPhotos = useCallback(
    (itemId: string) =>
      photos.filter((p) => p.itemId === itemId).sort((a, b) => a.sortOrder - b.sortOrder),
    [photos],
  );

  const getItemListings = useCallback(
    (itemId: string) => listings.filter((l) => l.itemId === itemId),
    [listings],
  );

  const createBlankItemDraft = useCallback((): InventoryItem => {
    const uid = user?.uid || 'demo_seller';
    return {
      id: createStableId('itm'),
      ownerUid: uid,
      name: '',
      sku: '',
      brand: '',
      model: '',
      category: 'Other',
      condition: 'unknown',
      conditionNotes: '',
      unitCostCents: null,
      quantity: 1,
      quantitySold: 0,
      acquisitionDate: getTodayIsoDate(),
      storageLocation: '',
      cityZip: profile?.defaultCityZip || '',
      fulfillmentMode: 'both',
      estimatedLowCents: null,
      estimatedHighCents: null,
      quickSaleCents: null,
      recommendedAskCents: null,
      feePercent: profile?.defaultFeePercent ?? 13.25,
      shippingAssumptionCents: profile?.defaultShippingCents ?? 1200,
      targetProfitCents: profile?.defaultTargetProfitCents ?? 2500,
      notes: '',
      confirmedMeasurements: '',
      confirmedTesting: '',
      includedAccessories: '',
      lifecycleStatus: 'researching',
      coverPhotoId: null,
      photoCount: 0,
    };
  }, [profile, user]);

  const saveItem = useCallback(
    async (item: InventoryItem) => {
      if (isDemoMode) {
        const now = Date.now();
        setItems((prev) => {
          const exists = prev.some((i) => i.id === item.id);
          if (exists) {
            return prev.map((i) => (i.id === item.id ? { ...item, updatedAtMs: now } : i));
          }
          return [{ ...item, createdAtMs: now, updatedAtMs: now }, ...prev];
        });
        return;
      }
      if (!user) throw new Error('Sign in to save items.');
      const existsInDb = items.some((i) => i.id === item.id);
      await saveInventoryItem(user.uid, item, existsInDb);
    },
    [isDemoMode, items, user],
  );

  const uploadItemPhoto = useCallback(
    async (
      item: InventoryItem,
      file: File,
      label: PhotoLabel,
      isReference: boolean,
    ): Promise<PhotoReference> => {
      const existingPhotos = photos.filter((p) => p.itemId === item.id);
      const effectivePhotoCount = Math.max(existingPhotos.length, item.photoCount || 0);
      const hasCoverAlready = Boolean(item.coverPhotoId) || existingPhotos.some((p) => !p.isReference);
      const isFirstActualPhoto = !isReference && !hasCoverAlready;

      if (isDemoMode) {
        const demoUrl = URL.createObjectURL(file);
        const photoRef: PhotoReference = {
          id: createStableId('ph'),
          ownerUid: 'demo_seller',
          itemId: item.id,
          storageKey: `demo/${file.name}`,
          originalName: file.name,
          contentType: file.type || 'image/jpeg',
          sizeBytes: file.size,
          label: isReference ? 'reference' : label,
          isCover: isFirstActualPhoto,
          isReference,
          sortOrder: effectivePhotoCount,
          demoUrl,
        };
        setPhotos((prev) => [...prev, photoRef]);
        setItems((prev) => {
          const exists = prev.some((i) => i.id === item.id);
          const updatedItem: InventoryItem = {
            ...item,
            coverPhotoId: isFirstActualPhoto ? photoRef.id : item.coverPhotoId,
            photoCount: effectivePhotoCount + 1,
            updatedAtMs: Date.now(),
          };
          if (exists) return prev.map((i) => (i.id === item.id ? updatedItem : i));
          return [{ ...updatedItem, createdAtMs: Date.now() }, ...prev];
        });
        return photoRef;
      }

      if (!user) throw new Error('Sign in with Google to upload private photos.');
      const uploaded = await uploadPrivatePhoto(file);

      const nextItem: InventoryItem = {
        ...item,
        name: item.name.trim() || 'Untitled Find',
        coverPhotoId: isFirstActualPhoto ? uploaded.photoId : item.coverPhotoId,
        photoCount: effectivePhotoCount + 1,
      };

      const photoRecord: Omit<PhotoReference, 'ownerUid' | 'createdAt'> = {
        id: uploaded.photoId,
        itemId: item.id,
        storageKey: uploaded.storageKey,
        originalName: uploaded.originalName,
        contentType: uploaded.contentType,
        sizeBytes: uploaded.sizeBytes,
        label: isReference ? 'reference' : label,
        isCover: isFirstActualPhoto,
        isReference,
        sortOrder: effectivePhotoCount,
      };

      await createPhotoReference(user.uid, photoRecord, nextItem);

      return { ...photoRecord, ownerUid: user.uid };
    },
    [isDemoMode, photos, user],
  );

  const updatePhoto = useCallback(
    async (
      photoId: string,
      updates: Partial<{ label: PhotoLabel; isCover: boolean; isReference: boolean; sortOrder: number }>,
    ) => {
      if (isDemoMode) {
        setPhotos((prev) => prev.map((p) => (p.id === photoId ? { ...p, ...updates } : p)));
        return;
      }
      if (!user) return;
      await updatePhotoMetadata(user.uid, photoId, updates);
    },
    [isDemoMode, user],
  );

  const setCoverPhoto = useCallback(
    async (itemId: string, photoId: string) => {
      if (isDemoMode) {
        setPhotos((prev) =>
          prev.map((p) => (p.itemId === itemId ? { ...p, isCover: p.id === photoId } : p)),
        );
        setItems((prev) =>
          prev.map((i) => (i.id === itemId ? { ...i, coverPhotoId: photoId } : i)),
        );
        return;
      }
      if (!user) return;
      await setItemCoverPhoto(user.uid, itemId, photoId, photos.filter((p) => p.itemId === itemId));
    },
    [isDemoMode, photos, user],
  );

  const reorderPhotos = useCallback(
    async (itemId: string, orderedPhotos: PhotoReference[]) => {
      if (isDemoMode) {
        const orderMap = new Map(orderedPhotos.map((p, idx) => [p.id, idx]));
        setPhotos((prev) =>
          prev.map((p) => (p.itemId === itemId && orderMap.has(p.id) ? { ...p, sortOrder: orderMap.get(p.id)! } : p)),
        );
        return;
      }
      if (!user) return;
      await reorderItemPhotos(user.uid, orderedPhotos);
    },
    [isDemoMode, user],
  );

  const removePhoto = useCallback(
    async (itemId: string, photoId: string) => {
      const remaining = photos.filter((p) => p.itemId === itemId && p.id !== photoId);
      const nextCover = remaining.find((p) => !p.isReference)?.id ?? null;

      if (isDemoMode) {
        setPhotos((prev) => prev.filter((p) => p.id !== photoId));
        setItems((prev) =>
          prev.map((i) =>
            i.id === itemId
              ? {
                  ...i,
                  photoCount: remaining.length,
                  coverPhotoId: i.coverPhotoId === photoId ? nextCover : i.coverPhotoId,
                }
              : i,
          ),
        );
        return;
      }
      if (!user) return;
      await deletePhotoReference(user.uid, photoId);
      await deletePrivatePhoto(photoId);
      const item = items.find((i) => i.id === itemId);
      if (item) {
        await saveInventoryItem(
          user.uid,
          {
            ...item,
            photoCount: remaining.length,
            coverPhotoId: item.coverPhotoId === photoId ? nextCover : item.coverPhotoId,
          },
          true,
        );
      }
    },
    [isDemoMode, items, photos, user],
  );

  const saveResearch = useCallback(
    async (record: ResearchRecord) => {
      if (isDemoMode) {
        setResearchMap((prev) => ({ ...prev, [record.itemId]: record }));
        return;
      }
      if (!user) throw new Error('Sign in to save research.');
      await saveResearchRecord(user.uid, record);
    },
    [isDemoMode, user],
  );

  const openOrCreateListingsForItem = useCallback(
    async (item: InventoryItem) => {
      const actualPhotoIds = photos
        .filter((p) => p.itemId === item.id && !p.isReference)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((p) => p.id);
      const existingForItem = listings.filter((l) => l.itemId === item.id);

      if (isDemoMode) {
        const nextStatus = item.lifecycleStatus === 'researching' ? 'draft_ready' : item.lifecycleStatus;
        const itemToSave: InventoryItem = { ...item, lifecycleStatus: nextStatus, updatedAtMs: Date.now() };
        setItems((prev) => {
          const exists = prev.some((i) => i.id === item.id);
          if (exists) return prev.map((i) => (i.id === item.id ? itemToSave : i));
          return [{ ...itemToSave, createdAtMs: Date.now() }, ...prev];
        });

        const fallback = buildFallbackListingDrafts(itemToSave);
        const mps: MarketplaceKey[] = ['facebook', 'ebay', 'craigslist'];
        const toAdd: MarketplaceListing[] = [];
        for (const mp of mps) {
          const listingId = `${item.id}_${mp}`;
          if (!existingForItem.some((l) => l.id === listingId)) {
            toAdd.push({
              id: listingId,
              ownerUid: 'demo_seller',
              itemId: item.id,
              marketplace: mp,
              title: fallback[mp].title,
              description: fallback[mp].description,
              ebayHtml: mp === 'ebay' ? fallback.ebay.ebayHtml : '',
              useHtml: false,
              askingPriceCents: item.recommendedAskCents ?? item.quickSaleCents,
              selectedPhotoIds: actualPhotoIds,
              listingUrl: '',
              status: 'draft',
              manuallyEdited: false,
              postedAt: '',
            });
          }
        }
        if (toAdd.length > 0) {
          setListings((prev) => [...prev, ...toAdd]);
        }
        return;
      }

      if (!user) throw new Error('Sign in to prepare listings.');
      const existsInDb = items.some((i) => i.id === item.id);
      await ensureListingDraftsForItem(user.uid, item, existsInDb, existingForItem, actualPhotoIds);
    },
    [isDemoMode, items, listings, photos, user],
  );

  const updateListing = useCallback(
    async (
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
    ) => {
      if (isDemoMode) {
        setListings((prev) => prev.map((l) => (l.id === listingId ? { ...l, ...updates } : l)));
        if (parentItemUpdate) {
          setItems((prev) =>
            prev.map((i) =>
              i.id === parentItemUpdate.itemId
                ? { ...i, lifecycleStatus: parentItemUpdate.lifecycleStatus, updatedAtMs: Date.now() }
                : i,
            ),
          );
        }
        return;
      }
      if (!user) return;
      await updateMarketplaceListing(user.uid, listingId, updates, parentItemUpdate);
    },
    [isDemoMode, user],
  );

  const recordSale = useCallback(
    async (input: RecordSaleInput): Promise<RecordSaleOutcome> => {
      if (isDemoMode) {
        const existingSale = sales.find((s) => s.id === input.saleId);
        const targetItem = items.find((i) => i.id === input.itemId);
        if (existingSale) {
          return {
            sale: existingSale,
            remainingQuantity: targetItem?.quantity ?? 0,
            alreadyRecorded: true,
          };
        }
        if (!targetItem) throw new Error('Item not found.');
        if (input.quantitySold > targetItem.quantity) {
          throw new Error(`Cannot sell ${input.quantitySold} units — only ${targetItem.quantity} left in stock.`);
        }
        const remainingQuantity = targetItem.quantity - input.quantitySold;
        const math = computeRealizedSaleMath({
          quantitySold: input.quantitySold,
          unitSalePriceCents: input.unitSalePriceCents,
          shippingCollectedCents: input.shippingCollectedCents,
          marketplaceFeesCents: input.marketplaceFeesCents,
          sellerPaidShippingCents: input.sellerPaidShippingCents,
          otherDirectCostsCents: input.otherDirectCostsCents,
          unitCostCents: targetItem.unitCostCents,
        });
        const sale: SaleRecord = {
          id: input.saleId,
          ownerUid: 'demo_seller',
          itemId: input.itemId,
          itemNameSnapshot: targetItem.name,
          marketplace: input.marketplace,
          quantitySold: input.quantitySold,
          saleDate: input.saleDate,
          unitSalePriceCents: input.unitSalePriceCents,
          shippingCollectedCents: input.shippingCollectedCents,
          marketplaceFeesCents: input.marketplaceFeesCents,
          sellerPaidShippingCents: input.sellerPaidShippingCents,
          otherDirectCostsCents: input.otherDirectCostsCents,
          unitCostSnapshotCents: targetItem.unitCostCents,
          itemRevenueCents: math.itemRevenueCents,
          costOfUnitsSoldCents: math.costOfUnitsSoldCents,
          netProfitCents: math.netProfitCents,
          profitComplete: math.profitComplete,
          notes: input.notes,
          idempotencyKey: input.idempotencyKey,
          createdAtMs: Date.now(),
        };
        setSales((prev) => [sale, ...prev]);
        setItems((prev) =>
          prev.map((i) =>
            i.id === input.itemId
              ? {
                  ...i,
                  quantity: remainingQuantity,
                  quantitySold: i.quantitySold + input.quantitySold,
                  lifecycleStatus: remainingQuantity === 0 ? 'sold' : 'partially_sold',
                  updatedAtMs: Date.now(),
                }
              : i,
          ),
        );
        if (remainingQuantity === 0 && input.markMarketplaceListingSold) {
          const soldId = `${input.itemId}_${input.markMarketplaceListingSold}`;
          setListings((prev) => prev.map((l) => (l.id === soldId ? { ...l, status: 'sold' } : l)));
        }
        return { sale, remainingQuantity, alreadyRecorded: false };
      }

      if (!user) throw new Error('Sign in to record sales.');
      return await recordSaleTransaction(user.uid, input);
    },
    [isDemoMode, items, sales, user],
  );

  const deleteItem = useCallback(
    async (itemId: string) => {
      const itemPhotoIds = photos.filter((p) => p.itemId === itemId).map((p) => p.id);
      const itemListingIds = listings.filter((l) => l.itemId === itemId).map((l) => l.id);
      const hasResearch = Boolean(researchMap[itemId]);

      if (isDemoMode) {
        setItems((prev) => prev.filter((i) => i.id !== itemId));
        setPhotos((prev) => prev.filter((p) => p.itemId !== itemId));
        setListings((prev) => prev.filter((l) => l.itemId !== itemId));
        setResearchMap((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
        return;
      }

      if (!user) return;
      await deleteInventoryItemCascade(user.uid, itemId, itemPhotoIds, itemListingIds, hasResearch);
      await Promise.all(itemPhotoIds.map((pid) => deletePrivatePhoto(pid)));
    },
    [isDemoMode, listings, photos, researchMap, user],
  );

  const bulkUpdateItemStatus = useCallback(
    async (itemIds: string[], status: LifecycleStatus) => {
      const uniqueIds = Array.from(new Set(itemIds.filter(Boolean)));
      if (uniqueIds.length === 0) return;

      if (isDemoMode) {
        const idSet = new Set(uniqueIds);
        const now = Date.now();
        setItems((prev) =>
          prev.map((item) =>
            idSet.has(item.id) ? { ...item, lifecycleStatus: status, updatedAtMs: now } : item,
          ),
        );
        return;
      }

      if (!user) return;
      await bulkUpdateInventoryStatus(user.uid, uniqueIds, status);
    },
    [isDemoMode, user],
  );

  const bulkDeleteItems = useCallback(
    async (itemIds: string[]) => {
      const uniqueIds = Array.from(new Set(itemIds.filter(Boolean)));
      if (uniqueIds.length === 0) return;
      const idSet = new Set(uniqueIds);

      if (isDemoMode) {
        setItems((prev) => prev.filter((i) => !idSet.has(i.id)));
        setPhotos((prev) => prev.filter((p) => !idSet.has(p.itemId)));
        setListings((prev) => prev.filter((l) => !idSet.has(l.itemId)));
        setResearchMap((prev) => {
          const next = { ...prev };
          for (const id of uniqueIds) {
            delete next[id];
          }
          return next;
        });
        return;
      }

      if (!user) return;
      const targets = uniqueIds.map((itemId) => ({
        itemId,
        photoIds: photos.filter((p) => p.itemId === itemId).map((p) => p.id),
        listingIds: listings.filter((l) => l.itemId === itemId).map((l) => l.id),
        hasResearch: Boolean(researchMap[itemId]),
      }));
      const allPhotoIds = targets.flatMap((t) => t.photoIds);

      await bulkDeleteInventoryItemsCascade(user.uid, targets);
      await Promise.allSettled(allPhotoIds.map((pid) => deletePrivatePhoto(pid)));
    },
    [isDemoMode, listings, photos, researchMap, user],
  );

  const updateProfileSettings = useCallback(
    async (
      updates: Partial<
        Pick<
          UserProfile,
          'displayName' | 'defaultFeePercent' | 'defaultShippingCents' | 'defaultTargetProfitCents' | 'defaultCityZip'
        >
      >,
    ) => {
      if (isDemoMode) {
        setProfile((prev) => (prev ? { ...prev, ...updates } : prev));
        return;
      }
      if (!user) return;
      await updateUserProfile(user.uid, updates);
    },
    [isDemoMode, user],
  );

  const value = useMemo<StoreContextValue>(
    () => ({
      user,
      authReady,
      isDemoMode,
      loadingData,
      authError,
      profile,
      items,
      photos,
      researchMap,
      listings,
      sales,
      signInWithGoogle,
      signOutUser,
      enterDemoMode,
      exitDemoMode,
      getItemPhotos,
      getItemListings,
      saveItem,
      uploadItemPhoto,
      updatePhoto,
      setCoverPhoto,
      reorderPhotos,
      removePhoto,
      saveResearch,
      openOrCreateListingsForItem,
      updateListing,
      recordSale,
      deleteItem,
      bulkUpdateItemStatus,
      bulkDeleteItems,
      updateProfileSettings,
      createBlankItemDraft,
    }),
    [
      user,
      authReady,
      isDemoMode,
      loadingData,
      authError,
      profile,
      items,
      photos,
      researchMap,
      listings,
      sales,
      signInWithGoogle,
      signOutUser,
      enterDemoMode,
      exitDemoMode,
      getItemPhotos,
      getItemListings,
      saveItem,
      uploadItemPhoto,
      updatePhoto,
      setCoverPhoto,
      reorderPhotos,
      removePhoto,
      saveResearch,
      openOrCreateListingsForItem,
      updateListing,
      recordSale,
      deleteItem,
      bulkUpdateItemStatus,
      bulkDeleteItems,
      updateProfileSettings,
      createBlankItemDraft,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
