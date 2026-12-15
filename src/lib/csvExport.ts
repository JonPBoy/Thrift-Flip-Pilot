import Papa from 'papaparse';
import type { InventoryItem, MarketplaceListing, SaleRecord } from '../types/models';
import { CONDITION_LABELS, LIFECYCLE_LABELS, MARKETPLACE_LABELS } from '../types/models';

function triggerCsvDownload(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function centsToCsvDollar(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '';
  return (cents / 100).toFixed(2);
}

export function exportInventoryCsv(items: InventoryItem[], listings: MarketplaceListing[]) {
  const rows = items.map((item) => {
    const fb = listings.find((l) => l.itemId === item.id && l.marketplace === 'facebook');
    const eb = listings.find((l) => l.itemId === item.id && l.marketplace === 'ebay');
    const cl = listings.find((l) => l.itemId === item.id && l.marketplace === 'craigslist');
    const ou = listings.find((l) => l.itemId === item.id && l.marketplace === 'offerup');

    return {
      SKU: item.sku,
      'Item Name': item.name,
      Brand: item.brand,
      Model: item.model,
      Category: item.category,
      Condition: CONDITION_LABELS[item.condition] ?? item.condition,
      'Unit Cost ($)': centsToCsvDollar(item.unitCostCents),
      'Quantity Available': item.quantity,
      'Quantity Sold': item.quantitySold,
      'Acquisition Date': item.acquisitionDate,
      'Storage Location': item.storageLocation,
      'Estimated Low ($)': centsToCsvDollar(item.estimatedLowCents),
      'Estimated High ($)': centsToCsvDollar(item.estimatedHighCents),
      'Quick Sale ($)': centsToCsvDollar(item.quickSaleCents),
      'Recommended Ask ($)': centsToCsvDollar(item.recommendedAskCents),
      'Lifecycle Status': LIFECYCLE_LABELS[item.lifecycleStatus] ?? item.lifecycleStatus,
      'Facebook Status': fb?.status ?? '',
      'Facebook URL': fb?.listingUrl ?? '',
      'eBay Status': eb?.status ?? '',
      'eBay URL': eb?.listingUrl ?? '',
      'Craigslist Status': cl?.status ?? '',
      'Craigslist URL': cl?.listingUrl ?? '',
      'OfferUp Status': ou?.status ?? '',
      'OfferUp URL': ou?.listingUrl ?? '',
      Notes: item.notes,
    };
  });

  const csv = Papa.unparse(rows);
  triggerCsvDownload(`thrift-pilot-inventory-${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

export function exportSalesCsv(sales: SaleRecord[]) {
  const rows = sales.map((sale) => ({
    'Sale Date': sale.saleDate,
    'Item Name': sale.itemNameSnapshot,
    Marketplace: MARKETPLACE_LABELS[sale.marketplace] ?? sale.marketplace,
    'Quantity Sold': sale.quantitySold,
    'Unit Sale Price ($)': centsToCsvDollar(sale.unitSalePriceCents),
    'Item Revenue ($)': centsToCsvDollar(sale.itemRevenueCents),
    'Shipping Collected ($)': centsToCsvDollar(sale.shippingCollectedCents),
    'Cost of Units Sold ($)': centsToCsvDollar(sale.costOfUnitsSoldCents),
    'Marketplace Fees ($)': centsToCsvDollar(sale.marketplaceFeesCents),
    'Seller-Paid Shipping ($)': centsToCsvDollar(sale.sellerPaidShippingCents),
    'Other Direct Costs ($)': centsToCsvDollar(sale.otherDirectCostsCents),
    'Realized Net Profit ($)': sale.profitComplete ? centsToCsvDollar(sale.netProfitCents) : '',
    'Profit Status': sale.profitComplete ? 'Complete' : 'Incomplete (cost unknown)',
    Notes: sale.notes,
  }));

  const csv = Papa.unparse(rows);
  triggerCsvDownload(`thrift-pilot-sales-${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

export function downloadSampleImportTemplateCsv() {
  const sample = Papa.unparse([
    {
      SKU: 'VIN-301',
      'Item Name': 'Sony Walkman WM-F10 Cassette Player',
      Brand: 'Sony',
      Model: 'WM-F10',
      Category: 'Electronics & Audio',
      Condition: 'Fair',
      'Unit Cost': '0',
      Quantity: '1',
      'Acquisition Date': '2026-11-15',
      'Storage Location': 'Drawer A-3',
      'Asking Price': '145.00',
      'eBay URL': 'https://www.ebay.com',
      'eBay Status': 'posted',
      Notes: 'Free pickup from neighborhood curb box — $0 acquisition cost.',
    },
    {
      SKU: 'KIT-412',
      'Item Name': 'Le Creuset 5.5 Qt Flame Dutch Oven',
      Brand: 'Le Creuset',
      Model: '5.5 Qt Round',
      Category: 'Kitchen & Dining',
      Condition: 'Good',
      'Unit Cost': '',
      Quantity: '2',
      'Acquisition Date': '2026-11-18',
      'Storage Location': 'Shelf C-1',
      'Asking Price': '190.00',
      'Facebook URL': '',
      'Facebook Status': 'draft',
      Notes: 'Owned for years — blank acquisition cost stays unknown.',
    },
  ]);
  triggerCsvDownload('thrift-pilot-import-template.csv', sample);
}
