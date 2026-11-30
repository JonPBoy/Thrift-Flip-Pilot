import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckSquare,
  DollarSign,
  Download,
  Loader2,
  Plus,
  Search,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { exportInventoryCsv } from '../lib/csvExport';
import { computeBuyDecision, formatCents } from '../lib/money';
import {
  ITEM_CATEGORIES,
  LIFECYCLE_LABELS,
  type InventoryItem,
  type LifecycleStatus,
} from '../types/models';
import { AuthPhoto } from './AuthPhoto';

interface InventoryViewProps {
  onOpenResearch: (itemId: string) => void;
  onAddManual: () => void;
  onOpenListIt: (item: InventoryItem) => void;
  onOpenRecordSale: (item: InventoryItem) => void;
  onOpenCsvImport: () => void;
}

type SortKey = 'name' | 'sku' | 'category' | 'unitCostCents' | 'quantity' | 'recommendedAskCents' | 'estProfit' | 'lifecycleStatus';

export function InventoryView({
  onOpenResearch,
  onAddManual,
  onOpenListIt,
  onOpenRecordSale,
  onOpenCsvImport,
}: InventoryViewProps) {
  const { items, photos, listings, sales, deleteItem, bulkUpdateItemStatus, bulkDeleteItems } = useStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'out_of_stock'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | LifecycleStatus>('all');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Bulk edit state
  const [bulkEditMode, setBulkEditMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkStatus, setBulkStatus] = useState<LifecycleStatus>('sold');
  const [bulkBusy, setBulkBusy] = useState<'status' | 'delete' | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkFeedback, setBulkFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);

  // Prune selected IDs whenever inventory items change (e.g. after deletion or external updates)
  useEffect(() => {
    const validIds = new Set(items.map((item) => item.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [items]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const getEstProfit = (item: InventoryItem): number | null => {
    const math = computeBuyDecision({
      unitCostCents: item.unitCostCents,
      quickSaleCents: item.quickSaleCents,
      estimatedLowCents: item.estimatedLowCents,
      recommendedAskCents: item.recommendedAskCents,
      feePercent: item.feePercent,
      shippingAssumptionCents: item.shippingAssumptionCents,
      targetProfitCents: item.targetProfitCents,
      fulfillmentMode: item.fulfillmentMode,
    });
    return math.projectedNetProfitCents;
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = items.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (stockFilter === 'in_stock' && item.quantity <= 0) return false;
      if (stockFilter === 'out_of_stock' && item.quantity > 0) return false;
      if (statusFilter !== 'all' && item.lifecycleStatus !== statusFilter) return false;
      if (q) {
        const haystack = [item.name, item.sku, item.brand, item.model, item.category, item.storageLocation, item.notes]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortKey === 'name') return a.name.localeCompare(b.name) * mult;
      if (sortKey === 'sku') return a.sku.localeCompare(b.sku) * mult;
      if (sortKey === 'category') return a.category.localeCompare(b.category) * mult;
      if (sortKey === 'lifecycleStatus') return a.lifecycleStatus.localeCompare(b.lifecycleStatus) * mult;
      if (sortKey === 'quantity') return (a.quantity - b.quantity) * mult;
      if (sortKey === 'unitCostCents') return ((a.unitCostCents ?? -1) - (b.unitCostCents ?? -1)) * mult;
      if (sortKey === 'recommendedAskCents')
        return ((a.recommendedAskCents ?? -1) - (b.recommendedAskCents ?? -1)) * mult;
      if (sortKey === 'estProfit') return ((getEstProfit(a) ?? -9999999) - (getEstProfit(b) ?? -9999999)) * mult;
      return 0;
    });
  }, [items, searchQuery, categoryFilter, stockFilter, statusFilter, sortKey, sortDir]);

  const visibleSelectedCount = useMemo(
    () => filteredItems.filter((item) => selectedIds.has(item.id)).length,
    [filteredItems, selectedIds],
  );
  const allVisibleSelected = filteredItems.length > 0 && visibleSelectedCount === filteredItems.length;
  const someVisibleSelected = visibleSelectedCount > 0 && !allVisibleSelected;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected, bulkEditMode]);

  const selectedWithSalesCount = useMemo(() => {
    if (selectedIds.size === 0) return 0;
    const itemIdsWithSales = new Set(sales.map((s) => s.itemId));
    let count = 0;
    for (const id of selectedIds) {
      if (itemIdsWithSales.has(id)) count += 1;
    }
    return count;
  }, [sales, selectedIds]);

  const toggleBulkEditMode = () => {
    setBulkEditMode((prev) => {
      if (prev) {
        setSelectedIds(new Set());
        setConfirmBulkDelete(false);
      } else {
        setConfirmDeleteId(null);
        setBulkFeedback(null);
      }
      return !prev;
    });
  };

  const toggleSelectItem = (itemId: string) => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setConfirmBulkDelete(false);
    if (allVisibleSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const item of filteredItems) {
          next.delete(item.id);
        }
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const item of filteredItems) {
          next.add(item.id);
        }
        return next;
      });
    }
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setConfirmBulkDelete(false);
  };

  const handleBulkApplyStatus = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || bulkBusy) return;
    setBulkBusy('status');
    setBulkFeedback(null);
    setConfirmBulkDelete(false);
    try {
      await bulkUpdateItemStatus(ids, bulkStatus);
      const count = ids.length;
      setSelectedIds(new Set());
      setBulkFeedback({
        kind: 'success',
        message: `Updated ${count} item${count === 1 ? '' : 's'} to ${LIFECYCLE_LABELS[bulkStatus]}.`,
      });
    } catch (err) {
      setBulkFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Could not update selected items.',
      });
    } finally {
      setBulkBusy(null);
    }
  };

  const handleConfirmBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || bulkBusy) return;
    setBulkBusy('delete');
    setBulkFeedback(null);
    try {
      await bulkDeleteItems(ids);
      const count = ids.length;
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
      setBulkFeedback({
        kind: 'success',
        message: `Deleted ${count} item${count === 1 ? '' : 's'}.`,
      });
    } catch (err) {
      setBulkFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Could not delete selected items.',
      });
    } finally {
      setBulkBusy(null);
    }
  };

  const coverPhotoFor = (item: InventoryItem) => {
    const itemPhotos = photos.filter((p) => p.itemId === item.id);
    if (item.coverPhotoId) {
      const exact = itemPhotos.find((p) => p.id === item.coverPhotoId);
      if (exact) return exact;
    }
    return itemPhotos.find((p) => !p.isReference) ?? itemPhotos[0] ?? null;
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return null;
    return sortDir === 'asc' ? <ArrowUp className="w-3 h-3 inline ml-1" /> : <ArrowDown className="w-3 h-3 inline ml-1" />;
  };

  const renderCostDisplay = (costCents: number | null) => {
    if (costCents === null) return <span className="text-[#645269]">Unknown</span>;
    if (costCents === 0) return <span className="tabular-money text-[#231426]">$0.00 (Free)</span>;
    return <span className="tabular-money text-[#231426]">{formatCents(costCents)}</span>;
  };

  return (
    <div className="space-y-5">
      {/* Header & CSV / Bulk / Add actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#231426]">Inventory</h1>
          <p className="text-sm text-[#645269]">
            <span className="tabular-money">{filteredItems.length}</span> of{' '}
            <span className="tabular-money">{items.length}</span> item{items.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleBulkEditMode}
            disabled={items.length === 0 && !bulkEditMode}
            className={`min-h-[42px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
              bulkEditMode
                ? 'bg-[#231426] text-white hover:bg-[#38213D]'
                : 'border border-[#E5DDD2] bg-white hover:bg-[#F3EDE3] text-[#231426]'
            }`}
          >
            {bulkEditMode ? (
              <>
                <X className="w-3.5 h-3.5" />
                <span>Done</span>
              </>
            ) : (
              <>
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Bulk edit</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenCsvImport}
            className="min-h-[42px] px-3.5 rounded-xl border border-[#E5DDD2] bg-white hover:bg-[#F3EDE3] text-xs font-semibold text-[#231426] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV</span>
          </button>

          <button
            type="button"
            onClick={() => exportInventoryCsv(items, listings)}
            disabled={items.length === 0}
            className="min-h-[42px] px-3.5 rounded-xl border border-[#E5DDD2] bg-white hover:bg-[#F3EDE3] disabled:opacity-50 text-xs font-semibold text-[#231426] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={onAddManual}
            className="min-h-[42px] px-4 rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add item</span>
          </button>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-white border border-[#E5DDD2] rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-5 relative">
            <Search className="w-4 h-4 text-[#645269] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, SKU, brand, model, shelf…"
              className="w-full min-h-[42px] pl-9 pr-3.5 rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] text-sm text-[#231426] focus:outline-none focus:border-[#4F52FF] focus:bg-white"
            />
          </div>

          <div className="sm:col-span-3">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 text-xs font-medium text-[#231426]"
            >
              <option value="all">All categories</option>
              {ITEM_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <select
              aria-label="Filter by stock"
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as 'all' | 'in_stock' | 'out_of_stock')}
              className="w-full min-h-[42px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 text-xs font-medium text-[#231426]"
            >
              <option value="all">All stock</option>
              <option value="in_stock">In stock</option>
              <option value="out_of_stock">Out of stock</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <select
              aria-label="Filter by listing status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | LifecycleStatus)}
              className="w-full min-h-[42px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 text-xs font-medium text-[#231426]"
            >
              <option value="all">All statuses</option>
              {(Object.keys(LIFECYCLE_LABELS) as LifecycleStatus[]).map((st) => (
                <option key={st} value={st}>
                  {LIFECYCLE_LABELS[st]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Bulk Feedback Banner */}
      {bulkFeedback && (
        <div
          className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-xs font-medium ${
            bulkFeedback.kind === 'success'
              ? 'bg-[#EEF8F2] border-[#CBEAD7] text-[#197A4B]'
              : 'bg-[#FFF7F6] border-[#F3C5C0] text-[#B42318]'
          }`}
        >
          <span>{bulkFeedback.message}</span>
          <button
            type="button"
            onClick={() => setBulkFeedback(null)}
            aria-label="Dismiss notice"
            className="p-1 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Bulk Edit Toolbar */}
      {bulkEditMode && (
        <section
          aria-label="Bulk edit controls"
          className="bg-[#FAF3EB] border border-[#E8D5C4] rounded-2xl p-3.5 sm:p-4 space-y-3"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Selection summary & quick select controls */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p className="text-sm font-semibold text-[#231426]">
                <span className="tabular-money">{selectedIds.size}</span> selected
              </p>
              <span aria-hidden="true" className="text-[#CFC3B4]">
                ·
              </span>
              <button
                type="button"
                onClick={toggleSelectAllVisible}
                disabled={filteredItems.length === 0 || bulkBusy !== null}
                className="min-h-[36px] text-xs font-semibold text-[#4F52FF] hover:underline disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {allVisibleSelected
                  ? `Deselect visible (${filteredItems.length})`
                  : `Select all visible (${filteredItems.length})`}
              </button>
              {selectedIds.size > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#CFC3B4]">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={clearSelection}
                    disabled={bulkBusy !== null}
                    className="min-h-[36px] text-xs font-medium text-[#645269] hover:text-[#231426] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    Clear selection
                  </button>
                </>
              )}
            </div>

            {/* Bulk status & delete controls */}
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="bulk-status-select" className="sr-only">
                New status for selected items
              </label>
              <select
                id="bulk-status-select"
                value={bulkStatus}
                onChange={(e) => setBulkStatus(e.target.value as LifecycleStatus)}
                disabled={bulkBusy !== null}
                className="min-h-[44px] rounded-xl border border-[#E5DDD2] bg-white px-3 text-xs font-semibold text-[#231426] focus:outline-none focus:border-[#4F52FF]"
              >
                {(Object.keys(LIFECYCLE_LABELS) as LifecycleStatus[]).map((st) => (
                  <option key={st} value={st}>
                    Set status: {LIFECYCLE_LABELS[st]}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void handleBulkApplyStatus()}
                disabled={selectedIds.size === 0 || bulkBusy !== null}
                className="min-h-[44px] px-4 rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                {bulkBusy === 'status' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Updating…</span>
                  </>
                ) : (
                  <span>Apply status</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setConfirmBulkDelete(true)}
                disabled={selectedIds.size === 0 || bulkBusy !== null}
                className="min-h-[44px] px-3.5 rounded-xl border border-[#F3C5C0] bg-white hover:bg-[#FFF7F6] disabled:opacity-50 text-[#B42318] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  Delete{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
                </span>
              </button>
            </div>
          </div>

          {/* Inline Bulk Delete Confirmation */}
          {confirmBulkDelete && selectedIds.size > 0 && (
            <div className="pt-3 border-t border-[#E8D5C4] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[#231426]">
                <span className="font-semibold text-[#B42318]">
                  Delete {selectedIds.size} item{selectedIds.size === 1 ? '' : 's'} permanently?
                </span>{' '}
                This removes their photos, research notes, and marketplace drafts.
                {selectedWithSalesCount > 0 && (
                  <>
                    {' '}
                    Recorded sales history for {selectedWithSalesCount} item
                    {selectedWithSalesCount === 1 ? '' : 's'} will remain in Sales.
                  </>
                )}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(false)}
                  disabled={bulkBusy !== null}
                  className="min-h-[40px] px-3.5 rounded-xl border border-[#E5DDD2] bg-white text-xs font-semibold text-[#231426] hover:bg-[#FAF7F2] cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmBulkDelete()}
                  disabled={bulkBusy !== null}
                  className="min-h-[40px] px-4 rounded-xl bg-[#B42318] hover:bg-[#961B12] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {bulkBusy === 'delete' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Deleting…</span>
                    </>
                  ) : (
                    <span>Confirm delete</span>
                  )}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {filteredItems.length === 0 ? (
        <div className="bg-white border border-[#E5DDD2] rounded-2xl p-8 text-center space-y-2.5">
          <h2 className="font-display text-lg font-bold text-[#231426]">
            {items.length === 0 ? 'Your inventory shelf is empty' : 'No items match these filters'}
          </h2>
          <p className="text-sm text-[#645269]">
            {items.length === 0
              ? 'Add an item manually, import your existing Google Sheets CSV, or tap “How much?” to price a find.'
              : 'Clear your search or filter selections to see all items.'}
          </p>
        </div>
      ) : (
        <>
          {/* Mobile / Tablet: Large photo-led inventory cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 lg:hidden">
            {filteredItems.map((item) => {
              const cover = coverPhotoFor(item);
              const estProfit = getEstProfit(item);
              const itemListings = listings.filter((l) => l.itemId === item.id);
              const postedMps = itemListings.filter((l) => l.status === 'posted').length;
              const isSelected = selectedIds.has(item.id);

              return (
                <article
                  key={item.id}
                  className={`bg-white border rounded-2xl overflow-hidden flex flex-col transition-colors ${
                    bulkEditMode && isSelected
                      ? 'border-[#4F52FF] ring-2 ring-[#4F52FF]/20'
                      : 'border-[#E5DDD2]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => (bulkEditMode ? toggleSelectItem(item.id) : onOpenResearch(item.id))}
                    aria-pressed={bulkEditMode ? isSelected : undefined}
                    className="text-left block w-full cursor-pointer"
                  >
                    <div className="aspect-[4/3] w-full bg-[#F3EDE3] relative overflow-hidden">
                      <AuthPhoto photo={cover} alt={item.name} fallbackLabel={item.category} />
                      {bulkEditMode && (
                        <div className="absolute top-2.5 left-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center">
                          <span
                            aria-hidden="true"
                            className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-colors shadow-sm ${
                              isSelected
                                ? 'bg-[#4F52FF] border-[#4F52FF] text-white'
                                : 'bg-white/95 border-[#231426]/40 text-transparent'
                            }`}
                          >
                            <Check className="w-4 h-4 stroke-[2.5]" />
                          </span>
                        </div>
                      )}
                      {item.recommendedAskCents !== null && (
                        <div className="absolute bottom-2.5 right-2.5 bg-[#231426]/90 text-[#FAF7F2] px-2.5 py-1 rounded-lg tabular-money text-sm font-semibold">
                          {formatCents(item.recommendedAskCents)}
                        </div>
                      )}
                    </div>

                    <div className="p-4 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs text-[#645269] truncate">
                        <span>{LIFECYCLE_LABELS[item.lifecycleStatus]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.category}</span>
                        {item.sku && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-money">{item.sku}</span>
                          </>
                        )}
                      </div>

                      <h2 className="font-display text-base font-bold text-[#231426] leading-snug line-clamp-2">
                        {item.name}
                      </h2>

                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#F0E9DF] text-xs">
                        <div>
                          <p className="text-[#645269]">Cost</p>
                          <p className="font-semibold mt-0.5">{renderCostDisplay(item.unitCostCents)}</p>
                        </div>
                        <div>
                          <p className="text-[#645269]">Stock</p>
                          <p className="tabular-money font-semibold text-[#231426] mt-0.5">
                            {item.quantity} avail{item.quantitySold > 0 ? ` / ${item.quantitySold} sold` : ''}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[#645269]">Est. profit</p>
                          <p
                            className={`tabular-money font-semibold mt-0.5 ${
                              estProfit === null
                                ? 'text-[#645269]'
                                : estProfit >= 0
                                  ? 'text-[#197A4B]'
                                  : 'text-[#B42318]'
                            }`}
                          >
                            {estProfit !== null ? formatCents(estProfit, { signed: true }) : '—'}
                          </p>
                        </div>
                      </div>

                      {(item.storageLocation || postedMps > 0) && (
                        <p className="text-xs text-[#645269] pt-1">
                          {[item.storageLocation && `Loc: ${item.storageLocation}`, postedMps > 0 && `${postedMps} posted`]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                  </button>

                  {!bulkEditMode && (
                    <div className="px-4 pb-4 pt-1 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenListIt(item)}
                        className="flex-1 min-h-[44px] rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Tag className="w-3.5 h-3.5" />
                        <span>List it</span>
                      </button>
                      {item.quantity > 0 && (
                        <button
                          type="button"
                          onClick={() => onOpenRecordSale(item)}
                          className="min-h-[44px] px-3.5 rounded-xl bg-[#231426] hover:bg-[#38213D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <DollarSign className="w-3.5 h-3.5" />
                          <span>Sell</span>
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {/* Desktop: Compact, sortable table */}
          <div className="hidden lg:block bg-white border border-[#E5DDD2] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E5DDD2] bg-[#FAF7F2] text-xs font-semibold text-[#645269]">
                    {bulkEditMode && (
                      <th className="py-3 pl-4 pr-1 w-10">
                        <input
                          ref={selectAllCheckboxRef}
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAllVisible}
                          aria-label="Select all visible inventory items"
                          className="w-4 h-4 rounded border-[#CFC3B4] accent-[#4F52FF] cursor-pointer align-middle"
                        />
                      </th>
                    )}
                    <th className={`py-3 ${bulkEditMode ? 'pl-2' : 'pl-4'} pr-3`}>
                      <button type="button" onClick={() => toggleSort('name')} className="hover:text-[#231426] cursor-pointer">
                        Item {renderSortIcon('name')}
                      </button>
                    </th>
                    <th className="py-3 px-3">
                      <button type="button" onClick={() => toggleSort('sku')} className="hover:text-[#231426] cursor-pointer">
                        SKU {renderSortIcon('sku')}
                      </button>
                    </th>
                    <th className="py-3 px-3">
                      <button type="button" onClick={() => toggleSort('category')} className="hover:text-[#231426] cursor-pointer">
                        Category {renderSortIcon('category')}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-right">
                      <button type="button" onClick={() => toggleSort('unitCostCents')} className="hover:text-[#231426] cursor-pointer">
                        Unit Cost {renderSortIcon('unitCostCents')}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-right">
                      <button type="button" onClick={() => toggleSort('quantity')} className="hover:text-[#231426] cursor-pointer">
                        Stock {renderSortIcon('quantity')}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-right">
                      <button type="button" onClick={() => toggleSort('recommendedAskCents')} className="hover:text-[#231426] cursor-pointer">
                        Est. Ask {renderSortIcon('recommendedAskCents')}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-right">
                      <button type="button" onClick={() => toggleSort('estProfit')} className="hover:text-[#231426] cursor-pointer">
                        Est. Profit {renderSortIcon('estProfit')}
                      </button>
                    </th>
                    <th className="py-3 px-3">
                      <button type="button" onClick={() => toggleSort('lifecycleStatus')} className="hover:text-[#231426] cursor-pointer">
                        Status {renderSortIcon('lifecycleStatus')}
                      </button>
                    </th>
                    {!bulkEditMode && <th className="py-3 pl-3 pr-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0E9DF] text-sm">
                  {filteredItems.map((item) => {
                    const cover = coverPhotoFor(item);
                    const estProfit = getEstProfit(item);
                    const hasSales = sales.some((s) => s.itemId === item.id);
                    const isSelected = selectedIds.has(item.id);

                    return (
                      <tr
                        key={item.id}
                        onClick={bulkEditMode ? () => toggleSelectItem(item.id) : undefined}
                        className={`transition-colors ${
                          bulkEditMode
                            ? isSelected
                              ? 'bg-[#4F52FF]/[0.07] hover:bg-[#4F52FF]/[0.11] cursor-pointer'
                              : 'hover:bg-[#FAF7F2] cursor-pointer'
                            : 'hover:bg-[#FAF7F2]/70'
                        }`}
                      >
                        {bulkEditMode && (
                          <td className="py-2.5 pl-4 pr-1 w-10" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectItem(item.id)}
                              aria-label={`Select ${item.name}`}
                              className="w-4 h-4 rounded border-[#CFC3B4] accent-[#4F52FF] cursor-pointer align-middle"
                            />
                          </td>
                        )}
                        <td className={`py-2.5 ${bulkEditMode ? 'pl-2' : 'pl-4'} pr-3 max-w-[280px]`}>
                          <button
                            type="button"
                            onClick={(e) => {
                              if (bulkEditMode) {
                                e.stopPropagation();
                                toggleSelectItem(item.id);
                              } else {
                                onOpenResearch(item.id);
                              }
                            }}
                            className="flex items-center gap-3 text-left group cursor-pointer w-full"
                          >
                            <div className="w-11 h-11 rounded-lg overflow-hidden bg-[#F3EDE3] shrink-0 border border-[#E5DDD2]">
                              <AuthPhoto photo={cover} alt={item.name} className="w-full h-full object-cover" />
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-[#231426] group-hover:text-[#4F52FF] truncate">
                                {item.name}
                              </p>
                              <p className="text-xs text-[#645269] truncate">
                                {[item.brand, item.model, item.storageLocation].filter(Boolean).join(' · ') || '—'}
                              </p>
                            </div>
                          </button>
                        </td>
                        <td className="py-2.5 px-3 tabular-money text-xs text-[#645269] whitespace-nowrap">
                          {item.sku || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-[#645269] whitespace-nowrap">{item.category}</td>
                        <td className="py-2.5 px-3 text-right text-xs font-medium whitespace-nowrap">
                          {renderCostDisplay(item.unitCostCents)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-money text-xs text-[#231426] whitespace-nowrap">
                          {item.quantity}
                          {item.quantitySold > 0 && (
                            <span className="text-[#645269]"> ({item.quantitySold} sold)</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-money text-xs font-semibold text-[#C84B17] whitespace-nowrap">
                          {formatCents(item.recommendedAskCents)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-money text-xs font-semibold whitespace-nowrap">
                          <span
                            className={
                              estProfit === null
                                ? 'text-[#645269]'
                                : estProfit >= 0
                                  ? 'text-[#197A4B]'
                                  : 'text-[#B42318]'
                            }
                          >
                            {estProfit !== null ? formatCents(estProfit, { signed: true }) : '—'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-xs text-[#231426] whitespace-nowrap">
                          {LIFECYCLE_LABELS[item.lifecycleStatus]}
                        </td>
                        {!bulkEditMode && (
                          <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onOpenListIt(item)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#4F52FF] hover:bg-[#3B3EE6] text-white text-xs font-semibold cursor-pointer"
                              >
                                List it
                              </button>
                              {item.quantity > 0 && (
                                <button
                                  type="button"
                                  onClick={() => onOpenRecordSale(item)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#231426] hover:bg-[#38213D] text-white text-xs font-semibold cursor-pointer"
                                >
                                  Sell
                                </button>
                              )}
                              {!hasSales &&
                                (confirmDeleteId === item.id ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void deleteItem(item.id);
                                      setConfirmDeleteId(null);
                                    }}
                                    className="px-2 py-1.5 rounded-lg bg-[#B42318] text-white text-xs font-semibold cursor-pointer"
                                  >
                                    Confirm
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(item.id)}
                                    aria-label={`Delete ${item.name}`}
                                    className="p-1.5 text-[#645269] hover:text-[#B42318] cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                ))}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
