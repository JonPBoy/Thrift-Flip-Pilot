import React, { useMemo, useState } from 'react';
import Papa from 'papaparse';
import { AlertTriangle, CheckCircle2, Download, Upload, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { downloadSampleImportTemplateCsv } from '../lib/csvExport';
import { parseDollarsToCents, sanitizeExternalUrl } from '../lib/money';
import {
  ITEM_CATEGORIES,
  type InventoryItem,
  type ItemCondition,
  type ListingStatus,
  type MarketplaceKey,
} from '../types/models';

interface CsvImportModalProps {
  onClose: () => void;
}

type TargetField =
  | 'name'
  | 'sku'
  | 'brand'
  | 'model'
  | 'category'
  | 'condition'
  | 'unitCost'
  | 'quantity'
  | 'acquisitionDate'
  | 'storageLocation'
  | 'askingPrice'
  | 'notes'
  | 'draftDescription'
  | 'facebookUrl'
  | 'facebookStatus'
  | 'ebayUrl'
  | 'ebayStatus'
  | 'craigslistUrl'
  | 'craigslistStatus'
  | 'offerupUrl'
  | 'offerupStatus';

const FIELD_DEFINITIONS: Array<{ key: TargetField; label: string; aliases: string[] }> = [
  { key: 'name', label: 'Item Name *', aliases: ['item name', 'name', 'title', 'item', 'product'] },
  { key: 'sku', label: 'SKU', aliases: ['sku', 'id', 'code', 'item id'] },
  { key: 'brand', label: 'Brand', aliases: ['brand', 'maker', 'manufacturer'] },
  { key: 'model', label: 'Model', aliases: ['model', 'model number', 'part number'] },
  { key: 'category', label: 'Category', aliases: ['category', 'dept', 'department', 'type'] },
  { key: 'condition', label: 'Condition', aliases: ['condition', 'cond'] },
  { key: 'unitCost', label: 'Unit Cost ($)', aliases: ['unit cost', 'cost', 'unit cost ($)', 'purchase price', 'cog', 'cogs', 'paid'] },
  { key: 'quantity', label: 'Quantity', aliases: ['quantity', 'qty', 'quantity available', 'stock', 'count'] },
  { key: 'acquisitionDate', label: 'Acquisition Date', aliases: ['acquisition date', 'date bought', 'purchase date', 'date'] },
  { key: 'storageLocation', label: 'Storage Location', aliases: ['storage location', 'location', 'bin', 'shelf', 'storage'] },
  { key: 'askingPrice', label: 'Asking / List Price ($)', aliases: ['asking price', 'list price', 'recommended ask', 'recommended ask ($)', 'price'] },
  { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'comments'] },
  { key: 'draftDescription', label: 'Draft Description', aliases: ['draft description', 'description', 'listing draft'] },
  { key: 'facebookUrl', label: 'Facebook URL', aliases: ['facebook url', 'fb url', 'facebook link'] },
  { key: 'facebookStatus', label: 'Facebook Status', aliases: ['facebook status', 'fb status'] },
  { key: 'ebayUrl', label: 'eBay URL', aliases: ['ebay url', 'ebay link'] },
  { key: 'ebayStatus', label: 'eBay Status', aliases: ['ebay status'] },
  { key: 'craigslistUrl', label: 'Craigslist URL', aliases: ['craigslist url', 'cl url'] },
  { key: 'craigslistStatus', label: 'Craigslist Status', aliases: ['craigslist status', 'cl status'] },
  { key: 'offerupUrl', label: 'OfferUp URL', aliases: ['offerup url', 'offer up url', 'offerup link'] },
  { key: 'offerupStatus', label: 'OfferUp Status', aliases: ['offerup status', 'offer up status'] },
];

function parseCondition(raw: string): ItemCondition {
  const lower = raw.trim().toLowerCase();
  if (!lower) return 'unknown';
  if (lower.includes('new') && lower.includes('like')) return 'like_new';
  if (lower === 'new' || lower.includes('sealed') || lower.includes('nwt')) return 'new';
  if (lower.includes('good') || lower.includes('very good')) return 'good';
  if (lower.includes('fair') || lower.includes('wear') || lower.includes('worn')) return 'fair';
  if (lower.includes('part') || lower.includes('broken') || lower.includes('untested')) return 'parts';
  return 'unknown';
}

function parseListingStatus(raw: string): ListingStatus {
  const lower = raw.trim().toLowerCase();
  if (lower === 'posted' || lower === 'active' || lower === 'live' || lower === 'listed') return 'posted';
  if (lower === 'paused' || lower === 'hold') return 'paused';
  if (lower === 'sold') return 'sold';
  if (lower === 'ended' || lower === 'closed' || lower === 'removed') return 'ended';
  return 'draft';
}

type DuplicateAction = 'update' | 'create_new' | 'skip';

export function CsvImportModal({ onClose }: CsvImportModalProps) {
  const { items, createBlankItemDraft, saveItem, openOrCreateListingsForItem, updateListing } = useStore();

  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Array<Record<string, string>>>([]);
  const [mapping, setMapping] = useState<Record<TargetField, string>>({} as Record<TargetField, string>);
  const [dupDecisions, setDupDecisions] = useState<Record<number, DuplicateAction>>({});
  const [parseError, setParseError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<{
    imported: number;
    updated: number;
    skipped: number;
    needsCorrection: Array<{ rowNum: number; reason: string }>;
  } | null>(null);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParseError(null);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        if (res.errors.length > 0 && res.data.length === 0) {
          setParseError(res.errors[0].message || 'Could not parse CSV file.');
          return;
        }
        const cols = res.meta.fields ?? [];
        setHeaders(cols);
        setRows(res.data);

        // Auto-map columns by matching known aliases
        const autoMap = {} as Record<TargetField, string>;
        for (const def of FIELD_DEFINITIONS) {
          const match = cols.find((col) => def.aliases.includes(col.trim().toLowerCase()));
          autoMap[def.key] = match ?? '';
        }
        setMapping(autoMap);
        setDupDecisions({});
      },
      error: (err) => {
        setParseError(err.message || 'CSV read error.');
      },
    });
  };

  const getVal = (row: Record<string, string>, field: TargetField): string => {
    const col = mapping[field];
    if (!col) return '';
    return String(row[col] ?? '').trim();
  };

  const analyzedRows = useMemo(() => {
    return rows.map((row, idx) => {
      const name = getVal(row, 'name');
      const sku = getVal(row, 'sku');
      const costRaw = getVal(row, 'unitCost');
      const qtyRaw = getVal(row, 'quantity');

      const errors: string[] = [];
      if (!name) errors.push('Missing item name');

      // Cost validation: blank = unknown (null), "0" / "$0.00" = free (0 cents), negative/NaN = error
      let unitCostCents: number | null = null;
      if (costRaw !== '') {
        const parsedCost = parseDollarsToCents(costRaw);
        if (parsedCost === null) {
          errors.push(`Invalid cost "${costRaw}"`);
        } else {
          unitCostCents = parsedCost;
        }
      }

      let quantity = 1;
      if (qtyRaw !== '') {
        const parsedQty = Number(qtyRaw);
        if (!Number.isInteger(parsedQty) || parsedQty < 0) {
          errors.push(`Invalid quantity "${qtyRaw}"`);
        } else {
          quantity = parsedQty;
        }
      }

      // Duplicate detection: match SKU first, then case-insensitive exact name
      const skuMatch = sku
        ? items.find((it) => it.sku && it.sku.toLowerCase() === sku.toLowerCase()) ?? null
        : null;
      const nameMatch =
        !skuMatch && name
          ? items.find((it) => it.name.toLowerCase() === name.toLowerCase()) ?? null
          : null;

      const matchedItem = skuMatch ?? nameMatch;
      const matchReason = skuMatch
        ? `Matches existing SKU (${skuMatch.sku})`
        : nameMatch
          ? `Possible duplicate name ("${nameMatch.name}")`
          : null;

      const defaultDecision: DuplicateAction = skuMatch ? 'update' : nameMatch ? 'skip' : 'create_new';

      return {
        idx,
        rowNum: idx + 2,
        row,
        name,
        sku,
        unitCostCents,
        quantity,
        errors,
        matchedItem,
        matchReason,
        decision: dupDecisions[idx] ?? defaultDecision,
      };
    });
  }, [rows, mapping, items, dupDecisions]);

  const handleRunImport = async () => {
    setImporting(true);
    let imported = 0;
    let updated = 0;
    let skipped = 0;
    const needsCorrection: Array<{ rowNum: number; reason: string }> = [];

    try {
      for (const entry of analyzedRows) {
        if (entry.errors.length > 0) {
          needsCorrection.push({ rowNum: entry.rowNum, reason: entry.errors.join('; ') });
          continue;
        }
        if (entry.matchedItem && entry.decision === 'skip') {
          skipped += 1;
          continue;
        }

        const row = entry.row;
        const rawCategory = getVal(row, 'category');
        const category =
          ITEM_CATEGORIES.find((c) => c.toLowerCase() === rawCategory.toLowerCase()) ??
          (rawCategory || 'Other');
        const askingCents = parseDollarsToCents(getVal(row, 'askingPrice'));

        const isUpdating = Boolean(entry.matchedItem && entry.decision === 'update');
        const base: InventoryItem = isUpdating ? { ...entry.matchedItem! } : createBlankItemDraft();

        const fbUrl = sanitizeExternalUrl(getVal(row, 'facebookUrl'));
        const fbStatusRaw = getVal(row, 'facebookStatus');
        const ebUrl = sanitizeExternalUrl(getVal(row, 'ebayUrl'));
        const ebStatusRaw = getVal(row, 'ebayStatus');
        const clUrl = sanitizeExternalUrl(getVal(row, 'craigslistUrl'));
        const clStatusRaw = getVal(row, 'craigslistStatus');
        const ouUrl = sanitizeExternalUrl(getVal(row, 'offerupUrl'));
        const ouStatusRaw = getVal(row, 'offerupStatus');
        const draftDesc = getVal(row, 'draftDescription');

        const anyPosted = [fbStatusRaw, ebStatusRaw, clStatusRaw, ouStatusRaw].some(
          (s) => parseListingStatus(s) === 'posted',
        );

        const nextItem: InventoryItem = {
          ...base,
          name: entry.name,
          sku: entry.sku || base.sku,
          brand: getVal(row, 'brand') || base.brand,
          model: getVal(row, 'model') || base.model,
          category,
          condition: getVal(row, 'condition') ? parseCondition(getVal(row, 'condition')) : base.condition,
          unitCostCents: entry.unitCostCents,
          quantity: entry.quantity,
          acquisitionDate: getVal(row, 'acquisitionDate') || base.acquisitionDate,
          storageLocation: getVal(row, 'storageLocation') || base.storageLocation,
          recommendedAskCents: askingCents ?? base.recommendedAskCents,
          notes: getVal(row, 'notes') || base.notes,
          lifecycleStatus: anyPosted
            ? 'listed'
            : fbUrl || ebUrl || clUrl || ouUrl || draftDesc
              ? 'draft_ready'
              : entry.quantity === 0
                ? 'sold'
                : base.lifecycleStatus,
        };

        const hasMarketplaceData = Boolean(
          fbUrl || fbStatusRaw || ebUrl || ebStatusRaw || clUrl || clStatusRaw || ouUrl || ouStatusRaw || draftDesc,
        );

        if (hasMarketplaceData) {
          await openOrCreateListingsForItem(nextItem);
          const mpUpdates: Array<{ mp: MarketplaceKey; url: string; statusRaw: string }> = [
            { mp: 'facebook', url: fbUrl, statusRaw: fbStatusRaw },
            { mp: 'ebay', url: ebUrl, statusRaw: ebStatusRaw },
            { mp: 'craigslist', url: clUrl, statusRaw: clStatusRaw },
            { mp: 'offerup', url: ouUrl, statusRaw: ouStatusRaw },
          ];
          for (const u of mpUpdates) {
            if (u.url || u.statusRaw || draftDesc || askingCents !== null) {
              await updateListing(`${nextItem.id}_${u.mp}`, {
                ...(u.url ? { listingUrl: u.url } : {}),
                ...(u.statusRaw ? { status: parseListingStatus(u.statusRaw) } : {}),
                ...(draftDesc ? { description: draftDesc } : {}),
                ...(askingCents !== null ? { askingPriceCents: askingCents } : {}),
              });
            }
          }
        } else {
          await saveItem(nextItem);
        }

        if (isUpdating) updated += 1;
        else imported += 1;
      }

      setReport({ imported, updated, skipped, needsCorrection });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#231426]/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-import-title"
    >
      <div className="w-full sm:max-w-3xl bg-white rounded-t-3xl sm:rounded-2xl border border-[#E5DDD2] max-h-[92vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-[#E5DDD2] px-5 py-4 flex items-center justify-between z-10">
          <div>
            <h2 id="csv-import-title" className="font-display text-lg font-bold text-[#231426]">
              Import Google Sheets CSV
            </h2>
            <p className="text-xs text-[#645269]">
              $0 stays free ($0.00), blank costs stay unknown, and existing SKUs are matched automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#645269] hover:bg-[#FAF7F2] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {report ? (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#F3FAF6] border border-[#CBE8D6] p-5 flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-[#197A4B] shrink-0" />
                <div className="space-y-1 text-sm">
                  <p className="font-display font-bold text-[#231426]">Import complete</p>
                  <p className="text-[#645269]">
                    {report.imported} imported · {report.updated} updated by SKU · {report.skipped} skipped ·{' '}
                    {report.needsCorrection.length} needs correction
                  </p>
                </div>
              </div>

              {report.needsCorrection.length > 0 && (
                <div className="rounded-xl border border-[#F3C5C0] bg-[#FFF7F6] p-4 space-y-2">
                  <p className="text-xs font-semibold text-[#B42318]">Rows needing correction</p>
                  <ul className="space-y-1 text-xs text-[#231426]">
                    {report.needsCorrection.map((issue) => (
                      <li key={issue.rowNum}>
                        Row {issue.rowNum}: {issue.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[46px] rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] text-white font-semibold text-sm cursor-pointer"
              >
                Return to Inventory
              </button>
            </div>
          ) : rows.length === 0 ? (
            <div className="space-y-4">
              <label className="block w-full rounded-2xl border-2 border-dashed border-[#CFC3B4] hover:border-[#4F52FF] bg-[#FAF7F2] p-8 text-center cursor-pointer transition-colors">
                <Upload className="w-7 h-7 text-[#4F52FF] mx-auto mb-2" />
                <p className="font-display font-bold text-base text-[#231426]">
                  Choose a CSV file exported from Google Sheets
                </p>
                <p className="text-xs text-[#645269] mt-1">
                  Preserves SKUs, quantities, $0 vs blank costs, listing drafts, URLs, and statuses.
                </p>
                <input type="file" accept=".csv,text/csv" onChange={handleFile} className="hidden" />
              </label>

              {parseError && <p className="text-xs text-[#B42318]">{parseError}</p>}

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-[#645269]">Need a starting format?</span>
                <button
                  type="button"
                  onClick={downloadSampleImportTemplateCsv}
                  className="text-xs font-semibold text-[#4F52FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download sample CSV</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Column Mapping */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-[#231426]">
                    1. Map your CSV columns ({rows.length} rows detected)
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setRows([]);
                      setHeaders([]);
                    }}
                    className="text-xs text-[#645269] hover:text-[#231426] cursor-pointer"
                  >
                    Choose another file
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {FIELD_DEFINITIONS.map((def) => (
                    <div key={def.key}>
                      <label className="block text-[11px] font-medium text-[#645269] mb-1">
                        {def.label}
                      </label>
                      <select
                        value={mapping[def.key] || ''}
                        onChange={(e) => setMapping((prev) => ({ ...prev, [def.key]: e.target.value }))}
                        className="w-full min-h-[38px] rounded-lg border border-[#E5DDD2] bg-[#FAF7F2] px-2.5 text-xs text-[#231426]"
                      >
                        <option value="">— Ignore —</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              {/* Preview & Duplicate Review */}
              <div className="space-y-2.5">
                <h3 className="font-display text-sm font-bold text-[#231426]">
                  2. Preview rows & duplicate check
                </h3>
                <div className="border border-[#E5DDD2] rounded-xl overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#FAF7F2] border-b border-[#E5DDD2] text-[#645269]">
                        <th className="py-2 px-3">Row</th>
                        <th className="py-2 px-3">Item</th>
                        <th className="py-2 px-3">SKU</th>
                        <th className="py-2 px-3 text-right">Cost</th>
                        <th className="py-2 px-3 text-right">Qty</th>
                        <th className="py-2 px-3">Status / Duplicate action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0E9DF]">
                      {analyzedRows.slice(0, 25).map((r) => (
                        <tr key={r.idx}>
                          <td className="py-2 px-3 tabular-money text-[#645269]">{r.rowNum}</td>
                          <td className="py-2 px-3 font-medium text-[#231426] max-w-[180px] truncate">
                            {r.name || '—'}
                          </td>
                          <td className="py-2 px-3 tabular-money text-[#645269]">{r.sku || '—'}</td>
                          <td className="py-2 px-3 text-right tabular-money">
                            {r.unitCostCents === null
                              ? 'Unknown'
                              : r.unitCostCents === 0
                                ? '$0.00 (Free)'
                                : `$${(r.unitCostCents / 100).toFixed(2)}`}
                          </td>
                          <td className="py-2 px-3 text-right tabular-money">{r.quantity}</td>
                          <td className="py-2 px-3">
                            {r.errors.length > 0 ? (
                              <span className="text-[#B42318] font-medium">{r.errors.join(', ')}</span>
                            ) : r.matchedItem ? (
                              <div className="flex items-center gap-2">
                                <AlertTriangle className="w-3.5 h-3.5 text-[#C84B17] shrink-0" />
                                <select
                                  aria-label={`Action for row ${r.rowNum}`}
                                  value={r.decision}
                                  onChange={(e) =>
                                    setDupDecisions((prev) => ({
                                      ...prev,
                                      [r.idx]: e.target.value as DuplicateAction,
                                    }))
                                  }
                                  className="rounded-lg border border-[#E5DDD2] bg-[#FAF7F2] px-2 py-1 text-xs"
                                >
                                  <option value="update">Update existing ({r.matchReason})</option>
                                  <option value="create_new">Import as new</option>
                                  <option value="skip">Skip duplicate</option>
                                </select>
                              </div>
                            ) : (
                              <span className="text-[#197A4B] font-medium">Ready to import</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {analyzedRows.length > 25 && (
                  <p className="text-xs text-[#645269]">Showing first 25 of {analyzedRows.length} rows.</p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E5DDD2]">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-4 text-sm font-medium text-[#645269] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleRunImport()}
                  className="min-h-[44px] px-5 rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
                >
                  {importing ? 'Importing…' : `Import ${analyzedRows.length} row${analyzedRows.length === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
