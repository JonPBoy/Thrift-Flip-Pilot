import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, ExternalLink, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { createStableId } from '../lib/firestoreStore';
import {
  centsToInputString,
  computeRealizedSaleMath,
  formatCents,
  getTodayIsoDate,
  parseDollarsToCents,
  sanitizeExternalUrl,
} from '../lib/money';
import {
  MARKETPLACE_LABELS,
  type InventoryItem,
  type MarketplaceKey,
  type MarketplaceListing,
  type SaleMarketplace,
} from '../types/models';

interface RecordSaleModalProps {
  initialItem: InventoryItem | null;
  preferredMarketplace?: MarketplaceKey;
  onClose: () => void;
}

export function RecordSaleModal({
  initialItem,
  preferredMarketplace,
  onClose,
}: RecordSaleModalProps) {
  const { items, getItemListings, recordSale, updateListing } = useStore();

  const sellableItems = useMemo(() => items.filter((i) => i.quantity > 0), [items]);
  const [selectedItemId, setSelectedItemId] = useState<string>(
    initialItem?.id ?? sellableItems[0]?.id ?? '',
  );

  const selectedItem = items.find((i) => i.id === selectedItemId) ?? null;

  // Unique deterministic sale ID per modal session guards against duplicate submissions
  const [saleSessionId] = useState(() => createStableId('sal'));

  const [marketplace, setMarketplace] = useState<SaleMarketplace>(preferredMarketplace ?? 'local_cash');
  const [quantitySold, setQuantitySold] = useState<number>(1);
  const [saleDate, setSaleDate] = useState<string>(getTodayIsoDate());
  const [unitPriceText, setUnitPriceText] = useState<string>(() =>
    centsToInputString(initialItem?.recommendedAskCents ?? initialItem?.quickSaleCents),
  );
  const [shippingCollectedText, setShippingCollectedText] = useState<string>('0.00');
  const [feesText, setFeesText] = useState<string>('0.00');
  const [sellerShippingText, setSellerShippingText] = useState<string>('0.00');
  const [otherCostsText, setOtherCostsText] = useState<string>('0.00');
  const [notes, setNotes] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completedState, setCompletedState] = useState<{
    netProfitCents: number | null;
    profitComplete: boolean;
    remainingQuantity: number;
    activeOtherListings: MarketplaceListing[];
  } | null>(null);

  const unitSalePriceCents = parseDollarsToCents(unitPriceText) ?? 0;
  const shippingCollectedCents = parseDollarsToCents(shippingCollectedText) ?? 0;
  const marketplaceFeesCents = parseDollarsToCents(feesText) ?? 0;
  const sellerPaidShippingCents = parseDollarsToCents(sellerShippingText) ?? 0;
  const otherDirectCostsCents = parseDollarsToCents(otherCostsText) ?? 0;

  const preview = useMemo(
    () =>
      computeRealizedSaleMath({
        quantitySold: Math.max(1, quantitySold),
        unitSalePriceCents,
        shippingCollectedCents,
        marketplaceFeesCents,
        sellerPaidShippingCents,
        otherDirectCostsCents,
        unitCostCents: selectedItem?.unitCostCents ?? null,
      }),
    [
      quantitySold,
      unitSalePriceCents,
      shippingCollectedCents,
      marketplaceFeesCents,
      sellerPaidShippingCents,
      otherDirectCostsCents,
      selectedItem?.unitCostCents,
    ],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !selectedItem) return;

    if (quantitySold < 1 || quantitySold > selectedItem.quantity) {
      setError(`Quantity must be between 1 and ${selectedItem.quantity}.`);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const trackedMp: MarketplaceKey | null =
        marketplace === 'facebook' || marketplace === 'ebay' || marketplace === 'craigslist' || marketplace === 'offerup'
          ? marketplace
          : null;

      const outcome = await recordSale({
        saleId: saleSessionId,
        idempotencyKey: saleSessionId,
        itemId: selectedItem.id,
        marketplace,
        quantitySold,
        saleDate,
        unitSalePriceCents,
        shippingCollectedCents,
        marketplaceFeesCents,
        sellerPaidShippingCents,
        otherDirectCostsCents,
        notes,
        markMarketplaceListingSold: trackedMp,
      });

      const activeOtherListings =
        outcome.remainingQuantity === 0
          ? getItemListings(selectedItem.id).filter(
              (l) =>
                (l.status === 'posted' || l.status === 'paused') &&
                l.marketplace !== trackedMp,
            )
          : [];

      setCompletedState({
        netProfitCents: outcome.sale.netProfitCents,
        profitComplete: outcome.sale.profitComplete,
        remainingQuantity: outcome.remainingQuantity,
        activeOtherListings,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record sale.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkListingEnded = async (listingId: string) => {
    await updateListing(listingId, { status: 'ended' });
    setCompletedState((prev) =>
      prev
        ? {
            ...prev,
            activeOtherListings: prev.activeOtherListings.filter((l) => l.id !== listingId),
          }
        : null,
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#231426]/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="record-sale-title"
    >
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-[#E5DDD2] max-h-[92vh] overflow-y-auto"
      >
        <div className="sticky top-0 bg-white border-b border-[#E5DDD2] px-5 py-4 flex items-center justify-between z-10">
          <h2 id="record-sale-title" className="font-display text-lg font-bold text-[#231426]">
            {completedState ? 'Sale recorded' : 'Record sale'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#645269] hover:text-[#231426] hover:bg-[#FAF7F2] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {completedState ? (
          <div className="p-5 sm:p-6 space-y-5">
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.22 }}
              className="rounded-2xl bg-[#F3FAF6] border border-[#CBE8D6] p-5 text-center space-y-2"
            >
              <CheckCircle2 className="w-9 h-9 text-[#197A4B] mx-auto" />
              <p className="text-xs font-semibold text-[#197A4B]">Stock updated atomically</p>
              {completedState.profitComplete && completedState.netProfitCents !== null ? (
                <p className="tabular-money text-3xl font-bold text-[#231426]">
                  {formatCents(completedState.netProfitCents, { signed: true })}
                  <span className="block text-xs font-sans font-normal text-[#645269] mt-0.5">
                    realized net profit
                  </span>
                </p>
              ) : (
                <p className="text-base font-bold text-[#C84B17]">
                  Profit incomplete (unit cost unknown)
                </p>
              )}
              <p className="text-xs text-[#645269]">
                {completedState.remainingQuantity > 0
                  ? `${completedState.remainingQuantity} unit${completedState.remainingQuantity === 1 ? '' : 's'} remaining in stock.`
                  : 'Final unit sold — stock is now 0.'}
              </p>
            </motion.div>

            {/* Surface any other active listings when the final unit sells */}
            {completedState.remainingQuantity === 0 && completedState.activeOtherListings.length > 0 && (
              <div className="rounded-2xl border border-[#E8D5C4] bg-[#FAF3EB] p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#C84B17] shrink-0 mt-0.5" />
                  <div className="text-xs space-y-0.5">
                    <p className="font-semibold text-[#231426]">
                      Take down your other active listings
                    </p>
                    <p className="text-[#645269]">
                      Your last unit just sold. Remove these cross-posted listings manually and mark them Ended here:
                    </p>
                  </div>
                </div>
                <ul className="space-y-2">
                  {completedState.activeOtherListings.map((l) => (
                    <li
                      key={l.id}
                      className="flex items-center justify-between gap-2 bg-white border border-[#E5DDD2] rounded-xl px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#231426]">
                          {MARKETPLACE_LABELS[l.marketplace]}
                        </p>
                        {sanitizeExternalUrl(l.listingUrl) && (
                          <a
                            href={sanitizeExternalUrl(l.listingUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] text-[#4F52FF] hover:underline inline-flex items-center gap-1"
                          >
                            <span>Open listing</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleMarkListingEnded(l.id)}
                        className="min-h-[36px] px-3 rounded-lg bg-[#231426] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Mark Ended
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[48px] rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] text-white font-semibold text-sm cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            <div>
              <label htmlFor="sale-item" className="block text-xs font-medium text-[#645269] mb-1">
                Item
              </label>
              <select
                id="sale-item"
                required
                value={selectedItemId}
                onChange={(e) => {
                  setSelectedItemId(e.target.value);
                  setQuantitySold(1);
                  const next = items.find((i) => i.id === e.target.value);
                  if (next) {
                    setUnitPriceText(centsToInputString(next.recommendedAskCents ?? next.quickSaleCents));
                  }
                }}
                className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 text-sm font-medium text-[#231426]"
              >
                {sellableItems.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} ({it.quantity} in stock)
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="sale-channel" className="block text-xs font-medium text-[#645269] mb-1">
                  Where it sold
                </label>
                <select
                  id="sale-channel"
                  value={marketplace}
                  onChange={(e) => setMarketplace(e.target.value as SaleMarketplace)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 text-sm text-[#231426]"
                >
                  {(Object.keys(MARKETPLACE_LABELS) as SaleMarketplace[]).map((mp) => (
                    <option key={mp} value={mp}>
                      {MARKETPLACE_LABELS[mp]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="sale-date" className="block text-xs font-medium text-[#645269] mb-1">
                  Sale date
                </label>
                <input
                  id="sale-date"
                  type="date"
                  required
                  value={saleDate}
                  onChange={(e) => setSaleDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 tabular-money text-sm text-[#231426]"
                />
              </div>

              <div>
                <label htmlFor="sale-qty" className="block text-xs font-medium text-[#645269] mb-1">
                  Qty sold (max {selectedItem?.quantity ?? 0})
                </label>
                <input
                  id="sale-qty"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={selectedItem?.quantity ?? 1}
                  required
                  value={quantitySold}
                  onChange={(e) =>
                    setQuantitySold(
                      Math.max(1, Math.min(selectedItem?.quantity ?? 1, parseInt(e.target.value || '1', 10) || 1)),
                    )
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 tabular-money text-sm text-[#231426]"
                />
              </div>

              <div>
                <label htmlFor="sale-price" className="block text-xs font-medium text-[#645269] mb-1">
                  Unit sale price ($)
                </label>
                <input
                  id="sale-price"
                  type="text"
                  inputMode="decimal"
                  required
                  value={unitPriceText}
                  onChange={(e) => setUnitPriceText(e.target.value)}
                  placeholder="0.00"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 tabular-money text-sm font-semibold text-[#231426]"
                />
              </div>

              <div>
                <label htmlFor="sale-ship-in" className="block text-xs font-medium text-[#645269] mb-1">
                  Shipping collected ($)
                </label>
                <input
                  id="sale-ship-in"
                  type="text"
                  inputMode="decimal"
                  value={shippingCollectedText}
                  onChange={(e) => setShippingCollectedText(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 tabular-money text-sm text-[#231426]"
                />
              </div>

              <div>
                <label htmlFor="sale-fees" className="block text-xs font-medium text-[#645269] mb-1">
                  Marketplace fees ($)
                </label>
                <input
                  id="sale-fees"
                  type="text"
                  inputMode="decimal"
                  value={feesText}
                  onChange={(e) => setFeesText(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 tabular-money text-sm text-[#231426]"
                />
              </div>

              <div>
                <label htmlFor="sale-ship-out" className="block text-xs font-medium text-[#645269] mb-1">
                  Seller-paid shipping ($)
                </label>
                <input
                  id="sale-ship-out"
                  type="text"
                  inputMode="decimal"
                  value={sellerShippingText}
                  onChange={(e) => setSellerShippingText(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 tabular-money text-sm text-[#231426]"
                />
              </div>

              <div>
                <label htmlFor="sale-other" className="block text-xs font-medium text-[#645269] mb-1">
                  Other direct costs ($)
                </label>
                <input
                  id="sale-other"
                  type="text"
                  inputMode="decimal"
                  value={otherCostsText}
                  onChange={(e) => setOtherCostsText(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 tabular-money text-sm text-[#231426]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="sale-notes" className="block text-xs font-medium text-[#645269] mb-1">
                Notes (optional)
              </label>
              <input
                id="sale-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Cash porch pickup, packing supplies"
                className="w-full min-h-[42px] rounded-xl border border-[#E5DDD2] bg-[#FAF7F2] px-3 text-sm text-[#231426]"
              />
            </div>

            {/* Live Exact Profit Breakdown */}
            <div className="rounded-2xl bg-[#FAF7F2] border border-[#E5DDD2] p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#645269]">Item revenue ({quantitySold} × {formatCents(unitSalePriceCents)})</span>
                <span className="tabular-money font-semibold">{formatCents(preview.itemRevenueCents)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#645269]">+ Shipping collected</span>
                <span className="tabular-money">{formatCents(shippingCollectedCents)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#645269]">− Cost of units sold</span>
                <span className="tabular-money">
                  {preview.costOfUnitsSoldCents !== null ? formatCents(preview.costOfUnitsSoldCents) : 'Unknown'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#645269]">− Fees, shipping & other direct costs</span>
                <span className="tabular-money">
                  {formatCents(marketplaceFeesCents + sellerPaidShippingCents + otherDirectCostsCents)}
                </span>
              </div>
              <div className="pt-2 border-t border-[#E5DDD2] flex items-baseline justify-between">
                <span className="font-semibold text-[#231426]">Realized net profit</span>
                {preview.profitComplete && preview.netProfitCents !== null ? (
                  <span
                    className={`tabular-money text-lg font-bold ${
                      preview.netProfitCents >= 0 ? 'text-[#197A4B]' : 'text-[#B42318]'
                    }`}
                  >
                    {formatCents(preview.netProfitCents, { signed: true })}
                  </span>
                ) : (
                  <span className="font-semibold text-[#C84B17]">Incomplete (cost unknown)</span>
                )}
              </div>
            </div>

            {error && <p className="text-xs text-[#B42318] font-medium">{error}</p>}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[46px] px-4 rounded-xl text-sm font-medium text-[#645269] hover:text-[#231426] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !selectedItem}
                className="min-h-[46px] px-6 rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
              >
                {submitting ? 'Recording…' : 'Confirm sale'}
              </button>
            </div>
          </form>
        )}
      </motion.div>
    </div>
  );
}
