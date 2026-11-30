import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  Camera,
  ExternalLink,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Tag,
  Trash2,
  AlertTriangle,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { identifyItemApi, researchCompsApi } from '../lib/api';
import { createStableId } from '../lib/firestoreStore';
import {
  centsToInputString,
  computeBuyDecision,
  formatCents,
  parseDollarsToCents,
  sanitizeExternalUrl,
} from '../lib/money';
import {
  CONDITION_LABELS,
  ITEM_CATEGORIES,
  PHOTO_LABEL_NAMES,
  type CompEntry,
  type CompPriceType,
  type FulfillmentMode,
  type InventoryItem,
  type ItemCondition,
  type PhotoLabel,
  type ResearchRecord,
} from '../types/models';
import { AuthPhoto } from './AuthPhoto';

interface HowMuchViewProps {
  itemId: string | null;
  manualStart?: boolean;
  onBack: () => void;
  onOpenListIt: (item: InventoryItem) => void;
}

interface PendingPhotoPreview {
  tempId: string;
  previewUrl: string;
  fileName: string;
  label: PhotoLabel;
  isReference: boolean;
  status: 'uploading' | 'saved' | 'error';
  uploadedPhotoId?: string;
  errorMessage?: string;
}

export function HowMuchView({ itemId, manualStart = false, onBack, onOpenListIt }: HowMuchViewProps) {
  const {
    user,
    isDemoMode,
    items,
    researchMap,
    getItemPhotos,
    createBlankItemDraft,
    saveItem,
    uploadItemPhoto,
    removePhoto,
    saveResearch,
    openOrCreateListingsForItem,
  } = useStore();

  const existingItem = itemId ? items.find((i) => i.id === itemId) ?? null : null;
  const [draft, setDraft] = useState<InventoryItem>(() => existingItem ?? createBlankItemDraft());
  const [costText, setCostText] = useState<string>(() =>
    existingItem?.unitCostCents !== null && existingItem?.unitCostCents !== undefined
      ? centsToInputString(existingItem.unitCostCents)
      : '',
  );
  const [lowText, setLowText] = useState<string>(() => centsToInputString(existingItem?.estimatedLowCents));
  const [highText, setHighText] = useState<string>(() => centsToInputString(existingItem?.estimatedHighCents));
  const [quickText, setQuickText] = useState<string>(() => centsToInputString(existingItem?.quickSaleCents));
  const [askText, setAskText] = useState<string>(() => centsToInputString(existingItem?.recommendedAskCents));
  const [shipText, setShipText] = useState<string>(() =>
    centsToInputString(existingItem?.shippingAssumptionCents ?? draft.shippingAssumptionCents),
  );
  const [targetProfitText, setTargetProfitText] = useState<string>(() =>
    centsToInputString(existingItem?.targetProfitCents ?? draft.targetProfitCents),
  );

  const [typedClue, setTypedClue] = useState('');
  const [uploadLabel, setUploadLabel] = useState<PhotoLabel>('front');
  const [uploadAsReference, setUploadAsReference] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [identifying, setIdentifying] = useState(false);
  const [searchingComps, setSearchingComps] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [lastFailedAction, setLastFailedAction] = useState<'identify' | 'comps' | null>(null);
  const [saving, setSaving] = useState(false);
  const [listingBusy, setListingBusy] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  // Manual comp entry form
  const [showAddComp, setShowAddComp] = useState(false);
  const [newCompTitle, setNewCompTitle] = useState('');
  const [newCompUrl, setNewCompUrl] = useState('');
  const [newCompPrice, setNewCompPrice] = useState('');
  const [newCompType, setNewCompType] = useState<CompPriceType>('verified_sold');
  const [newCompCondition, setNewCompCondition] = useState('');
  const [newCompDate, setNewCompDate] = useState('');

  const [localResearch, setLocalResearch] = useState<ResearchRecord | null>(
    () => (itemId && researchMap[itemId] ? researchMap[itemId] : null),
  );
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [manualModeActive, setManualModeActive] = useState(manualStart);
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhotoPreview[]>([]);
  const [localPreviewMap, setLocalPreviewMap] = useState<Record<string, string>>({});
  const [removingPhotoIds, setRemovingPhotoIds] = useState<Record<string, boolean>>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const itemNameInputRef = useRef<HTMLInputElement | null>(null);
  const cancelledPendingIdsRef = useRef<Set<string>>(new Set());
  const createdObjectUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      for (const url of createdObjectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      createdObjectUrlsRef.current.clear();
    };
  }, []);

  // Sync if user navigates to a different itemId
  useEffect(() => {
    if (itemId) {
      const found = items.find((i) => i.id === itemId);
      if (found) {
        setDraft(found);
        setCostText(found.unitCostCents === null ? '' : centsToInputString(found.unitCostCents));
        setLowText(centsToInputString(found.estimatedLowCents));
        setHighText(centsToInputString(found.estimatedHighCents));
        setQuickText(centsToInputString(found.quickSaleCents));
        setAskText(centsToInputString(found.recommendedAskCents));
        setShipText(centsToInputString(found.shippingAssumptionCents));
        setTargetProfitText(centsToInputString(found.targetProfitCents));
        setLocalResearch(researchMap[itemId] ?? null);
      }
    }
  }, [itemId]);

  // Keep research record updated from Firestore snapshots
  useEffect(() => {
    if (researchMap[draft.id]) {
      setLocalResearch(researchMap[draft.id]);
    }
  }, [draft.id, researchMap]);

  const itemPhotos = getItemPhotos(draft.id).filter((p) => !removingPhotoIds[p.id]);
  const savedPhotoIdSet = useMemo(() => new Set(itemPhotos.map((p) => p.id)), [itemPhotos]);
  const actualPhotos = itemPhotos.filter((p) => !p.isReference);
  const referencePhotos = itemPhotos.filter((p) => p.isReference);
  const visiblePendingPhotos = pendingPhotos.filter(
    (p) => !p.uploadedPhotoId || !savedPhotoIdSet.has(p.uploadedPhotoId),
  );
  const pendingActualPhotos = visiblePendingPhotos.filter((p) => !p.isReference);
  const pendingReferencePhotos = visiblePendingPhotos.filter((p) => p.isReference);

  // Prune completed pending previews once Firestore snapshot delivers the persisted photo
  useEffect(() => {
    setPendingPhotos((prev) => {
      const next = prev.filter((p) => !p.uploadedPhotoId || !savedPhotoIdSet.has(p.uploadedPhotoId));
      return next.length === prev.length ? prev : next;
    });
  }, [savedPhotoIdSet]);

  const currentItemSnapshot = useMemo<InventoryItem>(() => {
    const unitCostCents = parseDollarsToCents(costText);
    const estimatedLowCents = parseDollarsToCents(lowText);
    const estimatedHighCents = parseDollarsToCents(highText);
    const quickSaleCents = parseDollarsToCents(quickText);
    const recommendedAskCents = parseDollarsToCents(askText);
    const shippingAssumptionCents = parseDollarsToCents(shipText) ?? 0;
    const targetProfitCents = parseDollarsToCents(targetProfitText) ?? 0;

    return {
      ...draft,
      unitCostCents,
      estimatedLowCents,
      estimatedHighCents,
      quickSaleCents,
      recommendedAskCents,
      shippingAssumptionCents,
      targetProfitCents,
      photoCount: itemPhotos.length,
      coverPhotoId: draft.coverPhotoId ?? actualPhotos[0]?.id ?? null,
    };
  }, [draft, costText, lowText, highText, quickText, askText, shipText, targetProfitText, itemPhotos.length, actualPhotos]);

  const buyMath = useMemo(
    () =>
      computeBuyDecision({
        unitCostCents: currentItemSnapshot.unitCostCents,
        quickSaleCents: currentItemSnapshot.quickSaleCents,
        estimatedLowCents: currentItemSnapshot.estimatedLowCents,
        recommendedAskCents: currentItemSnapshot.recommendedAskCents,
        feePercent: currentItemSnapshot.feePercent,
        shippingAssumptionCents: currentItemSnapshot.shippingAssumptionCents,
        targetProfitCents: currentItemSnapshot.targetProfitCents,
        fulfillmentMode: currentItemSnapshot.fulfillmentMode,
      }),
    [currentItemSnapshot],
  );

  const uploadPhotoFiles = async (files: File[]) => {
    const imageFiles = files.filter((f) => f.type.startsWith('image/')).slice(0, 6);
    if (imageFiles.length === 0) {
      setPhotoError('Please choose image files (JPEG, PNG, WebP, or GIF).');
      return;
    }

    setPhotoError(null);
    const chosenLabel: PhotoLabel = uploadAsReference ? 'reference' : uploadLabel;
    const isRef = uploadAsReference;

    // Immediately create local thumbnail previews so the user sees every selected/captured photo right away
    const batch = imageFiles.map((file) => {
      const previewUrl = URL.createObjectURL(file);
      createdObjectUrlsRef.current.add(previewUrl);
      return {
        file,
        preview: {
          tempId: createStableId('tmp_ph'),
          previewUrl,
          fileName: file.name || 'photo.jpg',
          label: chosenLabel,
          isReference: isRef,
          status: 'uploading' as const,
        },
      };
    });

    setPendingPhotos((prev) => [...prev, ...batch.map((b) => b.preview)]);
    setUploadingPhoto(true);

    try {
      let runningItem = {
        ...currentItemSnapshot,
        name: currentItemSnapshot.name.trim() || 'Untitled Find',
      };

      for (const entry of batch) {
        if (cancelledPendingIdsRef.current.has(entry.preview.tempId)) {
          continue;
        }
        try {
          const ref = await uploadItemPhoto(runningItem, entry.file, chosenLabel, isRef);

          // If user removed this thumbnail while it was still uploading, clean up immediately
          if (cancelledPendingIdsRef.current.has(entry.preview.tempId)) {
            cancelledPendingIdsRef.current.delete(entry.preview.tempId);
            void removePhoto(runningItem.id, ref.id);
            continue;
          }

          setLocalPreviewMap((prev) => ({ ...prev, [ref.id]: entry.preview.previewUrl }));
          setPendingPhotos((prev) =>
            prev.map((p) =>
              p.tempId === entry.preview.tempId ? { ...p, status: 'saved', uploadedPhotoId: ref.id } : p,
            ),
          );

          runningItem = {
            ...runningItem,
            coverPhotoId: runningItem.coverPhotoId ?? (ref.isReference ? null : ref.id),
            photoCount: runningItem.photoCount + 1,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Photo upload failed.';
          setPhotoError(msg);
          setPendingPhotos((prev) =>
            prev.map((p) =>
              p.tempId === entry.preview.tempId ? { ...p, status: 'error', errorMessage: msg } : p,
            ),
          );
        }
      }
      setDraft(runningItem);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemovePendingPhoto = (pending: PendingPhotoPreview) => {
    cancelledPendingIdsRef.current.add(pending.tempId);
    setPendingPhotos((prev) => prev.filter((p) => p.tempId !== pending.tempId));
    if (pending.uploadedPhotoId) {
      void handleRemoveSavedPhoto(pending.uploadedPhotoId);
      return;
    }
    if (createdObjectUrlsRef.current.has(pending.previewUrl)) {
      URL.revokeObjectURL(pending.previewUrl);
      createdObjectUrlsRef.current.delete(pending.previewUrl);
    }
  };

  const handleRemoveSavedPhoto = async (photoId: string) => {
    setRemovingPhotoIds((prev) => ({ ...prev, [photoId]: true }));
    try {
      await removePhoto(draft.id, photoId);
      setDraft((prev) => {
        const nextRemaining = actualPhotos.filter((p) => p.id !== photoId);
        return {
          ...prev,
          coverPhotoId: prev.coverPhotoId === photoId ? (nextRemaining[0]?.id ?? null) : prev.coverPhotoId,
          photoCount: Math.max(0, prev.photoCount - 1),
        };
      });
      setLocalPreviewMap((prev) => {
        const url = prev[photoId];
        if (url && createdObjectUrlsRef.current.has(url)) {
          URL.revokeObjectURL(url);
          createdObjectUrlsRef.current.delete(url);
        }
        const next = { ...prev };
        delete next[photoId];
        return next;
      });
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Could not remove photo.');
      setRemovingPhotoIds((prev) => {
        const next = { ...prev };
        delete next[photoId];
        return next;
      });
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    await uploadPhotoFiles(files);
  };

  const handleDropPhotos = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFiles(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) {
      void uploadPhotoFiles(files);
    }
  };

  const focusManualEntry = () => {
    setManualModeActive(true);
    setResearchError(null);
    window.requestAnimationFrame(() => {
      itemNameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      itemNameInputRef.current?.focus();
    });
  };

  const handleSaveDraft = async (): Promise<InventoryItem> => {
    setSaving(true);
    setSaveFeedback(null);
    try {
      const toSave: InventoryItem = {
        ...currentItemSnapshot,
        name: currentItemSnapshot.name.trim() || typedClue.trim().slice(0, 120) || 'Untitled Find',
      };
      await saveItem(toSave);
      setDraft(toSave);
      setSaveFeedback('Saved');
      window.setTimeout(() => setSaveFeedback(null), 2200);
      return toSave;
    } finally {
      setSaving(false);
    }
  };

  const handleIdentify = async (autoFindComps = false) => {
    setResearchError(null);
    setLastFailedAction(null);
    if (isDemoMode) {
      setResearchError('Live Gemini identification requires signing in with Google. You can edit all fields manually in Demo Mode.');
      return;
    }
    if (!user) {
      setResearchError('Sign in with Google to run photo identification.');
      return;
    }
    if (actualPhotos.length === 0 && !typedClue.trim() && !draft.name.trim()) {
      setResearchError('Add at least one photo or type a brief clue about the item first.');
      return;
    }

    setIdentifying(true);
    let identifiedItem: InventoryItem | null = null;
    let identifiedResearch: ResearchRecord | null = null;
    let needsDisambiguation = false;

    try {
      const saved = await handleSaveDraft();
      const result = await identifyItemApi({
        photoIds: actualPhotos.map((p) => p.id),
        userDescription: [typedClue, saved.name !== 'Untitled Find' ? saved.name : '', saved.brand, saved.model]
          .filter(Boolean)
          .join(' — '),
        conditionNotes: saved.conditionNotes,
        cityZip: saved.cityZip,
        fulfillmentMode: saved.fulfillmentMode,
      });

      const nextCondition = (
        ['new', 'like_new', 'good', 'fair', 'parts', 'unknown'].includes(result.suggestedCondition)
          ? result.suggestedCondition
          : saved.condition
      ) as ItemCondition;

      const updatedItem: InventoryItem = {
        ...saved,
        name: result.suggestedName || saved.name,
        category: result.suggestedCategory || saved.category,
        brand: result.suggestedBrand || saved.brand,
        model: result.suggestedModel || saved.model,
        condition: nextCondition,
        conditionNotes: saved.conditionNotes || result.visibleConditionDetails,
      };
      await saveItem(updatedItem);
      setDraft(updatedItem);
      identifiedItem = updatedItem;

      const safeCandidates = Array.isArray(result.candidates) ? result.candidates : [];
      const safeQuestion = typeof result.distinguishingQuestion === 'string' ? result.distinguishingQuestion : '';
      const existingComps = Array.isArray(localResearch?.comps) ? localResearch.comps : [];
      const existingSources = Array.isArray(localResearch?.searchSources) ? localResearch.searchSources : [];

      const nextResearch: ResearchRecord = {
        id: saved.id,
        ownerUid: user.uid,
        itemId: saved.id,
        status: 'identified',
        suggestedName: result.suggestedName || '',
        suggestedCategory: result.suggestedCategory || '',
        suggestedBrand: result.suggestedBrand || '',
        suggestedModel: result.suggestedModel || '',
        suggestedCondition: result.suggestedCondition || '',
        visibleConditionDetails: result.visibleConditionDetails || '',
        candidates: safeCandidates,
        distinguishingQuestion: safeQuestion,
        comps: existingComps,
        rangeLowCents: localResearch?.rangeLowCents ?? null,
        rangeHighCents: localResearch?.rangeHighCents ?? null,
        quickSaleCents: localResearch?.quickSaleCents ?? null,
        recommendedAskCents: localResearch?.recommendedAskCents ?? null,
        biggestRangeFactor: localResearch?.biggestRangeFactor ?? '',
        sparseReason: localResearch?.sparseReason ?? '',
        searchSources: existingSources,
      };
      await saveResearch(nextResearch);
      setLocalResearch(nextResearch);
      identifiedResearch = nextResearch;
      needsDisambiguation = safeCandidates.length > 0 || Boolean(safeQuestion.trim());
    } catch (err) {
      setLastFailedAction('identify');
      setResearchError(err instanceof Error ? err.message : 'Identification failed. Your item is preserved—retry or enter details manually.');
    } finally {
      setIdentifying(false);
    }

    if (autoFindComps && identifiedItem && !needsDisambiguation && (identifiedItem.name.trim() || identifiedItem.model.trim())) {
      await handleFindComps(identifiedItem, identifiedResearch ?? undefined);
    }
  };

  const handleFindComps = async (overrideItem?: InventoryItem, overrideResearch?: ResearchRecord) => {
    setResearchError(null);
    setLastFailedAction(null);
    if (isDemoMode) {
      setResearchError('Live Google Search comp lookup requires signing in with Google. You can add manual comps or edit prices directly in Demo Mode.');
      return;
    }
    if (!user) {
      setResearchError('Sign in with Google to search live comparable listings.');
      return;
    }
    const target = overrideItem ?? currentItemSnapshot;
    const baseResearch = overrideResearch ?? localResearch;

    if (!target.name.trim() && !target.model.trim()) {
      setResearchError('Enter an item name or model first so we know what to search.');
      return;
    }

    setSearchingComps(true);
    try {
      const saved = overrideItem ? overrideItem : await handleSaveDraft();
      const result = await researchCompsApi({
        name: saved.name,
        brand: saved.brand,
        model: saved.model,
        category: saved.category,
        condition: saved.condition,
        conditionNotes: saved.conditionNotes,
        cityZip: saved.cityZip,
        fulfillmentMode: saved.fulfillmentMode,
      });

      const baseComps = Array.isArray(baseResearch?.comps) ? baseResearch.comps : [];
      const fetchedComps = Array.isArray(result.comps) ? result.comps : [];
      const manualComps = baseComps.filter((c) => c.isManual);
      const mergedComps = [...manualComps, ...fetchedComps].slice(0, 30);

      const updatedItem: InventoryItem = {
        ...saved,
        estimatedLowCents: result.rangeLowCents,
        estimatedHighCents: result.rangeHighCents,
        quickSaleCents: result.quickSaleCents,
        recommendedAskCents: result.recommendedAskCents,
      };
      await saveItem(updatedItem);
      setDraft(updatedItem);
      setLowText(centsToInputString(result.rangeLowCents));
      setHighText(centsToInputString(result.rangeHighCents));
      setQuickText(centsToInputString(result.quickSaleCents));
      setAskText(centsToInputString(result.recommendedAskCents));

      const nextResearch: ResearchRecord = {
        id: saved.id,
        ownerUid: user.uid,
        itemId: saved.id,
        status: result.status,
        suggestedName: baseResearch?.suggestedName ?? saved.name,
        suggestedCategory: baseResearch?.suggestedCategory ?? saved.category,
        suggestedBrand: baseResearch?.suggestedBrand ?? saved.brand,
        suggestedModel: baseResearch?.suggestedModel ?? saved.model,
        suggestedCondition: baseResearch?.suggestedCondition ?? saved.condition,
        visibleConditionDetails: baseResearch?.visibleConditionDetails ?? saved.conditionNotes,
        candidates: Array.isArray(baseResearch?.candidates) ? baseResearch.candidates : [],
        distinguishingQuestion: typeof baseResearch?.distinguishingQuestion === 'string' ? baseResearch.distinguishingQuestion : '',
        comps: mergedComps,
        rangeLowCents: result.rangeLowCents,
        rangeHighCents: result.rangeHighCents,
        quickSaleCents: result.quickSaleCents,
        recommendedAskCents: result.recommendedAskCents,
        biggestRangeFactor: result.biggestRangeFactor || '',
        sparseReason: result.sparseReason || '',
        searchSources: Array.isArray(result.searchSources) ? result.searchSources : [],
      };
      await saveResearch(nextResearch);
      setLocalResearch(nextResearch);
    } catch (err) {
      setLastFailedAction('comps');
      setResearchError(err instanceof Error ? err.message : 'Comparable search failed. Retry or enter prices manually.');
    } finally {
      setSearchingComps(false);
    }
  };

  const handleAddManualComp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompTitle.trim()) return;

    const saved = await handleSaveDraft();
    const safeUrl = sanitizeExternalUrl(newCompUrl);
    const priceCents = newCompType === 'unknown_accepted_offer' ? null : parseDollarsToCents(newCompPrice);

    let sourceName = 'Manual comp';
    if (safeUrl) {
      try {
        sourceName = new URL(safeUrl).hostname.replace(/^www\./, '');
      } catch {
        sourceName = 'Manual comp';
      }
    }

    const entry: CompEntry = {
      id: createStableId('cmp'),
      title: newCompTitle.trim().slice(0, 180),
      url: safeUrl,
      sourceName,
      priceCents,
      currency: 'USD',
      priceType: newCompType,
      condition: newCompCondition.trim().slice(0, 60),
      observedDate: newCompDate.trim().slice(0, 40),
      isManual: true,
    };

    const existingComps = Array.isArray(localResearch?.comps) ? localResearch.comps : [];
    const nextComps = [entry, ...existingComps].slice(0, 30);
    const nextResearch: ResearchRecord = {
      id: saved.id,
      ownerUid: user?.uid || 'demo_seller',
      itemId: saved.id,
      status: nextComps.length > 0 ? 'researched' : localResearch?.status ?? 'idle',
      suggestedName: localResearch?.suggestedName ?? saved.name,
      suggestedCategory: localResearch?.suggestedCategory ?? saved.category,
      suggestedBrand: localResearch?.suggestedBrand ?? saved.brand,
      suggestedModel: localResearch?.suggestedModel ?? saved.model,
      suggestedCondition: localResearch?.suggestedCondition ?? saved.condition,
      visibleConditionDetails: localResearch?.visibleConditionDetails ?? saved.conditionNotes,
      candidates: Array.isArray(localResearch?.candidates) ? localResearch.candidates : [],
      distinguishingQuestion: typeof localResearch?.distinguishingQuestion === 'string' ? localResearch.distinguishingQuestion : '',
      comps: nextComps,
      rangeLowCents: saved.estimatedLowCents,
      rangeHighCents: saved.estimatedHighCents,
      quickSaleCents: saved.quickSaleCents,
      recommendedAskCents: saved.recommendedAskCents,
      biggestRangeFactor: localResearch?.biggestRangeFactor ?? '',
      sparseReason: localResearch?.sparseReason ?? '',
      searchSources: Array.isArray(localResearch?.searchSources) ? localResearch.searchSources : [],
    };
    await saveResearch(nextResearch);
    setLocalResearch(nextResearch);

    setNewCompTitle('');
    setNewCompUrl('');
    setNewCompPrice('');
    setNewCompCondition('');
    setNewCompDate('');
    setShowAddComp(false);
  };

  const handleRemoveComp = async (compId: string) => {
    if (!localResearch) return;
    const currentComps = Array.isArray(localResearch.comps) ? localResearch.comps : [];
    const nextResearch: ResearchRecord = {
      ...localResearch,
      candidates: Array.isArray(localResearch.candidates) ? localResearch.candidates : [],
      searchSources: Array.isArray(localResearch.searchSources) ? localResearch.searchSources : [],
      comps: currentComps.filter((c) => c.id !== compId),
    };
    await saveResearch(nextResearch);
    setLocalResearch(nextResearch);
  };

  const handleListIt = async () => {
    if (listingBusy) return;
    setListingBusy(true);
    try {
      const toList: InventoryItem = {
        ...currentItemSnapshot,
        name: currentItemSnapshot.name.trim() || typedClue.trim().slice(0, 120) || 'Untitled Find',
      };
      await openOrCreateListingsForItem(toList);
      onOpenListIt(toList);
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : 'Could not open listings.');
    } finally {
      setListingBusy(false);
    }
  };

  const priceTypeLabel = (type: CompPriceType) => {
    if (type === 'verified_sold') return 'Verified sold';
    if (type === 'asking_price') return 'Asking price';
    return 'Hidden accepted offer (price unknown)';
  };

  const researchCandidates = useMemo(
    () => (Array.isArray(localResearch?.candidates) ? localResearch.candidates : []),
    [localResearch?.candidates],
  );
  const researchComps = useMemo(
    () => (Array.isArray(localResearch?.comps) ? localResearch.comps : []),
    [localResearch?.comps],
  );
  const researchSources = useMemo(
    () => (Array.isArray(localResearch?.searchSources) ? localResearch.searchSources : []),
    [localResearch?.searchSources],
  );
  const distinguishingQuestion =
    typeof localResearch?.distinguishingQuestion === 'string' ? localResearch.distinguishingQuestion : '';

  const compCounts = useMemo(() => {
    return {
      verifiedSold: researchComps.filter((c) => c.priceType === 'verified_sold').length,
      askingPrice: researchComps.filter((c) => c.priceType === 'asking_price').length,
      hiddenOffer: researchComps.filter((c) => c.priceType === 'unknown_accepted_offer').length,
    };
  }, [researchComps]);

  return (
    <div className="space-y-6 pb-28 sm:pb-10">
      {/* Top navigation back & status */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-medium text-[#645269] hover:text-[#231426] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <div className="flex items-center gap-2">
          {saveFeedback && <span className="text-xs font-medium text-[#197A4B]">{saveFeedback}</span>}
          <button
            type="button"
            onClick={() => void handleSaveDraft()}
            disabled={saving}
            className="min-h-[44px] px-3.5 rounded-xl border border-[#E5DDD2] bg-white hover:bg-[#F3EDE3] text-xs font-semibold text-[#231426] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving…' : 'Save'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleListIt()}
            disabled={listingBusy}
            className="hidden sm:inline-flex min-h-[44px] px-4 rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] text-white text-xs font-semibold items-center gap-1.5 cursor-pointer"
          >
            <Tag className="w-3.5 h-3.5" />
            <span>{listingBusy ? 'Preparing…' : 'List it'}</span>
          </button>
        </div>
      </div>

      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#231426]">
          {manualStart && !existingItem ? 'Add item manually' : 'How much?'}
        </h1>
        <p className="text-sm text-[#645269]">
          Snap front, label, and flaw photos, confirm the model, check real comps, and see your max buy price.
        </p>
      </div>

      {/* Main 2-column responsive layout on desktop, stacked thumb-first on mobile */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Photos + Identification + Details */}
        <div className="lg:col-span-7 space-y-6">
          {/* 1. Photo Upload Zone — easy to reach right at the top on phone width */}
          <section className="bg-white border border-[#E5DDD2] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#231426]">Photos</h2>
              <span className="text-xs text-[#645269]">
                {actualPhotos.length + pendingActualPhotos.length} item photo
                {actualPhotos.length + pendingActualPhotos.length === 1 ? '' : 's'}
                {referencePhotos.length + pendingReferencePhotos.length > 0
                  ? ` · ${referencePhotos.length + pendingReferencePhotos.length} reference`
                  : ''}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(['front', 'label', 'flaw', 'detail'] as PhotoLabel[]).map((lbl) => (
                <button
                  key={lbl}
                  type="button"
                  onClick={() => {
                    setUploadLabel(lbl);
                    setUploadAsReference(false);
                  }}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    !uploadAsReference && uploadLabel === lbl
                      ? 'bg-[#231426] text-white'
                      : 'bg-[#FAF7F2] text-[#645269] hover:text-[#231426]'
                  }`}
                >
                  {PHOTO_LABEL_NAMES[lbl]}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setUploadAsReference(true)}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  uploadAsReference
                    ? 'bg-[#C84B17] text-white'
                    : 'bg-[#FAF7F2] text-[#645269] hover:text-[#231426]'
                }`}
              >
                Reference / stock photo
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handlePhotoUpload}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handlePhotoUpload}
              className="hidden"
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFiles(true);
              }}
              onDragLeave={() => setIsDraggingFiles(false)}
              onDrop={handleDropPhotos}
              className={`rounded-xl border-2 border-dashed p-3.5 transition-colors space-y-3 ${
                isDraggingFiles
                  ? 'border-[#4F52FF] bg-[#F5F2FF]'
                  : 'border-[#CFC3B4] bg-[#FAF7F2]'
              }`}
            >
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="flex-1 min-h-[48px] rounded-xl bg-white hover:bg-[#F3EDE3] border border-[#E5DDD2] px-4 py-2.5 flex items-center justify-center gap-2 text-sm font-semibold text-[#231426] transition-colors cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-[#4F52FF] shrink-0" />
                  <span>Take photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 min-h-[48px] rounded-xl bg-white hover:bg-[#F3EDE3] border border-[#E5DDD2] px-4 py-2.5 flex items-center justify-center gap-2 text-sm font-semibold text-[#231426] transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4 text-[#C84B17] shrink-0" />
                  <span>
                    {isDraggingFiles
                      ? 'Drop photos here'
                      : uploadAsReference
                        ? 'Choose reference photo'
                        : `Choose ${PHOTO_LABEL_NAMES[uploadLabel].toLowerCase()}`}
                  </span>
                </button>
              </div>

              {uploadingPhoto && (
                <p className="text-xs text-[#4F52FF] font-medium flex items-center justify-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving photo privately — preview ready below</span>
                </p>
              )}

              {(actualPhotos.length > 0 || pendingActualPhotos.length > 0) && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs text-[#645269]">
                    <span>Selected item photos — tap × to remove any wrong shot</span>
                  </div>
                  <div
                    role="list"
                    aria-label="Selected item photo previews"
                    className="grid grid-cols-3 sm:grid-cols-4 gap-2.5"
                  >
                    <AnimatePresence initial={false}>
                      {actualPhotos.map((p) => (
                        <motion.div
                          key={p.id}
                          role="listitem"
                          initial={{ opacity: 0, scale: 0.94 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.9 }}
                          transition={{ duration: 0.16 }}
                          className="relative aspect-square rounded-xl overflow-hidden border border-[#E5DDD2] bg-[#F3EDE3]"
                        >
                          <AuthPhoto
                            photo={p}
                            previewSrc={localPreviewMap[p.id] ?? null}
                            alt={p.originalName}
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => void handleRemoveSavedPhoto(p.id)}
                            aria-label={`Remove ${p.originalName}`}
                            title="Remove photo"
                            className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-[#231426]/85 hover:bg-[#B42318] text-white flex items-center justify-center shadow-sm transition-colors cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-2 py-1.5 pointer-events-none">
                            <span className="text-[11px] font-medium text-white truncate block">
                              {p.isCover ? 'Cover' : PHOTO_LABEL_NAMES[p.label]}
                            </span>
                          </div>
                        </motion.div>
                      ))}

                      {pendingActualPhotos.map((p) => (
                        <motion.div
                          key={p.tempId}
                          role="listitem"
                          initial={{ opacity: 0, scale: 0.94 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.9 }}
                          transition={{ duration: 0.16 }}
                          className={`relative aspect-square rounded-xl overflow-hidden border bg-[#F3EDE3] ${
                            p.status === 'error' ? 'border-[#B42318]' : 'border-[#4F52FF]'
                          }`}
                        >
                          <img
                            src={p.previewUrl}
                            alt={p.fileName}
                            className={`w-full h-full object-cover ${p.status === 'uploading' ? 'opacity-85' : 'opacity-70'}`}
                          />
                          <button
                            type="button"
                            onClick={() => handleRemovePendingPhoto(p)}
                            aria-label={`Remove ${p.fileName}`}
                            title="Remove photo"
                            className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-[#231426]/85 hover:bg-[#B42318] text-white flex items-center justify-center shadow-sm transition-colors cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-2 py-1.5 flex items-center gap-1 pointer-events-none">
                            {p.status === 'uploading' ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin text-white shrink-0" />
                                <span className="text-[11px] font-medium text-white truncate">Saving…</span>
                              </>
                            ) : p.status === 'saved' ? (
                              <span className="text-[11px] font-medium text-white truncate">
                                {PHOTO_LABEL_NAMES[p.label]}
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold text-[#FFD6D2] truncate">Failed</span>
                            )}
                          </div>
                        </motion.div>
                      ))}
                    </AnimatePresence>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="aspect-square rounded-xl border border-dashed border-[#CFC3B4] hover:border-[#4F52FF] bg-white hover:bg-[#F5F2FF] flex flex-col items-center justify-center gap-1 text-[#645269] hover:text-[#4F52FF] transition-colors cursor-pointer"
                      aria-label="Add another photo"
                    >
                      <Plus className="w-5 h-5" />
                      <span className="text-[11px] font-semibold">Add</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {photoError && <p className="text-xs text-[#B42318]">{photoError}</p>}

            {(referencePhotos.length > 0 || pendingReferencePhotos.length > 0) && (
              <div className="pt-3 border-t border-[#E5DDD2] space-y-2">
                <p className="text-xs font-semibold text-[#C84B17]">
                  Reference / stock photos (kept separate from actual item photos)
                </p>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                  {referencePhotos.map((p) => (
                    <div
                      key={p.id}
                      className="relative aspect-square rounded-xl overflow-hidden border border-[#E6B8A2] bg-[#F3EDE3]"
                    >
                      <AuthPhoto
                        photo={p}
                        previewSrc={localPreviewMap[p.id] ?? null}
                        alt={p.originalName}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => void handleRemoveSavedPhoto(p.id)}
                        aria-label={`Remove reference photo ${p.originalName}`}
                        title="Remove reference photo"
                        className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-[#231426]/85 hover:bg-[#B42318] text-white flex items-center justify-center shadow-sm transition-colors cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                      <div className="absolute inset-x-0 bottom-0 bg-[#231426]/80 px-2 py-1 pointer-events-none">
                        <span className="text-[10px] font-semibold text-[#FAF7F2]">Reference only</span>
                      </div>
                    </div>
                  ))}
                  {pendingReferencePhotos.map((p) => (
                    <div
                      key={p.tempId}
                      className="relative aspect-square rounded-xl overflow-hidden border border-[#E6B8A2] bg-[#F3EDE3]"
                    >
                      <img src={p.previewUrl} alt={p.fileName} className="w-full h-full object-cover opacity-85" />
                      <button
                        type="button"
                        onClick={() => handleRemovePendingPhoto(p)}
                        aria-label={`Remove reference photo ${p.fileName}`}
                        title="Remove reference photo"
                        className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-[#231426]/85 hover:bg-[#B42318] text-white flex items-center justify-center shadow-sm transition-colors cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                      <div className="absolute inset-x-0 bottom-0 bg-[#231426]/80 px-2 py-1 flex items-center gap-1 pointer-events-none">
                        {p.status === 'uploading' && <Loader2 className="w-3 h-3 animate-spin text-white" />}
                        <span className="text-[10px] font-semibold text-[#FAF7F2]">
                          {p.status === 'uploading' ? 'Saving…' : p.status === 'saved' ? 'Reference only' : 'Failed'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Quick text clue when photos are unavailable + Identify CTA */}
            <div className="pt-2 border-t border-[#F0E9DF] space-y-3">
              <div>
                <label htmlFor="typed-clue" className="block text-xs font-medium text-[#645269] mb-1">
                  Typed clue (optional — helpful if no photos or tag is faint)
                </label>
                <input
                  id="typed-clue"
                  type="text"
                  value={typedClue}
                  onChange={(e) => setTypedClue(e.target.value)}
                  placeholder="e.g. Silver Sony Walkman WM-D6C, battery door intact"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3.5 text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleIdentify(false)}
                  disabled={identifying || searchingComps}
                  className="flex-1 min-h-[48px] rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] disabled:opacity-60 text-white font-semibold text-sm px-4 flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {identifying ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Identifying…</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>Identify item</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void handleFindComps()}
                  disabled={searchingComps || identifying}
                  className="flex-1 min-h-[48px] rounded-xl bg-[#231426] hover:bg-[#38213D] disabled:opacity-60 text-white font-semibold text-sm px-4 flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {searchingComps ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Checking comps…</span>
                    </>
                  ) : (
                    <>
                      <Search className="w-4 h-4" />
                      <span>Find comps</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs text-[#645269]">
                <span>No photos or prefer typing?</span>
                <button
                  type="button"
                  onClick={focusManualEntry}
                  className="font-semibold text-[#4F52FF] hover:underline cursor-pointer"
                >
                  Enter details manually
                </button>
              </div>

              {researchError && (
                <div className="rounded-xl border border-[#F3C5C0] bg-[#FFF7F6] p-3.5 space-y-2.5">
                  <p className="text-xs text-[#B42318] font-medium">{researchError}</p>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        void (lastFailedAction === 'comps'
                          ? handleFindComps()
                          : lastFailedAction === 'identify'
                            ? handleIdentify(false)
                            : actualPhotos.length > 0
                              ? handleIdentify(false)
                              : handleFindComps())
                      }
                      className="min-h-[34px] px-3 rounded-lg bg-white border border-[#F3C5C0] text-xs font-semibold text-[#4F52FF] hover:bg-[#FAF7F2] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{lastFailedAction === 'comps' ? 'Retry comp search' : 'Retry AI lookup'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={focusManualEntry}
                      className="min-h-[34px] px-3 rounded-lg bg-[#231426] text-xs font-semibold text-white hover:bg-[#38213D] cursor-pointer"
                    >
                      Continue with manual entry
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Disambiguation candidates if multiple models look similar */}
          {(researchCandidates.length > 0 || Boolean(distinguishingQuestion)) && (
            <section className="bg-[#FAF3EB] border border-[#E8D5C4] rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="space-y-1">
                <h2 className="font-display text-base font-bold text-[#231426]">
                  Check which model you have
                </h2>
                {distinguishingQuestion && (
                  <p className="text-sm text-[#231426]">{distinguishingQuestion}</p>
                )}
              </div>

              {researchCandidates.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {researchCandidates.map((cand, idx) => (
                    <button
                      key={`${cand.modelName}-${idx}`}
                      type="button"
                      onClick={() => {
                        setDraft((prev) => ({
                          ...prev,
                          brand: cand.brand || prev.brand,
                          model: cand.modelName,
                          name: [cand.brand, cand.modelName].filter(Boolean).join(' '),
                        }));
                      }}
                      className="text-left p-3 rounded-xl bg-white border border-[#E5DDD2] hover:border-[#4F52FF] transition-colors cursor-pointer"
                    >
                      <p className="text-sm font-semibold text-[#231426]">
                        {cand.brand ? `${cand.brand} ` : ''}
                        {cand.modelName}
                      </p>
                      <p className="text-xs text-[#645269] mt-0.5">{cand.distinguishingDetail}</p>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 2. Editable Item Details (also serves as manual fallback form) */}
          <section
            className={`bg-white border rounded-2xl p-4 sm:p-5 space-y-4 transition-colors ${
              manualModeActive ? 'border-[#4F52FF]' : 'border-[#E5DDD2]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#231426]">Item details</h2>
              {manualModeActive && (
                <span className="text-xs font-medium text-[#4F52FF]">
                  Manual entry active — edit any field or price directly
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label htmlFor="item-name" className="block text-xs font-medium text-[#645269] mb-1">
                  Item name
                </label>
                <input
                  ref={itemNameInputRef}
                  id="item-name"
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Technics SL-1200MK2 Direct-Drive Turntable"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3.5 text-sm font-medium text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor="item-brand" className="block text-xs font-medium text-[#645269] mb-1">
                  Brand
                </label>
                <input
                  id="item-brand"
                  type="text"
                  value={draft.brand}
                  onChange={(e) => setDraft((p) => ({ ...p, brand: e.target.value }))}
                  placeholder="Brand or maker"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3.5 text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor="item-model" className="block text-xs font-medium text-[#645269] mb-1">
                  Model
                </label>
                <input
                  id="item-model"
                  type="text"
                  value={draft.model}
                  onChange={(e) => setDraft((p) => ({ ...p, model: e.target.value }))}
                  placeholder="Model number or line"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3.5 text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor="item-category" className="block text-xs font-medium text-[#645269] mb-1">
                  Category
                </label>
                <select
                  id="item-category"
                  value={draft.category}
                  onChange={(e) => setDraft((p) => ({ ...p, category: e.target.value }))}
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                >
                  {ITEM_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="item-condition" className="block text-xs font-medium text-[#645269] mb-1">
                  Condition
                </label>
                <select
                  id="item-condition"
                  value={draft.condition}
                  onChange={(e) => setDraft((p) => ({ ...p, condition: e.target.value as ItemCondition }))}
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                >
                  {(Object.keys(CONDITION_LABELS) as ItemCondition[]).map((c) => (
                    <option key={c} value={c}>
                      {CONDITION_LABELS[c]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="item-condition-notes" className="block text-xs font-medium text-[#645269] mb-1">
                  Condition notes & visible flaws
                </label>
                <textarea
                  id="item-condition-notes"
                  rows={2}
                  value={draft.conditionNotes}
                  onChange={(e) => setDraft((p) => ({ ...p, conditionNotes: e.target.value }))}
                  placeholder="Scuffs, missing covers, zipper function, odors, tested working?"
                  className="w-full rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] p-3 text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor="item-cost" className="block text-xs font-medium text-[#645269] mb-1">
                  Purchase price ($ — leave blank if unknown, 0 if free)
                </label>
                <input
                  id="item-cost"
                  type="text"
                  inputMode="decimal"
                  value={costText}
                  onChange={(e) => setCostText(e.target.value)}
                  placeholder="Blank = unknown, 0 = free"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3.5 tabular-money text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor="item-qty" className="block text-xs font-medium text-[#645269] mb-1">
                  Quantity in stock
                </label>
                <input
                  id="item-qty"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={99999}
                  value={draft.quantity}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, quantity: Math.max(0, parseInt(e.target.value || '0', 10) || 0) }))
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3.5 tabular-money text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor="item-city" className="block text-xs font-medium text-[#645269] mb-1">
                  City or ZIP
                </label>
                <input
                  id="item-city"
                  type="text"
                  value={draft.cityZip}
                  onChange={(e) => setDraft((p) => ({ ...p, cityZip: e.target.value }))}
                  placeholder="e.g. Portland, OR 97214"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3.5 text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-[#645269] mb-1">Fulfillment</span>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#FAF7F2] border border-[#E5DDD2]">
                  {(
                    [
                      { id: 'local', label: 'Local ($0)' },
                      { id: 'ship', label: 'Ship' },
                      { id: 'both', label: 'Both' },
                    ] as Array<{ id: FulfillmentMode; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, fulfillmentMode: opt.id }))}
                      className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        draft.fulfillmentMode === opt.id
                          ? 'bg-[#231426] text-white'
                          : 'text-[#645269] hover:text-[#231426]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="item-sku" className="block text-xs font-medium text-[#645269] mb-1">
                  SKU (optional)
                </label>
                <input
                  id="item-sku"
                  type="text"
                  value={draft.sku}
                  onChange={(e) => setDraft((p) => ({ ...p, sku: e.target.value }))}
                  placeholder="e.g. AUD-104"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3.5 tabular-money text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor="item-storage" className="block text-xs font-medium text-[#645269] mb-1">
                  Storage location
                </label>
                <input
                  id="item-storage"
                  type="text"
                  value={draft.storageLocation}
                  onChange={(e) => setDraft((p) => ({ ...p, storageLocation: e.target.value }))}
                  placeholder="e.g. Shelf A-2 or Bin K-4"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3.5 text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>
            </div>
          </section>

          {/* 3. Grounded Comparable Listings */}
          <section className="bg-white border border-[#E5DDD2] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#231426]">Comparable listings</h2>
                <p className="text-xs text-[#645269]">
                  Verified completed sales stay clearly separated from active asking prices.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddComp((v) => !v)}
                className="min-h-[38px] px-3 rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] hover:bg-[#F3EDE3] text-xs font-semibold text-[#231426] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add comp link</span>
              </button>
            </div>

            {showAddComp && (
              <form
                onSubmit={handleAddManualComp}
                className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E5DDD2] space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#645269] mb-1">Listing title</label>
                    <input
                      type="text"
                      required
                      value={newCompTitle}
                      onChange={(e) => setNewCompTitle(e.target.value)}
                      placeholder="Exact title from eBay, Reverb, Etsy, etc."
                      className="w-full min-h-[42px] rounded-lg border border-[#E5DDD2] bg-white px-3 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#645269] mb-1">Source URL</label>
                    <input
                      type="url"
                      value={newCompUrl}
                      onChange={(e) => setNewCompUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full min-h-[42px] rounded-lg border border-[#E5DDD2] bg-white px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#645269] mb-1">Price classification</label>
                    <select
                      value={newCompType}
                      onChange={(e) => setNewCompType(e.target.value as CompPriceType)}
                      className="w-full min-h-[42px] rounded-lg border border-[#E5DDD2] bg-white px-3 text-sm"
                    >
                      <option value="verified_sold">Verified sold</option>
                      <option value="asking_price">Asking price (active)</option>
                      <option value="unknown_accepted_offer">Hidden accepted offer (price unknown)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#645269] mb-1">Observed price ($)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={newCompType === 'unknown_accepted_offer'}
                      value={newCompType === 'unknown_accepted_offer' ? '' : newCompPrice}
                      onChange={(e) => setNewCompPrice(e.target.value)}
                      placeholder={newCompType === 'unknown_accepted_offer' ? 'Hidden price' : '0.00'}
                      className="w-full min-h-[42px] rounded-lg border border-[#E5DDD2] bg-white px-3 tabular-money text-sm disabled:opacity-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#645269] mb-1">Condition (optional)</label>
                    <input
                      type="text"
                      value={newCompCondition}
                      onChange={(e) => setNewCompCondition(e.target.value)}
                      placeholder="Good used"
                      className="w-full min-h-[42px] rounded-lg border border-[#E5DDD2] bg-white px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#645269] mb-1">Date (optional)</label>
                    <input
                      type="text"
                      value={newCompDate}
                      onChange={(e) => setNewCompDate(e.target.value)}
                      placeholder="Nov 2026"
                      className="w-full min-h-[42px] rounded-lg border border-[#E5DDD2] bg-white px-3 text-sm"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddComp(false)}
                    className="min-h-[40px] px-3.5 text-xs font-medium text-[#645269] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[40px] px-4 rounded-lg bg-[#231426] text-white text-xs font-semibold cursor-pointer"
                  >
                    Save comp
                  </button>
                </div>
              </form>
            )}

            {localResearch?.status === 'sparse' && (
              <div className="rounded-xl border border-[#E8D5C4] bg-[#FAF3EB] p-3.5 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#C84B17] shrink-0 mt-0.5" />
                <div className="text-xs text-[#231426] space-y-1">
                  <p className="font-semibold">Sparse comparable data</p>
                  <p className="text-[#645269]">
                    {localResearch.sparseReason ||
                      'Reliable comparable prices were unavailable for this exact item. Unsupported prices were left blank—add manual comps or enter your own pricing.'}
                  </p>
                </div>
              </div>
            )}

            {researchComps.length > 0 ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs pb-2 border-b border-[#F0E9DF]">
                  <span className="font-semibold text-[#197A4B]">
                    {compCounts.verifiedSold} Verified sold
                  </span>
                  <span aria-hidden="true" className="text-[#CFC3B4]">
                    ·
                  </span>
                  <span className="font-semibold text-[#C84B17]">
                    {compCounts.askingPrice} Asking price
                  </span>
                  {compCounts.hiddenOffer > 0 && (
                    <>
                      <span aria-hidden="true" className="text-[#CFC3B4]">
                        ·
                      </span>
                      <span className="text-[#645269]">{compCounts.hiddenOffer} Hidden offer</span>
                    </>
                  )}
                </div>
                <ul className="divide-y divide-[#F0E9DF]">
                  {researchComps.map((comp) => (
                  <li key={comp.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span
                          className={`font-semibold ${
                            comp.priceType === 'verified_sold'
                              ? 'text-[#197A4B]'
                              : comp.priceType === 'asking_price'
                                ? 'text-[#C84B17]'
                                : 'text-[#645269]'
                          }`}
                        >
                          {priceTypeLabel(comp.priceType)}
                        </span>
                        <span aria-hidden="true" className="text-[#CFC3B4]">
                          ·
                        </span>
                        <span className="text-[#645269]">{comp.sourceName}</span>
                        {comp.condition && (
                          <>
                            <span aria-hidden="true" className="text-[#CFC3B4]">
                              ·
                            </span>
                            <span className="text-[#645269]">{comp.condition}</span>
                          </>
                        )}
                        {comp.observedDate && (
                          <>
                            <span aria-hidden="true" className="text-[#CFC3B4]">
                              ·
                            </span>
                            <span className="text-[#645269]">{comp.observedDate}</span>
                          </>
                        )}
                      </div>

                      {comp.url ? (
                        <a
                          href={comp.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-medium text-[#231426] hover:text-[#4F52FF] inline-flex items-center gap-1 break-words"
                        >
                          <span>{comp.title}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-60" />
                        </a>
                      ) : (
                        <p className="text-sm font-medium text-[#231426]">{comp.title}</p>
                      )}
                    </div>

                    <div className="shrink-0 flex items-center gap-2">
                      <div className="text-right">
                        <p className="tabular-money text-sm font-bold text-[#231426]">
                          {comp.priceType === 'unknown_accepted_offer' || comp.priceCents === null
                            ? 'Unknown'
                            : formatCents(comp.priceCents)}
                        </p>
                        <p className="text-[11px] text-[#645269]">{comp.currency}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRemoveComp(comp.id)}
                        aria-label="Remove comparable"
                        className="p-1.5 text-[#645269] hover:text-[#B42318] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-[#645269] py-2">
                No comparable listings saved yet. Tap “Find comps” to search the live web, or add your own comp link above.
              </p>
            )}

            {/* Actual Search Grounding Sources */}
            {researchSources.length > 0 && (
              <div className="pt-3 border-t border-[#E5DDD2] space-y-1.5">
                <p className="text-xs font-semibold text-[#645269]">Grounded search sources</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {researchSources.map((src, idx) => (
                    <a
                      key={`${src.uri}-${idx}`}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-[#4F52FF] hover:underline inline-flex items-center gap-1 max-w-full truncate"
                    >
                      <span className="truncate">{src.title}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right column: Pricing Guidance & Buy Decision Calculator */}
        <div className="lg:col-span-5 space-y-6 lg:sticky lg:top-20">
          {/* Price estimates (editable) */}
          <section className="bg-white border border-[#E5DDD2] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#231426]">Resale price estimate</h2>
              {currentItemSnapshot.recommendedAskCents !== null && (
                <span className="tabular-money text-lg font-bold text-[#C84B17]">
                  {formatCents(currentItemSnapshot.recommendedAskCents)}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="est-low" className="block text-xs font-medium text-[#645269] mb-1">
                  Range low ($)
                </label>
                <input
                  id="est-low"
                  type="text"
                  inputMode="decimal"
                  value={lowText}
                  onChange={(e) => setLowText(e.target.value)}
                  placeholder="Blank if unknown"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 tabular-money text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor="est-high" className="block text-xs font-medium text-[#645269] mb-1">
                  Range high ($)
                </label>
                <input
                  id="est-high"
                  type="text"
                  inputMode="decimal"
                  value={highText}
                  onChange={(e) => setHighText(e.target.value)}
                  placeholder="Blank if unknown"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 tabular-money text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor="est-quick" className="block text-xs font-medium text-[#645269] mb-1">
                  Quick-sale price ($)
                </label>
                <input
                  id="est-quick"
                  type="text"
                  inputMode="decimal"
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                  placeholder="Fast move"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 tabular-money text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor="est-ask" className="block text-xs font-medium text-[#C84B17] mb-1">
                  Recommended ask ($)
                </label>
                <input
                  id="est-ask"
                  type="text"
                  inputMode="decimal"
                  value={askText}
                  onChange={(e) => setAskText(e.target.value)}
                  placeholder="List price"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 tabular-money text-sm font-semibold text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
                />
              </div>
            </div>

            {localResearch?.biggestRangeFactor && (
              <div className="pt-3 border-t border-[#F0E9DF] text-xs space-y-1">
                <p className="font-semibold text-[#231426]">Biggest reason this range could move</p>
                <p className="text-[#645269] leading-relaxed">{localResearch.biggestRangeFactor}</p>
              </div>
            )}
          </section>

          {/* Buy Decision & Max I'd Pay */}
          <section className="bg-white border border-[#E5DDD2] rounded-2xl p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#231426]">Is it worth buying?</h2>
              <p className="text-xs text-[#645269] mt-0.5">{buyMath.basisLabel}</p>
            </div>

            <div className="grid grid-cols-2 gap-3 bg-[#FAF7F2] rounded-xl p-3.5 border border-[#E5DDD2]">
              <div>
                <p className="text-xs text-[#645269]">Projected net profit</p>
                <p
                  className={`tabular-money text-xl font-bold mt-1 ${
                    buyMath.projectedNetProfitCents === null
                      ? 'text-[#645269]'
                      : buyMath.projectedNetProfitCents >= 0
                        ? 'text-[#197A4B]'
                        : 'text-[#B42318]'
                  }`}
                >
                  {buyMath.projectedNetProfitCents !== null
                    ? formatCents(buyMath.projectedNetProfitCents, { signed: true })
                    : currentItemSnapshot.unitCostCents === null
                      ? 'Enter cost'
                      : 'Need price'}
                </p>
              </div>

              <div>
                <p className="text-xs text-[#645269]">Max I’d pay</p>
                {buyMath.targetOutOfReach ? (
                  <p className="text-sm font-bold text-[#B42318] mt-1">Out of reach at $0</p>
                ) : (
                  <p className="tabular-money text-xl font-bold text-[#C84B17] mt-1">
                    {buyMath.maxIdPayCents !== null ? formatCents(buyMath.maxIdPayCents) : '—'}
                  </p>
                )}
              </div>
            </div>

            {buyMath.targetOutOfReach && (
              <p className="text-xs text-[#B42318] bg-[#FFF7F6] border border-[#F3C5C0] rounded-xl p-3">
                Your target profit of {formatCents(currentItemSnapshot.targetProfitCents)} is out of reach even at a $0.00 purchase cost under these fee and shipping assumptions.
              </p>
            )}

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="assume-fee" className="block text-xs font-medium text-[#645269] mb-1">
                  Fees (%)
                </label>
                <input
                  id="assume-fee"
                  type="text"
                  inputMode="decimal"
                  value={draft.feePercent}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, feePercent: Math.max(0, Math.min(50, Number(e.target.value) || 0)) }))
                  }
                  className="w-full min-h-[42px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-2.5 tabular-money text-sm text-[#231426]"
                />
              </div>

              <div>
                <label htmlFor="assume-ship" className="block text-xs font-medium text-[#645269] mb-1">
                  Shipping ($)
                </label>
                <input
                  id="assume-ship"
                  type="text"
                  inputMode="decimal"
                  disabled={draft.fulfillmentMode === 'local'}
                  value={draft.fulfillmentMode === 'local' ? '0.00' : shipText}
                  onChange={(e) => setShipText(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-2.5 tabular-money text-sm text-[#231426] disabled:opacity-60"
                />
              </div>

              <div>
                <label htmlFor="assume-target" className="block text-xs font-medium text-[#645269] mb-1">
                  Target ($)
                </label>
                <input
                  id="assume-target"
                  type="text"
                  inputMode="decimal"
                  value={targetProfitText}
                  onChange={(e) => setTargetProfitText(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-2.5 tabular-money text-sm text-[#231426]"
                />
              </div>
            </div>

            {buyMath.conservativeSaleCents !== null && (
              <div className="text-xs text-[#645269] space-y-1 pt-2 border-t border-[#F0E9DF] tabular-money">
                <div className="flex justify-between">
                  <span>Conservative expected sale</span>
                  <span className="text-[#231426]">{formatCents(buyMath.conservativeSaleCents)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Est. fees ({buyMath.effectiveFeePercent}%)</span>
                  <span className="text-[#231426]">-{formatCents(buyMath.estimatedFeesCents)}</span>
                </div>
                <div className="flex justify-between">
                  <span>
                    Shipping assumption {draft.fulfillmentMode === 'local' ? '(local pickup)' : ''}
                  </span>
                  <span className="text-[#231426]">-{formatCents(buyMath.effectiveShippingCents)}</span>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleListIt()}
              disabled={listingBusy}
              className="w-full min-h-[50px] rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] disabled:opacity-60 text-white font-display font-bold text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Tag className="w-4 h-4" />
              <span>{listingBusy ? 'Preparing drafts…' : 'List it on 3 marketplaces'}</span>
            </button>
          </section>
        </div>
      </div>

      {/* Sticky mobile action bar */}
      <div className="sm:hidden fixed bottom-16 inset-x-0 z-30 px-4 py-2.5 bg-[#FAF7F2]/95 backdrop-blur-md border-t border-[#E5DDD2] flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => void handleSaveDraft()}
          disabled={saving}
          className="min-h-[46px] px-4 rounded-xl border border-[#E5DDD2] bg-white text-[#231426] font-semibold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Saving' : 'Save'}</span>
        </button>
        <button
          type="button"
          onClick={() => void handleListIt()}
          disabled={listingBusy}
          className="flex-1 min-h-[46px] rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] text-white font-display font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Tag className="w-4 h-4" />
          <span>{listingBusy ? 'Opening…' : 'List it'}</span>
        </button>
      </div>
    </div>
  );
}
