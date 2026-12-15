import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  DollarSign,
  ExternalLink,
  ImagePlus,
  Loader2,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { generateListingsApi } from '../lib/api';
import {
  buildFallbackListingDrafts,
  centsToInputString,
  formatCents,
  getTodayIsoDate,
  parseDollarsToCents,
  sanitizeBasicEbayHtml,
  sanitizeExternalUrl,
} from '../lib/money';
import {
  LISTING_STATUS_LABELS,
  MARKETPLACE_LABELS,
  MARKETPLACES,
  PHOTO_LABEL_NAMES,
  type InventoryItem,
  type ListingStatus,
  type MarketplaceKey,
} from '../types/models';
import { AuthPhoto } from './AuthPhoto';

interface ListItViewProps {
  selectedItemId: string | null;
  onSelectItemId: (id: string) => void;
  onOpenResearch: (itemId: string) => void;
  onOpenRecordSale: (item: InventoryItem, preferredMarketplace?: MarketplaceKey) => void;
}

export function ListItView({
  selectedItemId,
  onSelectItemId,
  onOpenResearch,
  onOpenRecordSale,
}: ListItViewProps) {
  const {
    user,
    isDemoMode,
    items,
    listings,
    getItemPhotos,
    getItemListings,
    saveItem,
    uploadItemPhoto,
    setCoverPhoto,
    reorderPhotos,
    removePhoto,
    openOrCreateListingsForItem,
    updateListing,
  } = useStore();

  const activeItems = useMemo(
    () => items.filter((i) => i.lifecycleStatus !== 'archived'),
    [items],
  );

  const item = useMemo(() => {
    if (selectedItemId) {
      const exact = items.find((i) => i.id === selectedItemId);
      if (exact) return exact;
    }
    return activeItems[0] ?? null;
  }, [activeItems, items, selectedItemId]);

  const [activeTab, setActiveTab] = useState<MarketplaceKey>('facebook');
  const [titleInput, setTitleInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [ebayHtmlInput, setEbayHtmlInput] = useState('');
  const [useHtml, setUseHtml] = useState(false);
  const [priceInput, setPriceInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [statusInput, setStatusInput] = useState<ListingStatus>('draft');

  // Confirmed seller facts (saved on item)
  const [measurements, setMeasurements] = useState('');
  const [testing, setTesting] = useState('');
  const [accessories, setAccessories] = useState('');

  const [generating, setGenerating] = useState(false);
  const [confirmOverwriteOpen, setConfirmOverwriteOpen] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const refPhotoInputRef = useRef<HTMLInputElement | null>(null);

  const itemPhotos = item ? getItemPhotos(item.id) : [];
  const actualPhotos = itemPhotos.filter((p) => !p.isReference);
  const referencePhotos = itemPhotos.filter((p) => p.isReference);
  const itemListings = item ? getItemListings(item.id) : [];
  const currentListing = itemListings.find((l) => l.marketplace === activeTab) ?? null;

  // Ensure deterministic drafts exist if user selects an item directly from Listings tab
  useEffect(() => {
    if (item && MARKETPLACES.some((marketplace) => !itemListings.some((listing) => listing.marketplace === marketplace))) {
      void openOrCreateListingsForItem(item);
    }
  }, [item?.id, itemListings.length]);

  useEffect(() => {
    if (!item) return;
    setMeasurements(item.confirmedMeasurements || '');
    setTesting(item.confirmedTesting || '');
    setAccessories(item.includedAccessories || '');
  }, [item?.id]);

  useEffect(() => {
    if (!currentListing) return;
    setTitleInput(currentListing.title);
    setDescInput(currentListing.description);
    setEbayHtmlInput(currentListing.ebayHtml);
    setUseHtml(currentListing.useHtml);
    setPriceInput(centsToInputString(currentListing.askingPriceCents));
    setUrlInput(currentListing.listingUrl);
    setStatusInput(currentListing.status);
  }, [currentListing?.id, currentListing?.updatedAt, activeTab]);

  if (!item) {
    return (
      <div className="bg-white border border-[#E5DDD2] rounded-2xl p-8 text-center space-y-3">
        <h1 className="font-display text-xl font-bold text-[#231426]">No items ready to list yet</h1>
        <p className="text-sm text-[#645269] max-w-md mx-auto">
          Start with “How much?” or add an item to Inventory, then tap “List it” to prepare Facebook Marketplace, eBay, Craigslist, and OfferUp drafts.
        </p>
      </div>
    );
  }

  const showToast = (msg: string) => {
    setSavedToast(msg);
    window.setTimeout(() => setSavedToast(null), 2000);
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      showToast('Copy failed — select and copy manually.');
    }
  };

  const handleSaveFacts = async () => {
    await saveItem({
      ...item,
      confirmedMeasurements: measurements,
      confirmedTesting: testing,
      includedAccessories: accessories,
    });
    showToast('Confirmed facts saved');
  };

  const handleSaveCurrentListing = async (overrideStatus?: ListingStatus) => {
    if (!currentListing) return;
    const nextStatus = overrideStatus ?? statusInput;
    const cleanedUrl = urlInput.trim() ? sanitizeExternalUrl(urlInput) || urlInput.trim() : '';

    // Determine item lifecycle status if user explicitly marks a listing Posted
    let parentItemUpdate: { itemId: string; lifecycleStatus: InventoryItem['lifecycleStatus'] } | undefined;
    if (nextStatus === 'posted' && (item.lifecycleStatus === 'researching' || item.lifecycleStatus === 'draft_ready')) {
      parentItemUpdate = { itemId: item.id, lifecycleStatus: 'listed' };
    }

    await updateListing(
      currentListing.id,
      {
        title: titleInput,
        description: descInput,
        ebayHtml: activeTab === 'ebay' ? sanitizeBasicEbayHtml(ebayHtmlInput) : '',
        useHtml: activeTab === 'ebay' ? useHtml : false,
        askingPriceCents: parseDollarsToCents(priceInput),
        listingUrl: cleanedUrl,
        status: nextStatus,
        manuallyEdited: true,
        postedAt: nextStatus === 'posted' ? currentListing.postedAt || getTodayIsoDate() : currentListing.postedAt,
      },
      parentItemUpdate,
    );
    setStatusInput(nextStatus);
    showToast(nextStatus === 'posted' ? `Marked Posted on ${MARKETPLACE_LABELS[activeTab]}` : 'Draft saved');
  };

  const handleTogglePhotoInListing = async (photoId: string) => {
    if (!currentListing) return;
    const exists = currentListing.selectedPhotoIds.includes(photoId);
    const orderedActualIds = actualPhotos.map((p) => p.id);
    const nextSet = new Set(currentListing.selectedPhotoIds);
    if (exists) nextSet.delete(photoId);
    else nextSet.add(photoId);

    // Keep photos in upload/custom sort order
    const nextSelected = orderedActualIds.filter((id) => nextSet.has(id));
    await updateListing(currentListing.id, { selectedPhotoIds: nextSelected });
  };

  const handleMovePhoto = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= actualPhotos.length) return;
    const reordered = [...actualPhotos];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    await reorderPhotos(item.id, [...reordered, ...referencePhotos]);
  };

  const handleUploadExtraPhoto = async (e: React.ChangeEvent<HTMLInputElement>, isRef: boolean) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    setUploading(true);
    try {
      for (const file of files.slice(0, 4)) {
        const uploaded = await uploadItemPhoto(item, file, isRef ? 'reference' : 'detail', isRef);
        // Automatically include new actual item photos in all marketplace drafts
        if (!isRef) {
          for (const listing of itemListings) {
            await updateListing(listing.id, {
              selectedPhotoIds: [...listing.selectedPhotoIds, uploaded.id],
            });
          }
        }
      }
      showToast(isRef ? 'Reference photo added separately' : 'Photo added');
    } finally {
      setUploading(false);
    }
  };

  const runGenerateDrafts = async (forceReplaceManual: boolean) => {
    setConfirmOverwriteOpen(false);
    setGenError(null);
    setGenerating(true);
    try {
      const updatedItem: InventoryItem = {
        ...item,
        confirmedMeasurements: measurements,
        confirmedTesting: testing,
        includedAccessories: accessories,
      };
      await saveItem(updatedItem);

      const generated =
        !isDemoMode && user
          ? await generateListingsApi(updatedItem)
          : buildFallbackListingDrafts(updatedItem);

      for (const mp of MARKETPLACES) {
        const existing = itemListings.find((l) => l.marketplace === mp);
        if (!existing) continue;
        if (existing.manuallyEdited && !forceReplaceManual) continue;

        const copy = generated[mp] ?? buildFallbackListingDrafts(updatedItem)[mp];
        await updateListing(existing.id, {
          title: copy.title,
          description: copy.description,
          ebayHtml: mp === 'ebay' ? sanitizeBasicEbayHtml(generated.ebay.ebayHtml) : '',
          manuallyEdited: false,
          status: existing.status, // Always preserves existing status (new drafts start as Draft)
        });
      }
      showToast(forceReplaceManual ? 'All drafts refreshed' : 'Drafts generated');
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Draft generation failed. You can edit all drafts manually.');
    } finally {
      setGenerating(false);
    }
  };

  const handleClickGenerate = () => {
    const anyManuallyEdited = itemListings.some((l) => l.manuallyEdited);
    if (anyManuallyEdited) {
      setConfirmOverwriteOpen(true);
    } else {
      void runGenerateDrafts(true);
    }
  };

  const sanitizedPreviewHtml = useMemo(
    () => sanitizeBasicEbayHtml(ebayHtmlInput),
    [ebayHtmlInput],
  );

  return (
    <div className="space-y-6 pb-28 sm:pb-10">
      {/* Header & item picker */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#231426]">List it</h1>
            {savedToast && <span className="text-xs font-semibold text-[#197A4B]">{savedToast}</span>}
          </div>
          <p className="text-sm text-[#645269]">
            One item record, four marketplace drafts. Edit freely and copy when ready to post.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Choose inventory item"
            value={item.id}
            onChange={(e) => onSelectItemId(e.target.value)}
            className="min-h-[44px] max-w-[260px] rounded-xl border border-[#E5DDD2] bg-white px-3 text-sm font-medium text-[#231426]"
          >
            {activeItems.map((it) => (
              <option key={it.id} value={it.id}>
                {it.name} {it.sku ? `(${it.sku})` : ''}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => onOpenResearch(item.id)}
            className="min-h-[44px] px-3.5 rounded-xl border border-[#E5DDD2] bg-white hover:bg-[#F3EDE3] text-xs font-semibold text-[#231426] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Research</span>
          </button>
        </div>
      </div>

      {/* Confirmed Seller Facts + AI Draft Generator */}
      <section className="bg-white border border-[#E5DDD2] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-[#231426]">
              Seller-confirmed facts
            </h2>
            <p className="text-xs text-[#645269]">
              Drafts only use facts confirmed here—unknown details are omitted, never guessed.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSaveFacts()}
              className="min-h-[40px] px-3.5 rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] hover:bg-[#F3EDE3] text-xs font-semibold text-[#231426] cursor-pointer whitespace-nowrap"
            >
              Save facts
            </button>
            <button
              type="button"
              onClick={handleClickGenerate}
              disabled={generating}
              className="min-h-[40px] px-4 rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>{generating ? 'Writing drafts…' : 'Generate 4 drafts'}</span>
            </button>
          </div>
        </div>

        {confirmOverwriteOpen && (
          <div className="rounded-xl border border-[#E8D5C4] bg-[#FAF3EB] p-3.5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#231426] font-medium">
              You have manually edited one or more drafts. Keep your manual edits or replace all four?
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void runGenerateDrafts(false)}
                className="min-h-[36px] px-3 rounded-lg bg-white border border-[#E5DDD2] text-xs font-semibold text-[#231426] cursor-pointer"
              >
                Only unedited tabs
              </button>
              <button
                type="button"
                onClick={() => void runGenerateDrafts(true)}
                className="min-h-[36px] px-3 rounded-lg bg-[#C84B17] text-white text-xs font-semibold cursor-pointer"
              >
                Replace all
              </button>
              <button
                type="button"
                onClick={() => setConfirmOverwriteOpen(false)}
                className="min-h-[36px] px-2 text-xs text-[#645269] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {genError && <p className="text-xs text-[#B42318]">{genError}</p>}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label htmlFor="fact-measure" className="block text-xs font-medium text-[#645269] mb-1">
              Confirmed measurements
            </label>
            <input
              id="fact-measure"
              type="text"
              value={measurements}
              onChange={(e) => setMeasurements(e.target.value)}
              placeholder="e.g. Pit to pit 24in, length 26in"
              className="w-full min-h-[42px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
            />
          </div>
          <div>
            <label htmlFor="fact-testing" className="block text-xs font-medium text-[#645269] mb-1">
              Testing results
            </label>
            <input
              id="fact-testing"
              type="text"
              value={testing}
              onChange={(e) => setTesting(e.target.value)}
              placeholder="e.g. Powers on, audio tested clear"
              className="w-full min-h-[42px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
            />
          </div>
          <div>
            <label htmlFor="fact-accessories" className="block text-xs font-medium text-[#645269] mb-1">
              Included accessories
            </label>
            <input
              id="fact-accessories"
              type="text"
              value={accessories}
              onChange={(e) => setAccessories(e.target.value)}
              placeholder="e.g. Original cord, manual, box"
              className="w-full min-h-[42px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
            />
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Marketplace Tabs & Editable Draft */}
        <div className="lg:col-span-8 space-y-4">
          {/* Segmented Marketplace Tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 rounded-2xl bg-[#EFE8DD]">
            {MARKETPLACES.map((mp) => {
              const mpListing = itemListings.find((l) => l.marketplace === mp);
              const isActive = activeTab === mp;
              return (
                <button
                  key={mp}
                  type="button"
                  onClick={() => setActiveTab(mp)}
                  className={`min-h-[46px] rounded-xl px-2.5 py-2 text-center transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-white text-[#231426] shadow-sm'
                      : 'text-[#645269] hover:text-[#231426]'
                  }`}
                >
                  <p className="text-xs sm:text-sm font-semibold truncate">
                    {mp === 'facebook' ? 'Facebook' : MARKETPLACE_LABELS[mp]}
                  </p>
                  <p className="text-[11px] text-[#645269] mt-0.5">
                    {mpListing ? LISTING_STATUS_LABELS[mpListing.status] : 'Draft'}
                  </p>
                </button>
              );
            })}
          </div>

          {currentListing && (
            <div className="bg-white border border-[#E5DDD2] rounded-2xl p-4 sm:p-6 space-y-5">
              {/* Top status & quick actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#F0E9DF]">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#231426]">
                    {MARKETPLACE_LABELS[activeTab]}
                  </h2>
                  <p className="text-xs text-[#645269]">
                    {activeTab === 'facebook'
                      ? 'Plain text tailored for local buyers'
                      : activeTab === 'ebay'
                        ? 'Model & condition details with optional sanitized HTML'
                        : activeTab === 'offerup'
                          ? 'Short, clear copy for OfferUp buyers'
                          : 'Concise specs & pickup copy in plain text'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Listing status"
                    value={statusInput}
                    onChange={(e) => {
                      const next = e.target.value as ListingStatus;
                      setStatusInput(next);
                      void handleSaveCurrentListing(next);
                    }}
                    className="min-h-[40px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 text-xs font-semibold text-[#231426]"
                  >
                    {(Object.keys(LISTING_STATUS_LABELS) as ListingStatus[]).map((st) => (
                      <option key={st} value={st}>
                        Status: {LISTING_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>

                  {statusInput !== 'posted' && statusInput !== 'sold' && (
                    <button
                      type="button"
                      onClick={() => void handleSaveCurrentListing('posted')}
                      className="min-h-[40px] px-3.5 rounded-xl bg-[#231426] hover:bg-[#38213D] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Mark Posted
                    </button>
                  )}

                  {item.quantity > 0 && (
                    <button
                      type="button"
                      onClick={() => onOpenRecordSale(item, activeTab)}
                      className="min-h-[40px] px-3.5 rounded-xl bg-[#197A4B] hover:bg-[#14633D] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <DollarSign className="w-3.5 h-3.5" />
                      <span>Record Sale</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Asking Price + Listing URL */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label htmlFor="listing-price" className="block text-xs font-medium text-[#645269] mb-1">
                    Asking price ($)
                  </label>
                  <input
                    id="listing-price"
                    type="text"
                    inputMode="decimal"
                    value={priceInput}
                    onChange={(e) => setPriceInput(e.target.value)}
                    placeholder="0.00"
                    className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3.5 tabular-money text-sm font-semibold text-[#C84B17] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="listing-url" className="block text-xs font-medium text-[#645269] mb-1">
                    Live listing URL (paste once posted)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="listing-url"
                      type="url"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="https://..."
                      className="flex-1 min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3.5 text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                    />
                    {sanitizeExternalUrl(urlInput) && (
                      <a
                        href={sanitizeExternalUrl(urlInput)}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Open listing URL"
                        className="min-h-[44px] min-w-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] hover:bg-[#F3EDE3] flex items-center justify-center text-[#231426]"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )}
                  </div>
                </div>
              </div>

              {/* Title + Copy Title */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="listing-title" className="text-xs font-medium text-[#645269]">
                    Title {activeTab === 'ebay' ? `(${titleInput.length}/80)` : ''}
                  </label>
                  <button
                    type="button"
                    onClick={() => void copyText('title', titleInput)}
                    className="min-h-[36px] px-3 rounded-lg bg-[#FAF7F2] hover:bg-[#F3EDE3] border border-[#E5DDD2] text-xs font-semibold text-[#231426] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    {copiedKey === 'title' ? <Check className="w-3.5 h-3.5 text-[#197A4B]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'title' ? 'Copied Title' : 'Copy Title'}</span>
                  </button>
                </div>
                <input
                  id="listing-title"
                  type="text"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  className="w-full min-h-[46px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3.5 text-sm font-semibold text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>

              {/* Description + Copy Description (+ optional sanitized HTML for eBay) */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <label htmlFor="listing-desc" className="text-xs font-medium text-[#645269]">
                      Description
                    </label>
                    {activeTab === 'ebay' && (
                      <div className="inline-flex rounded-lg bg-[#FAF7F2] border border-[#E5DDD2] p-0.5">
                        <button
                          type="button"
                          onClick={() => setUseHtml(false)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                            !useHtml ? 'bg-[#231426] text-white' : 'text-[#645269]'
                          }`}
                        >
                          Plain text
                        </button>
                        <button
                          type="button"
                          onClick={() => setUseHtml(true)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                            useHtml ? 'bg-[#231426] text-white' : 'text-[#645269]'
                          }`}
                        >
                          Basic HTML
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        'desc',
                        activeTab === 'ebay' && useHtml ? sanitizedPreviewHtml : descInput,
                      )
                    }
                    className="min-h-[36px] px-3 rounded-lg bg-[#FAF7F2] hover:bg-[#F3EDE3] border border-[#E5DDD2] text-xs font-semibold text-[#231426] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    {copiedKey === 'desc' ? <Check className="w-3.5 h-3.5 text-[#197A4B]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>
                      {copiedKey === 'desc'
                        ? 'Copied Description'
                        : activeTab === 'ebay' && useHtml
                          ? 'Copy Sanitized HTML'
                          : 'Copy Description'}
                    </span>
                  </button>
                </div>

                {activeTab === 'ebay' && useHtml ? (
                  <div className="space-y-3">
                    <textarea
                      id="listing-desc"
                      rows={7}
                      value={ebayHtmlInput}
                      onChange={(e) => setEbayHtmlInput(e.target.value)}
                      className="w-full rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] p-3.5 font-mono text-xs text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                    />
                    <div className="rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] p-4 space-y-1.5">
                      <p className="text-[11px] font-semibold text-[#645269]">Sanitized HTML preview</p>
                      <div
                        className="text-sm text-[#231426] space-y-2 [&_h3]:font-display [&_h3]:font-bold [&_h3]:text-base [&_ul]:list-disc [&_ul]:pl-5"
                        dangerouslySetInnerHTML={{ __html: sanitizedPreviewHtml }}
                      />
                    </div>
                  </div>
                ) : (
                  <textarea
                    id="listing-desc"
                    rows={9}
                    value={descInput}
                    onChange={(e) => setDescInput(e.target.value)}
                    className="w-full rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] p-3.5 text-sm leading-relaxed text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                  />
                )}
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#F0E9DF]">
                <span className="text-xs text-[#645269]">
                  {currentListing.manuallyEdited ? 'Manual edits protected' : 'Generated draft'}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSaveCurrentListing()}
                  className="min-h-[44px] px-5 rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] text-white font-semibold text-sm cursor-pointer"
                >
                  Save {activeTab === 'facebook' ? 'Facebook' : MARKETPLACE_LABELS[activeTab]} draft
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: Item Photo Manager & Per-Listing Selection */}
        <div className="lg:col-span-4 bg-white border border-[#E5DDD2] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-[#231426]">Photos for this listing</h2>
              <p className="text-xs text-[#645269]">
                Check photos to include on {MARKETPLACE_LABELS[activeTab]}. Originals stay preserved.
              </p>
            </div>
          </div>

          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => void handleUploadExtraPhoto(e, false)}
            className="hidden"
          />
          <input
            ref={refPhotoInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => void handleUploadExtraPhoto(e, true)}
            className="hidden"
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              disabled={uploading}
              className="flex-1 min-h-[42px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] hover:bg-[#F3EDE3] text-xs font-semibold text-[#231426] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ImagePlus className="w-4 h-4 text-[#4F52FF]" />
              <span>{uploading ? 'Uploading…' : 'Add item photo'}</span>
            </button>
            <button
              type="button"
              onClick={() => refPhotoInputRef.current?.click()}
              disabled={uploading}
              className="min-h-[42px] px-3 rounded-xl border border-[#E5DDD2] bg-white hover:bg-[#F3EDE3] text-xs font-medium text-[#645269] cursor-pointer whitespace-nowrap"
            >
              + Reference
            </button>
          </div>

          {actualPhotos.length === 0 ? (
            <p className="text-xs text-[#645269] py-2">
              No actual item photos uploaded yet. Upload your own photos so buyers see the exact piece.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {actualPhotos.map((p, idx) => {
                const isSelected = currentListing?.selectedPhotoIds.includes(p.id) ?? false;
                const isCover = item.coverPhotoId === p.id || p.isCover;
                return (
                  <li
                    key={p.id}
                    className={`flex items-center gap-3 p-2 rounded-xl border transition-colors ${
                      isSelected ? 'border-[#4F52FF]/40 bg-[#F7F7FF]' : 'border-[#E5DDD2] bg-[#FAF7F2]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => void handleTogglePhotoInListing(p.id)}
                      aria-label={`Include photo ${idx + 1} in listing`}
                      className="w-4 h-4 accent-[#4F52FF] shrink-0 cursor-pointer"
                    />
                    <div className="w-14 h-14 rounded-lg overflow-hidden bg-[#EFE8DD] shrink-0">
                      <AuthPhoto photo={p} alt={p.originalName} className="w-full h-full object-cover" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#231426] truncate">
                        #{idx + 1} · {PHOTO_LABEL_NAMES[p.label]}
                      </p>
                      <button
                        type="button"
                        onClick={() => void setCoverPhoto(item.id, p.id)}
                        className={`text-[11px] mt-0.5 inline-flex items-center gap-1 cursor-pointer ${
                          isCover ? 'text-[#C84B17] font-semibold' : 'text-[#645269] hover:text-[#231426]'
                        }`}
                      >
                        <Star className={`w-3 h-3 ${isCover ? 'fill-[#C84B17]' : ''}`} />
                        <span>{isCover ? 'Cover photo' : 'Make cover'}</span>
                      </button>
                    </div>
                    <div className="flex flex-col gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => void handleMovePhoto(idx, -1)}
                        aria-label="Move photo up"
                        className="p-1 text-[#645269] hover:text-[#231426] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === actualPhotos.length - 1}
                        onClick={() => void handleMovePhoto(idx, 1)}
                        aria-label="Move photo down"
                        className="p-1 text-[#645269] hover:text-[#231426] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void removePhoto(item.id, p.id)}
                      aria-label="Delete photo"
                      className="p-1.5 text-[#645269] hover:text-[#B42318] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {referencePhotos.length > 0 && (
            <div className="pt-3 border-t border-[#E5DDD2] space-y-2">
              <p className="text-xs font-semibold text-[#C84B17]">
                Reference / stock photos (excluded from listing gallery by default)
              </p>
              <div className="grid grid-cols-3 gap-2">
                {referencePhotos.map((p) => (
                  <div key={p.id} className="relative aspect-square rounded-lg overflow-hidden border border-[#E6B8A2]">
                    <AuthPhoto photo={p} alt={p.originalName} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => void removePhoto(item.id, p.id)}
                      aria-label="Remove reference photo"
                      className="absolute top-1 right-1 p-1 rounded bg-black/70 text-white cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
