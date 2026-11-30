# Thrift Pilot Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Per-Seller Isolation**: Every document in `/users/{userId}` and its subcollections (`items`, `photos`, `research`, `listings`, `sales`) is exclusively readable and writable by the authenticated, email-verified user whose `request.auth.uid == userId` and `ownerUid == request.auth.uid`.
2. **Relational Integrity**: A photo reference, research record, marketplace listing, or sale record cannot be created unless its parent item `/users/{userId}/items/{itemId}` exists (or is created in the same atomic write via `existsAfter`).
3. **Atomic Sales & Anti-Overselling**: Creating a sale in `/users/{userId}/sales/{saleId}` MUST atomically decrement the parent item's `quantity` by `quantitySold`, leave `quantity >= 0`, and increment `quantitySold`. Sale records are immutable once written (no client updates or deletes).
4. **Strict Integer-Cent & Cost Semantics**: All currency fields are integer cents (or `null` where allowed, such as unknown `unitCostCents`). Negative costs, negative prices, and oversold quantities are rejected.
5. **Strict Keys & Size Bounds**: Every create validates exact required and allowed keys (`hasAll` + `hasOnly`), string `.size()` bounds, bounded list sizes, and regex-hardened document IDs. Every update validates `isValid[Entity](incoming())`, immutable fields (`id`, `ownerUid`, `createdAt`), server timestamp (`updatedAt == request.time`), and action-scoped `affectedKeys().hasOnly(...)`.

## 2. The Dirty Dozen Payloads (Must Return PERMISSION_DENIED)

1. **Cross-Tenant Read**: User B attempts `get` or `list` on `/users/userA/items/{itemId}`.
2. **Identity Spoofing on Create**: User A creates `/users/userA/items/item_1` with `ownerUid: "userB"`.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to create an item.
4. **Shadow / Ghost Field Injection**: User A creates or updates an item with extra field `isAdmin: true`.
5. **Overselling Transaction Bypass**: User A creates a sale for `quantitySold: 5` on an item with `quantity: 1` (or without updating the item in the same transaction).
6. **Sale Mutation / Tampering**: User A attempts to `update` or `delete` an existing `/users/userA/sales/{saleId}` record.
7. **Orphaned Photo Reference**: User A creates `/users/userA/photos/photo_1` referencing a nonexistent `itemId: "ghost_item"`.
8. **ID Poisoning**: User A writes to `/users/userA/items/invalid$id!with*spaces` or a >128-char ID.
9. **Client Timestamp Forgery**: User A creates an item with a backdated `createdAt` instead of `request.time`.
10. **Immutable Field Mutation**: User A updates an item attempting to change `createdAt` or `ownerUid`.
11. **Value Poisoning / Oversized Payload**: User A updates `name` to a 5000-character string or sets `quantity` to `-3`.
12. **Unbounded Array Injection**: User A writes 50 items into `selectedPhotoIds` (max 20) on a listing or 100 comps into a research record (max 30).
