import { auth } from './firebase';
import type { CandidateModel, CompEntry, InventoryItem, SearchSource } from '../types/models';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with Google to use private photo storage and live AI research.');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
  };
}

export interface UploadedPhotoMeta {
  photoId: string;
  storageKey: string;
  contentType: string;
  sizeBytes: number;
  originalName: string;
}

export async function uploadPrivatePhoto(file: File): Promise<UploadedPhotoMeta> {
  const headers = await getAuthHeaders();
  const form = new FormData();
  form.append('file', file);

  const res = await fetch('/api/photos/upload', {
    method: 'POST',
    headers,
    body: form,
  });

  const data = (await res.json().catch(() => ({}))) as UploadedPhotoMeta & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to upload photo.');
  }
  return data;
}

const photoBlobUrlCache = new Map<string, string>();

export function clearPhotoBlobCache() {
  for (const url of photoBlobUrlCache.values()) {
    URL.revokeObjectURL(url);
  }
  photoBlobUrlCache.clear();
}

export async function fetchPrivatePhotoUrl(photoId: string): Promise<string> {
  const uid = auth.currentUser?.uid || '';
  const cacheKey = `${uid}:${photoId}`;
  const cached = photoBlobUrlCache.get(cacheKey);
  if (cached) return cached;

  const headers = await getAuthHeaders();
  const res = await fetch(`/api/photos/${encodeURIComponent(photoId)}`, {
    method: 'GET',
    headers,
  });

  if (!res.ok) {
    throw new Error('Photo unavailable.');
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  photoBlobUrlCache.set(cacheKey, objectUrl);
  return objectUrl;
}

export async function deletePrivatePhoto(photoId: string): Promise<void> {
  const uid = auth.currentUser?.uid || '';
  const cacheKey = `${uid}:${photoId}`;
  const cached = photoBlobUrlCache.get(cacheKey);
  if (cached) {
    URL.revokeObjectURL(cached);
    photoBlobUrlCache.delete(cacheKey);
  }
  const headers = await getAuthHeaders();
  await fetch(`/api/photos/${encodeURIComponent(photoId)}`, {
    method: 'DELETE',
    headers,
  }).catch(() => undefined);
}

export interface IdentifyApiResult {
  suggestedName: string;
  suggestedCategory: string;
  suggestedBrand: string;
  suggestedModel: string;
  suggestedCondition: string;
  visibleConditionDetails: string;
  candidates: CandidateModel[];
  distinguishingQuestion: string;
}

export async function identifyItemApi(payload: {
  photoIds: string[];
  userDescription: string;
  conditionNotes: string;
  cityZip: string;
  fulfillmentMode: string;
}): Promise<IdentifyApiResult> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/research/identify', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as IdentifyApiResult & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Could not identify item.');
  }
  return data;
}

export interface CompsApiResult {
  status: 'researched' | 'sparse';
  sparseReason: string;
  rangeLowCents: number | null;
  rangeHighCents: number | null;
  quickSaleCents: number | null;
  recommendedAskCents: number | null;
  biggestRangeFactor: string;
  comps: CompEntry[];
  searchSources: SearchSource[];
}

export async function researchCompsApi(payload: {
  name: string;
  brand: string;
  model: string;
  category: string;
  condition: string;
  conditionNotes: string;
  cityZip: string;
  fulfillmentMode: string;
}): Promise<CompsApiResult> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/research/comps', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as CompsApiResult & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Comparable lookup failed.');
  }
  return data;
}

export interface GenerateListingsApiResult {
  facebook: { title: string; description: string };
  ebay: { title: string; description: string; ebayHtml: string };
  craigslist: { title: string; description: string };
  offerup: { title: string; description: string };
}

export async function generateListingsApi(item: InventoryItem): Promise<GenerateListingsApiResult> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/listings/generate', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ item }),
  });

  const data = (await res.json().catch(() => ({}))) as GenerateListingsApiResult & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to generate marketplace drafts.');
  }
  return data;
}
