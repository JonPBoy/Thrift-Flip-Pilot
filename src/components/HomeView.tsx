import { useMemo } from 'react';
import { Camera, Plus, ArrowUpRight, Tag, DollarSign } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  computeActiveInventorySummary,
  computeBuyDecision,
  formatCents,
  isDateInCurrentMonth,
} from '../lib/money';
import { LIFECYCLE_LABELS, type InventoryItem } from '../types/models';
import { AuthPhoto } from './AuthPhoto';

interface HomeViewProps {
  onStartHowMuch: (existingItemId?: string) => void;
  onAddManual: () => void;
  onOpenListIt: (item: InventoryItem) => void;
  onOpenRecordSale: (item: InventoryItem) => void;
  onNavigateTab: (tab: 'inventory' | 'listings' | 'sales') => void;
}

export function HomeView({
  onStartHowMuch,
  onAddManual,
  onOpenListIt,
  onOpenRecordSale,
  onNavigateTab,
}: HomeViewProps) {
  const { items, photos, listings, sales, loadingData } = useStore();

  const metrics = useMemo(() => {
    const activeSummary = computeActiveInventorySummary(items);

    let salesThisMonthCents = 0;
    let realizedNetProfitThisMonthCents = 0;
    let incompleteProfitSalesCount = 0;
    for (const sale of sales) {
      if (isDateInCurrentMonth(sale.saleDate)) {
        salesThisMonthCents += sale.itemRevenueCents + sale.shippingCollectedCents;
        if (sale.profitComplete && sale.netProfitCents !== null) {
          realizedNetProfitThisMonthCents += sale.netProfitCents;
        } else {
          incompleteProfitSalesCount += 1;
        }
      }
    }

    return {
      activeSummary,
      inventoryAtCostCents: activeSummary.inventoryAtCostCents,
      unknownCostInStockCount: activeSummary.unknownCostCount,
      salesThisMonthCents,
      realizedNetProfitThisMonthCents,
      incompleteProfitSalesCount,
    };
  }, [items, sales]);

  const pickupGroups = useMemo(() => {
    const researching = items.filter((i) => i.lifecycleStatus === 'researching' && i.quantity > 0);
    const draftsReady = items.filter((i) => i.lifecycleStatus === 'draft_ready' && i.quantity > 0);
    const activeListed = items.filter(
      (i) => (i.lifecycleStatus === 'listed' || i.lifecycleStatus === 'partially_sold') && i.quantity > 0,
    );
    return { researching, draftsReady, activeListed };
  }, [items]);

  const coverPhotoFor = (item: InventoryItem) => {
    const itemPhotos = photos.filter((p) => p.itemId === item.id);
    if (item.coverPhotoId) {
      const exact = itemPhotos.find((p) => p.id === item.coverPhotoId);
      if (exact) return exact;
    }
    return itemPhotos.find((p) => !p.isReference) ?? itemPhotos[0] ?? null;
  };

  const renderItemCard = (item: InventoryItem) => {
    const cover = coverPhotoFor(item);
    const buyMath = computeBuyDecision({
      unitCostCents: item.unitCostCents,
      quickSaleCents: item.quickSaleCents,
      estimatedLowCents: item.estimatedLowCents,
      recommendedAskCents: item.recommendedAskCents,
      feePercent: item.feePercent,
      shippingAssumptionCents: item.shippingAssumptionCents,
      targetProfitCents: item.targetProfitCents,
      fulfillmentMode: item.fulfillmentMode,
    });
    const itemListings = listings.filter((l) => l.itemId === item.id);
    const postedCount = itemListings.filter((l) => l.status === 'posted').length;

    return (
      <article
        key={item.id}
        className="bg-white border border-[#E5DDD2] rounded-2xl overflow-hidden flex flex-col justify-between transition-colors hover:border-[#CFC3B4]"
      >
        <button
          type="button"
          onClick={() =>
            item.lifecycleStatus === 'researching' ? onStartHowMuch(item.id) : onOpenListIt(item)
          }
          className="text-left block w-full cursor-pointer group"
        >
          <div className="aspect-[4/3] w-full bg-[#F3EDE3] overflow-hidden relative">
            <AuthPhoto
              photo={cover}
              alt={item.name}
              fallbackLabel={item.category || 'Add photo'}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
            />
            {item.recommendedAskCents !== null && (
              <div className="absolute bottom-2.5 right-2.5 bg-[#231426]/88 text-[#FAF7F2] px-2.5 py-1 rounded-lg tabular-money text-sm font-semibold">
                {formatCents(item.recommendedAskCents)}
              </div>
            )}
          </div>

          <div className="p-4 space-y-2">
            <div className="flex items-center gap-1.5 text-xs text-[#645269] truncate">
              <span>{LIFECYCLE_LABELS[item.lifecycleStatus]}</span>
              <span aria-hidden="true">·</span>
              <span>Qty {item.quantity}</span>
              {postedCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{postedCount} live</span>
                </>
              )}
            </div>

            <h3 className="font-display text-base font-bold text-[#231426] leading-snug line-clamp-2">
              {item.name || 'Untitled Find'}
            </h3>

            <div className="pt-2 border-t border-[#F0E9DF] space-y-1 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-[#645269]">
                  Cost{' '}
                  <span className="tabular-money font-medium text-[#231426]">
                    {item.unitCostCents === null
                      ? 'Unknown'
                      : item.unitCostCents === 0
                        ? '$0.00 (Free)'
                        : formatCents(item.unitCostCents)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[#645269]">Est. net </span>
                  <span
                    className={`tabular-money font-semibold ${
                      buyMath.projectedNetProfitCents === null
                        ? 'text-[#645269]'
                        : buyMath.projectedNetProfitCents >= 0
                          ? 'text-[#197A4B]'
                          : 'text-[#B42318]'
                    }`}
                  >
                    {buyMath.projectedNetProfitCents !== null
                      ? formatCents(buyMath.projectedNetProfitCents, { signed: true })
                      : '—'}
                  </span>
                </div>
              </div>
              {buyMath.estimatedFeesCents !== null && (
                <div className="flex items-baseline justify-between gap-2 text-[11px] text-[#645269] tabular-money">
                  <span>
                    Est. fees &amp; ship {formatCents(buyMath.estimatedFeesCents + buyMath.effectiveShippingCents)}
                  </span>
                  <span>{item.fulfillmentMode === 'local' ? 'Local ($0 ship)' : `${buyMath.effectiveFeePercent}% fee`}</span>
                </div>
              )}
            </div>
          </div>
        </button>

        <div className="px-4 pb-4 pt-1 flex items-center gap-2">
          {item.lifecycleStatus === 'researching' ? (
            <>
              <button
                type="button"
                onClick={() => onStartHowMuch(item.id)}
                className="flex-1 min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] hover:bg-[#F3EDE3] text-[#231426] text-xs font-semibold px-3 transition-colors cursor-pointer whitespace-nowrap"
              >
                Continue research
              </button>
              <button
                type="button"
                onClick={() => onOpenListIt(item)}
                className="min-h-[44px] rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] text-white text-xs font-semibold px-4 flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Tag className="w-3.5 h-3.5" />
                <span>List it</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenListIt(item)}
                className="flex-1 min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] hover:bg-[#F3EDE3] text-[#231426] text-xs font-semibold px-3 flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Tag className="w-3.5 h-3.5" />
                <span>List it</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenRecordSale(item)}
                className="min-h-[44px] rounded-xl bg-[#231426] hover:bg-[#38213D] text-white text-xs font-semibold px-3.5 flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <DollarSign className="w-3.5 h-3.5" />
                <span>Record sale</span>
              </button>
            </>
          )}
        </div>
      </article>
    );
  };

  const hasPickupItems =
    pickupGroups.researching.length > 0 ||
    pickupGroups.draftsReady.length > 0 ||
    pickupGroups.activeListed.length > 0;

  return (
    <div className="space-y-8">
      {/* Primary actions — immediately visible above the fold on 375px phone width */}
      <section aria-label="Primary actions" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#231426]">
              What did you find today?
            </h1>
            <p className="text-sm text-[#645269]">
              Snap photos to price a find, or log an item you already own.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-3">
          <button
            type="button"
            onClick={() => onStartHowMuch()}
            className="col-span-8 sm:col-span-7 md:col-span-5 min-h-[58px] rounded-2xl bg-[#4F52FF] hover:bg-[#3B3EE6] active:scale-[0.99] text-white font-display font-bold text-lg px-5 py-3.5 flex items-center justify-center gap-2.5 transition-all cursor-pointer shadow-sm"
          >
            <Camera className="w-5 h-5 shrink-0" />
            <span className="whitespace-nowrap">How much?</span>
          </button>

          <button
            type="button"
            onClick={onAddManual}
            className="col-span-4 sm:col-span-5 md:col-span-3 min-h-[58px] rounded-2xl bg-white hover:bg-[#F3EDE3] border border-[#E5DDD2] text-[#231426] font-semibold text-sm px-3 sm:px-4 py-3 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0 text-[#C84B17]" />
            <span className="whitespace-nowrap">Add manually</span>
          </button>
        </div>
      </section>

      {/* Three key numbers: inventory at cost, sales this month, realized net profit this month */}
      <section aria-label="Monthly overview" className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab('inventory')}
          className="text-left bg-white border border-[#E5DDD2] rounded-2xl p-4 sm:p-5 hover:border-[#CFC3B4] transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-[#645269]">Inventory at cost</p>
          <p className="tabular-money text-2xl font-bold text-[#231426] mt-1.5">
            {formatCents(metrics.inventoryAtCostCents)}
          </p>
          <p className="text-xs text-[#645269] mt-1">
            {metrics.unknownCostInStockCount > 0
              ? `${metrics.unknownCostInStockCount} in-stock item${metrics.unknownCostInStockCount === 1 ? '' : 's'} with unknown cost`
              : `${items.filter((i) => i.quantity > 0).length} active SKUs in stock`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('sales')}
          className="text-left bg-white border border-[#E5DDD2] rounded-2xl p-4 sm:p-5 hover:border-[#CFC3B4] transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-[#645269]">Sales this month</p>
          <p className="tabular-money text-2xl font-bold text-[#C84B17] mt-1.5">
            {formatCents(metrics.salesThisMonthCents)}
          </p>
          <p className="text-xs text-[#645269] mt-1">
            Item revenue + shipping collected
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('sales')}
          className="text-left bg-white border border-[#E5DDD2] rounded-2xl p-4 sm:p-5 hover:border-[#CFC3B4] transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-[#645269]">Realized net profit this month</p>
          <p
            className={`tabular-money text-2xl font-bold mt-1.5 ${
              metrics.realizedNetProfitThisMonthCents >= 0 ? 'text-[#197A4B]' : 'text-[#B42318]'
            }`}
          >
            {formatCents(metrics.realizedNetProfitThisMonthCents)}
          </p>
          <p className="text-xs text-[#645269] mt-1">
            {metrics.incompleteProfitSalesCount > 0
              ? `Excludes ${metrics.incompleteProfitSalesCount} sale${metrics.incompleteProfitSalesCount === 1 ? '' : 's'} missing cost`
              : 'After cost, fees & shipping'}
          </p>
        </button>
      </section>

      {/* Active inventory projected profit strip — kept strictly separate from realized profit above */}
      {metrics.activeSummary.activeUnitCount > 0 && (
        <section
          aria-label="Active inventory profit projection"
          className="bg-[#FAF3EB] border border-[#E8D5C4] rounded-2xl p-4 sm:px-5 sm:py-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
        >
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-[#231426]">
              Active inventory projection · {metrics.activeSummary.activeUnitCount} unit
              {metrics.activeSummary.activeUnitCount === 1 ? '' : 's'} in stock
            </p>
            <p className="text-xs text-[#645269]">
              Conservative estimate after acquisition cost, marketplace fees, and shipping (separate from realized sales).
              {metrics.activeSummary.missingPriceCount > 0
                ? ` ${metrics.activeSummary.missingPriceCount} item${metrics.activeSummary.missingPriceCount === 1 ? '' : 's'} awaiting price estimate.`
                : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs tabular-money shrink-0">
            <div>
              <span className="block text-[#645269]">Est. revenue</span>
              <span className="font-semibold text-[#231426]">
                {formatCents(metrics.activeSummary.projectedGrossRevenueCents)}
              </span>
            </div>
            <div>
              <span className="block text-[#645269]">Est. fees + ship</span>
              <span className="font-semibold text-[#231426]">
                -{formatCents(metrics.activeSummary.projectedFeesAndShippingCents)}
              </span>
            </div>
            <div>
              <span className="block text-[#645269]">Projected net profit</span>
              <span
                className={`font-bold text-sm ${
                  metrics.activeSummary.pricedWithCostCount === 0
                    ? 'text-[#645269]'
                    : metrics.activeSummary.projectedNetProfitCents >= 0
                      ? 'text-[#197A4B]'
                      : 'text-[#B42318]'
                }`}
              >
                {metrics.activeSummary.pricedWithCostCount > 0
                  ? formatCents(metrics.activeSummary.projectedNetProfitCents, { signed: true })
                  : '—'}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* Pick up where you left off */}
      <section aria-label="Pick up where you left off" className="space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-[#E5DDD2] pb-3">
          <h2 className="font-display text-xl font-bold text-[#231426]">Pick up where you left off</h2>
          <button
            type="button"
            onClick={() => onNavigateTab('inventory')}
            className="text-xs font-semibold text-[#4F52FF] hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <span>All inventory</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {loadingData ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="bg-white border border-[#E5DDD2] rounded-2xl overflow-hidden animate-pulse">
                <div className="aspect-[4/3] bg-[#EFE8DD]" />
                <div className="p-4 space-y-2.5">
                  <div className="h-3 w-1/3 bg-[#EFE8DD] rounded" />
                  <div className="h-5 w-3/4 bg-[#EFE8DD] rounded" />
                  <div className="h-9 w-full bg-[#EFE8DD] rounded-xl" />
                </div>
              </div>
            ))}
          </div>
        ) : !hasPickupItems ? (
          <div className="bg-white border border-[#E5DDD2] rounded-2xl p-8 text-center space-y-3">
            <h3 className="font-display text-lg font-bold text-[#231426]">No finds in progress yet</h3>
            <p className="text-sm text-[#645269] max-w-md mx-auto">
              Tap “How much?” to snap a photo and check real market comps, or add an item manually to start building your resale shelf.
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => onStartHowMuch()}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] text-white text-sm font-semibold cursor-pointer"
              >
                Research first item
              </button>
              <button
                type="button"
                onClick={onAddManual}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FAF7F2] hover:bg-[#F3EDE3] border border-[#E5DDD2] text-[#231426] text-sm font-medium cursor-pointer"
              >
                Add manually
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-8">
            {pickupGroups.researching.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-[#645269]">
                  Unfinished research · {pickupGroups.researching.length}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {pickupGroups.researching.map(renderItemCard)}
                </div>
              </div>
            )}

            {pickupGroups.draftsReady.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-[#645269]">
                  Drafts ready to post · {pickupGroups.draftsReady.length}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {pickupGroups.draftsReady.map(renderItemCard)}
                </div>
              </div>
            )}

            {pickupGroups.activeListed.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-[#645269]">
                  Active listings · {pickupGroups.activeListed.length}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {pickupGroups.activeListed.map(renderItemCard)}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
