/**
 * Firestore Security Rules Test Specification (Dirty Dozen Verification)
 * Validates per-user isolation, schema boundaries, atomic sale stock deduction,
 * and immutability of financial sale records.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Cross-Tenant Item Read',
    path: '/users/sellerA/items/item_01',
    operation: 'get',
    auth: { uid: 'sellerB', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Identity Spoofing on Create',
    path: '/users/sellerA/items/item_02',
    operation: 'create',
    auth: { uid: 'sellerA', email_verified: true },
    payload: { id: 'item_02', ownerUid: 'sellerB', name: 'Spoofed Item' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified Email Write',
    path: '/users/sellerA/items/item_03',
    operation: 'create',
    auth: { uid: 'sellerA', email_verified: false },
    payload: { id: 'item_03', ownerUid: 'sellerA', name: 'Unverified' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Ghost Field Injection',
    path: '/users/sellerA/items/item_01',
    operation: 'update',
    auth: { uid: 'sellerA', email_verified: true },
    payload: { name: 'Valid', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Overselling Sale Without Atomic Stock Deduction',
    path: '/users/sellerA/sales/sale_01',
    operation: 'create',
    auth: { uid: 'sellerA', email_verified: true },
    payload: { id: 'sale_01', ownerUid: 'sellerA', itemId: 'item_01', quantitySold: 99 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Sale Record Tampering',
    path: '/users/sellerA/sales/sale_01',
    operation: 'update',
    auth: { uid: 'sellerA', email_verified: true },
    payload: { unitSalePriceCents: 100 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned Photo Reference',
    path: '/users/sellerA/photos/photo_99',
    operation: 'create',
    auth: { uid: 'sellerA', email_verified: true },
    payload: { id: 'photo_99', ownerUid: 'sellerA', itemId: 'does_not_exist' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'ID Poisoning with Invalid Characters',
    path: '/users/sellerA/items/bad$id!name',
    operation: 'create',
    auth: { uid: 'sellerA', email_verified: true },
    payload: { id: 'bad$id!name', ownerUid: 'sellerA', name: 'Bad ID' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    path: '/users/sellerA/items/item_04',
    operation: 'create',
    auth: { uid: 'sellerA', email_verified: true },
    payload: { id: 'item_04', ownerUid: 'sellerA', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable ownerUid Mutation',
    path: '/users/sellerA/items/item_01',
    operation: 'update',
    auth: { uid: 'sellerA', email_verified: true },
    payload: { ownerUid: 'sellerB' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value Poisoning Oversized Name & Negative Stock',
    path: '/users/sellerA/items/item_01',
    operation: 'update',
    auth: { uid: 'sellerA', email_verified: true },
    payload: { name: 'X'.repeat(500), quantity: -2 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unbounded Array Injection on Listing Photos',
    path: '/users/sellerA/listings/item_01_ebay',
    operation: 'update',
    auth: { uid: 'sellerA', email_verified: true },
    payload: { selectedPhotoIds: Array.from({ length: 30 }, (_, i) => `p_${i}`) },
    expected: 'PERMISSION_DENIED',
  },
];
