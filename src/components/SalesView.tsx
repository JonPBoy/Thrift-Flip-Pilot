import { useMemo } from 'react';
import { Download, Plus } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { exportSalesCsv } from '../lib/csvExport';
import { formatCents, isDateInCurrentMonth } from '../lib/money';
import { MARKETPLACE_LABELS } from '../types/models';

interface SalesViewProps {
  onOpenRecordSale: () => void;
}

export function SalesView({ onOpenRecordSale }: SalesViewProps) {
  const { sales, items } = useStore();

  const summary = useMemo(() => {
    let monthSalesCents = 0;
    let monthProfitCents = 0;
    let allRevenueCents = 0;
    let allProfitCents = 0;
    let incompleteCount = 0;

    for (const sale of sales) {
      const gross = sale.itemRevenueCents + sale.shippingCollectedCents;
      allRevenueCents += gross;
      if (sale.profitComplete && sale.netProfitCents !== null) {
        allProfitCents += sale.netProfitCents;
      } else {
        incompleteCount += 1;
      }
      if (isDateInCurrentMonth(sale.saleDate)) {
        monthSalesCents += gross;
        if (sale.profitComplete && sale.netProfitCents !== null) {
          monthProfitCents += sale.netProfitCents;
        }
      }
    }

    return {
      monthSalesCents,
      monthProfitCents,
      allRevenueCents,
      allProfitCents,
      incompleteCount,
    };
  }, [sales]);

  const hasSellableInventory = items.some((i) => i.quantity > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#231426]">Sales & Profit</h1>
          <p className="text-sm text-[#645269]">
            Realized ledger kept strictly separate from projected estimates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportSalesCsv(sales)}
            disabled={sales.length === 0}
            className="min-h-[42px] px-3.5 rounded-xl border border-[#E5DDD2] bg-white hover:bg-[#F3EDE3] disabled:opacity-50 text-xs font-semibold text-[#231426] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Sales CSV</span>
          </button>

          <button
            type="button"
            onClick={onOpenRecordSale}
            disabled={!hasSellableInventory}
            className="min-h-[42px] px-4 rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Record sale</span>
          </button>
        </div>
      </div>

      {/* Realized KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-[#E5DDD2] rounded-2xl p-4">
          <p className="text-xs text-[#645269]">Sales this month</p>
          <p className="tabular-money text-xl sm:text-2xl font-bold text-[#C84B17] mt-1">
            {formatCents(summary.monthSalesCents)}
          </p>
        </div>
        <div className="bg-white border border-[#E5DDD2] rounded-2xl p-4">
          <p className="text-xs text-[#645269]">Realized net profit (mo.)</p>
          <p
            className={`tabular-money text-xl sm:text-2xl font-bold mt-1 ${
              summary.monthProfitCents >= 0 ? 'text-[#197A4B]' : 'text-[#B42318]'
            }`}
          >
            {formatCents(summary.monthProfitCents)}
          </p>
        </div>
        <div className="bg-white border border-[#E5DDD2] rounded-2xl p-4">
          <p className="text-xs text-[#645269]">All-time sales</p>
          <p className="tabular-money text-xl sm:text-2xl font-bold text-[#231426] mt-1">
            {formatCents(summary.allRevenueCents)}
          </p>
        </div>
        <div className="bg-white border border-[#E5DDD2] rounded-2xl p-4">
          <p className="text-xs text-[#645269]">All-time realized profit</p>
          <p
            className={`tabular-money text-xl sm:text-2xl font-bold mt-1 ${
              summary.allProfitCents >= 0 ? 'text-[#197A4B]' : 'text-[#B42318]'
            }`}
          >
            {formatCents(summary.allProfitCents)}
          </p>
          {summary.incompleteCount > 0 && (
            <p className="text-[11px] text-[#C84B17] mt-0.5">
              {summary.incompleteCount} sale{summary.incompleteCount === 1 ? '' : 's'} missing cost
            </p>
          )}
        </div>
      </div>

      {/* Explicit Profit Formula Reference */}
      <div className="bg-[#F3EDE3] border border-[#E5DDD2] rounded-2xl px-4 py-3 text-xs text-[#231426]">
        <span className="font-semibold">Realized net profit formula: </span>
        <span className="text-[#645269]">
          item revenue + shipping collected − cost of units sold − fees − seller-paid shipping − other direct costs.
        </span>
      </div>

      {sales.length === 0 ? (
        <div className="bg-white border border-[#E5DDD2] rounded-2xl p-8 text-center space-y-2.5">
          <h2 className="font-display text-lg font-bold text-[#231426]">No sales recorded yet</h2>
          <p className="text-sm text-[#645269] max-w-md mx-auto">
            {hasSellableInventory
              ? 'When an item sells locally or on a marketplace, tap “Record sale” to deduct stock and lock in realized net profit.'
              : 'Add an item to your inventory first, then record its sale once a buyer pays.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E5DDD2] rounded-2xl overflow-hidden divide-y divide-[#F0E9DF]">
          {sales.map((sale) => (
            <article key={sale.id} className="p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#645269]">
                    <span className="tabular-money">{sale.saleDate}</span>
                    <span aria-hidden="true">·</span>
                    <span>{MARKETPLACE_LABELS[sale.marketplace]}</span>
                    <span aria-hidden="true">·</span>
                    <span>Qty {sale.quantitySold}</span>
                  </div>
                  <h2 className="font-display text-base font-bold text-[#231426] mt-0.5">
                    {sale.itemNameSnapshot}
                  </h2>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-xs text-[#645269]">Realized net profit</p>
                  {sale.profitComplete && sale.netProfitCents !== null ? (
                    <p
                      className={`tabular-money text-lg font-bold ${
                        sale.netProfitCents >= 0 ? 'text-[#197A4B]' : 'text-[#B42318]'
                      }`}
                    >
                      {formatCents(sale.netProfitCents, { signed: true })}
                    </p>
                  ) : (
                    <p className="text-sm font-semibold text-[#C84B17]">Incomplete (cost unknown)</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 pt-2 border-t border-[#F6F1EA] text-xs">
                <div>
                  <p className="text-[#645269]">Item revenue</p>
                  <p className="tabular-money font-semibold text-[#231426] mt-0.5">
                    {formatCents(sale.itemRevenueCents)}
                  </p>
                </div>
                <div>
                  <p className="text-[#645269]">Ship collected</p>
                  <p className="tabular-money font-medium text-[#231426] mt-0.5">
                    +{formatCents(sale.shippingCollectedCents)}
                  </p>
                </div>
                <div>
                  <p className="text-[#645269]">Unit cost</p>
                  <p className="tabular-money font-medium text-[#231426] mt-0.5">
                    {sale.costOfUnitsSoldCents !== null ? `-${formatCents(sale.costOfUnitsSoldCents)}` : 'Unknown'}
                  </p>
                </div>
                <div>
                  <p className="text-[#645269]">Fees</p>
                  <p className="tabular-money font-medium text-[#231426] mt-0.5">
                    -{formatCents(sale.marketplaceFeesCents)}
                  </p>
                </div>
                <div>
                  <p className="text-[#645269]">Seller shipping</p>
                  <p className="tabular-money font-medium text-[#231426] mt-0.5">
                    -{formatCents(sale.sellerPaidShippingCents)}
                  </p>
                </div>
                <div>
                  <p className="text-[#645269]">Other costs</p>
                  <p className="tabular-money font-medium text-[#231426] mt-0.5">
                    -{formatCents(sale.otherDirectCostsCents)}
                  </p>
                </div>
              </div>

              {sale.notes && <p className="text-xs text-[#645269]">{sale.notes}</p>}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
