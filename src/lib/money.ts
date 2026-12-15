import DOMPurify from 'dompurify';
import type { FulfillmentMode, InventoryItem } from '../types/models';
import { CONDITION_LABELS } from '../types/models';

/**
 * Parses a user dollar string into integer cents.
 * CRITICAL: "0" or "0.00" returns 0 (free item). Blank/whitespace returns null (unknown cost).
 */
export function parseDollarsToCents(raw: string): number | null {
  const trimmed = raw.trim().replace(/[$,\s]/g, '');
  if (trimmed === '') return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

export function centsToInputString(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '';
  return (cents / 100).toFixed(2);
}

export function formatCents(
  cents: number | null | undefined,
  opts?: { unknownText?: string; zeroLabel?: string; signed?: boolean },
): string {
  if (cents === null || cents === undefined) {
    return opts?.unknownText ?? '—';
  }
  if (cents === 0 && opts?.zeroLabel) {
    return opts.zeroLabel;
  }
  const abs = Math.abs(cents) / 100;
  const formatted = abs.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (cents < 0) return `-${formatted}`;
  if (opts?.signed && cents > 0) return `+${formatted}`;
  return formatted;
}

export function formatWholeCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '—';
  const dollars = cents / 100;
  return dollars.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export interface NetProfitInput {
  itemRevenueCents: number;
  shippingCollectedCents?: number;
  acquisitionCostCents: number | null;
  marketplaceFeesCents: number;
  sellerPaidShippingCents: number;
  otherDirectCostsCents?: number;
}

/**
 * Canonical integer-cent Net Profit calculator used across active inventory projections and realized sales.
 * Net Profit = itemRevenue + shippingCollected - acquisitionCost - marketplaceFees - sellerPaidShipping - otherDirectCosts.
 * Returns null when acquisitionCostCents is unknown (null).
 */
export function calculateNetProfit(input: NetProfitInput): number | null {
  if (input.acquisitionCostCents === null) return null;
  return (
    Math.round(input.itemRevenueCents) +
    Math.round(input.shippingCollectedCents ?? 0) -
    Math.round(input.acquisitionCostCents) -
    Math.round(input.marketplaceFeesCents) -
    Math.round(input.sellerPaidShippingCents) -
    Math.round(input.otherDirectCostsCents ?? 0)
  );
}

export interface BuyDecisionMath {
  conservativeSaleCents: number | null;
  effectiveShippingCents: number;
  effectiveFeePercent: number;
  estimatedFeesCents: number | null;
  projectedNetProfitCents: number | null;
  maxIdPayCents: number | null;
  targetOutOfReach: boolean;
  basisLabel: string;
}

/**
 * Computes conservative expected resale profit and "Max I'd pay" based on target dollar profit.
 * Local pickup automatically supports $0 shipping.
 */
export function computeBuyDecision(params: {
  unitCostCents: number | null;
  quickSaleCents: number | null;
  estimatedLowCents: number | null;
  recommendedAskCents: number | null;
  feePercent: number;
  shippingAssumptionCents: number;
  targetProfitCents: number;
  fulfillmentMode: FulfillmentMode;
}): BuyDecisionMath {
  const effectiveShippingCents = params.fulfillmentMode === 'local' ? 0 : Math.max(0, Math.round(params.shippingAssumptionCents));
  const effectiveFeePercent = Math.max(0, Math.min(50, params.feePercent));

  // Choose conservative expected sale price: prefer quickSaleCents, then estimatedLowCents, then 85% of recommendedAskCents
  let conservativeSaleCents: number | null = null;
  let basisLabel = 'No reliable comps yet';

  if (params.quickSaleCents !== null && params.quickSaleCents > 0) {
    conservativeSaleCents = params.quickSaleCents;
    basisLabel = 'Based on conservative quick-sale price';
  } else if (params.estimatedLowCents !== null && params.estimatedLowCents > 0) {
    conservativeSaleCents = params.estimatedLowCents;
    basisLabel = 'Based on low end of estimated range';
  } else if (params.recommendedAskCents !== null && params.recommendedAskCents > 0) {
    conservativeSaleCents = Math.round(params.recommendedAskCents * 0.85);
    basisLabel = 'Based on 85% of recommended ask';
  }

  if (conservativeSaleCents === null) {
    return {
      conservativeSaleCents: null,
      effectiveShippingCents,
      effectiveFeePercent,
      estimatedFeesCents: null,
      projectedNetProfitCents: null,
      maxIdPayCents: null,
      targetOutOfReach: false,
      basisLabel,
    };
  }

  const estimatedFeesCents = Math.round((conservativeSaleCents * effectiveFeePercent) / 100);
  const projectedNetProfitCents = calculateNetProfit({
    itemRevenueCents: conservativeSaleCents,
    acquisitionCostCents: params.unitCostCents,
    marketplaceFeesCents: estimatedFeesCents,
    sellerPaidShippingCents: effectiveShippingCents,
  });

  const netBeforeCostCents = conservativeSaleCents - estimatedFeesCents - effectiveShippingCents;
  const rawMaxPay = netBeforeCostCents - Math.max(0, Math.round(params.targetProfitCents));
  const targetOutOfReach = rawMaxPay < 0;
  const maxIdPayCents = targetOutOfReach ? null : rawMaxPay;

  return {
    conservativeSaleCents,
    effectiveShippingCents,
    effectiveFeePercent,
    estimatedFeesCents,
    projectedNetProfitCents,
    maxIdPayCents,
    targetOutOfReach,
    basisLabel,
  };
}

export interface ActiveInventoryProfitSummary {
  activeSkuCount: number;
  activeUnitCount: number;
  inventoryAtCostCents: number;
  projectedGrossRevenueCents: number;
  projectedFeesAndShippingCents: number;
  projectedNetProfitCents: number;
  pricedWithCostCount: number;
  unknownCostCount: number;
  missingPriceCount: number;
}

/**
 * Aggregates projected active-inventory revenue, fees, shipping, and Net Profit across in-stock items.
 * Kept strictly separate from realized profit from completed sales.
 */
export function computeActiveInventorySummary(items: InventoryItem[]): ActiveInventoryProfitSummary {
  let activeSkuCount = 0;
  let activeUnitCount = 0;
  let inventoryAtCostCents = 0;
  let projectedGrossRevenueCents = 0;
  let projectedFeesAndShippingCents = 0;
  let projectedNetProfitCents = 0;
  let pricedWithCostCount = 0;
  let unknownCostCount = 0;
  let missingPriceCount = 0;

  for (const item of items) {
    if (item.quantity <= 0 || item.lifecycleStatus === 'archived') continue;
    activeSkuCount += 1;
    activeUnitCount += item.quantity;

    if (item.unitCostCents === null) {
      unknownCostCount += 1;
    } else {
      inventoryAtCostCents += item.unitCostCents * item.quantity;
    }

    const decision = computeBuyDecision({
      unitCostCents: item.unitCostCents,
      quickSaleCents: item.quickSaleCents,
      estimatedLowCents: item.estimatedLowCents,
      recommendedAskCents: item.recommendedAskCents,
      feePercent: item.feePercent,
      shippingAssumptionCents: item.shippingAssumptionCents,
      targetProfitCents: item.targetProfitCents,
      fulfillmentMode: item.fulfillmentMode,
    });

    if (decision.conservativeSaleCents === null || decision.estimatedFeesCents === null) {
      missingPriceCount += 1;
      continue;
    }

    projectedGrossRevenueCents += decision.conservativeSaleCents * item.quantity;
    projectedFeesAndShippingCents += (decision.estimatedFeesCents + decision.effectiveShippingCents) * item.quantity;

    if (decision.projectedNetProfitCents !== null) {
      projectedNetProfitCents += decision.projectedNetProfitCents * item.quantity;
      pricedWithCostCount += 1;
    }
  }

  return {
    activeSkuCount,
    activeUnitCount,
    inventoryAtCostCents,
    projectedGrossRevenueCents,
    projectedFeesAndShippingCents,
    projectedNetProfitCents,
    pricedWithCostCount,
    unknownCostCount,
    missingPriceCount,
  };
}

export interface SaleCalculationResult {
  itemRevenueCents: number;
  costOfUnitsSoldCents: number | null;
  netProfitCents: number | null;
  profitComplete: boolean;
}

/**
 * Exact realized net profit formula:
 * Net profit = item revenue + shipping collected - cost of units sold - fees - seller-paid shipping - other direct costs
 */
export function computeRealizedSaleMath(params: {
  quantitySold: number;
  unitSalePriceCents: number;
  shippingCollectedCents: number;
  marketplaceFeesCents: number;
  sellerPaidShippingCents: number;
  otherDirectCostsCents: number;
  unitCostCents: number | null;
}): SaleCalculationResult {
  const itemRevenueCents = params.unitSalePriceCents * params.quantitySold;
  if (params.unitCostCents === null) {
    return {
      itemRevenueCents,
      costOfUnitsSoldCents: null,
      netProfitCents: null,
      profitComplete: false,
    };
  }
  const costOfUnitsSoldCents = params.unitCostCents * params.quantitySold;
  const netProfitCents = calculateNetProfit({
    itemRevenueCents,
    shippingCollectedCents: params.shippingCollectedCents,
    acquisitionCostCents: costOfUnitsSoldCents,
    marketplaceFeesCents: params.marketplaceFeesCents,
    sellerPaidShippingCents: params.sellerPaidShippingCents,
    otherDirectCostsCents: params.otherDirectCostsCents,
  });

  return {
    itemRevenueCents,
    costOfUnitsSoldCents,
    netProfitCents,
    profitComplete: netProfitCents !== null,
  };
}

export function sanitizeBasicEbayHtml(rawHtml: string): string {
  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS: ['h3', 'h4', 'p', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'br', 'hr'],
    ALLOWED_ATTR: [],
  }).trim();
}

export function sanitizeExternalUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function buildFallbackListingDrafts(item: InventoryItem): {
  facebook: { title: string; description: string };
  ebay: { title: string; description: string; ebayHtml: string };
  craigslist: { title: string; description: string };
  offerup: { title: string; description: string };
} {
  const brandModel = [item.brand, item.model].filter(Boolean).join(' ').trim();
  const baseTitle = item.name || brandModel || 'Pre-owned Item';
  const condLabel = CONDITION_LABELS[item.condition] ?? 'Used';

  const confirmedLines: string[] = [];
  if (item.brand) confirmedLines.push(`Brand: ${item.brand}`);
  if (item.model) confirmedLines.push(`Model: ${item.model}`);
  if (item.condition !== 'unknown') confirmedLines.push(`Condition: ${condLabel}`);
  if (item.conditionNotes.trim()) confirmedLines.push(`Condition details: ${item.conditionNotes.trim()}`);
  if (item.confirmedMeasurements.trim()) confirmedLines.push(`Measurements: ${item.confirmedMeasurements.trim()}`);
  if (item.confirmedTesting.trim()) confirmedLines.push(`Testing: ${item.confirmedTesting.trim()}`);
  if (item.includedAccessories.trim()) confirmedLines.push(`Included: ${item.includedAccessories.trim()}`);

  const pickupText =
    item.fulfillmentMode === 'ship'
      ? 'Shipping available.'
      : item.cityZip.trim()
        ? `Local pickup in ${item.cityZip.trim()}${item.fulfillmentMode === 'both' ? ' (shipping also available)' : ''}.`
        : item.fulfillmentMode === 'both'
          ? 'Local pickup or shipping available.'
          : 'Local pickup only.';

  const fbLines = [
    baseTitle,
    '',
    ...confirmedLines,
    '',
    pickupText,
    'Message me with any questions or to arrange pickup.',
  ];

  const ebayTitle = [item.brand, item.model, item.name]
    .filter((part, idx, arr) => part && arr.findIndex((p) => p.toLowerCase() === part.toLowerCase()) === idx)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

  const ebayLines = [
    baseTitle,
    '',
    'Item Details:',
    ...confirmedLines.map((line) => `- ${line}`),
    '',
    'Photos show the exact item you will receive. Feel free to message with questions before purchasing.',
  ];

  const escapeHtml = (str: string) =>
    str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const ebayHtml = sanitizeBasicEbayHtml(
    `<h3>${escapeHtml(baseTitle)}</h3>` +
      (confirmedLines.length > 0
        ? `<ul>${confirmedLines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>`
        : '') +
      `<p>Photos show the exact item you will receive. Message with any questions prior to purchase.</p>`,
  );

  const clLines = [
    baseTitle,
    '',
    ...confirmedLines.map((line) => `- ${line}`),
    '',
    pickupText,
    'Cash or local pickup preferred. Please reply with when you can pick up.',
  ];

  return {
    facebook: {
      title: baseTitle.slice(0, 120),
      description: fbLines.join('\n').trim(),
    },
    ebay: {
      title: ebayTitle || baseTitle.slice(0, 80),
      description: ebayLines.join('\n').trim(),
      ebayHtml,
    },
    craigslist: {
      title: baseTitle.slice(0, 90),
      description: clLines.join('\n').trim(),
    },
    offerup: {
      title: baseTitle.slice(0, 90),
      description: [baseTitle, '', ...confirmedLines, '', pickupText, 'Message me through OfferUp with questions.'].join('\n').trim(),
    },
  };
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isDateInCurrentMonth(isoDate: string): boolean {
  if (!isoDate || isoDate.length < 7) return false;
  const now = new Date();
  const currentPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return isoDate.startsWith(currentPrefix);
}
