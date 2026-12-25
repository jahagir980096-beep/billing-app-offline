/**
 * Billing App — 100% Offline Firestore Shim
 *
 * Replaces live `firebase/firestore` calls with safe, zero-network local no-ops
 * so every module operates purely against local IndexedDB & localStorage without
 * any Firebase network traffic or SDK errors.
 */

export type Unsubscribe = () => void;

export interface OfflineDocRef {
  id: string;
  path: string;
  collectionPath: string;
}

export interface OfflineCollectionRef {
  path: string;
}

export interface OfflineDocSnapshot<T = any> {
  id: string;
  exists: () => boolean;
  data: () => T;
  metadata: { fromCache: boolean; hasPendingWrites: boolean };
}

export interface OfflineQuerySnapshot<T = any> {
  empty: boolean;
  size: number;
  docs: OfflineDocSnapshot<T>[];
  metadata: { fromCache: boolean; hasPendingWrites: boolean };
  forEach: (cb: (docSnap: OfflineDocSnapshot<T>) => void) => void;
}

export function collection(_db: any, ...pathSegments: string[]): OfflineCollectionRef {
  return { path: pathSegments.filter(Boolean).join('/') };
}

export function doc(parent: any, ...pathSegments: string[]): OfflineDocRef {
  const segs = pathSegments.filter(Boolean);
  const parentPath = parent && typeof parent.path === 'string' ? parent.path : '';
  const fullPath = [parentPath, ...segs].filter(Boolean).join('/');
  const parts = fullPath.split('/').filter(Boolean);
  const id =
    parts.length > 0 && segs.length > 0
      ? parts[parts.length - 1]
      : `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const collectionPath = parts.slice(0, -1).join('/');
  return { id, path: fullPath || id, collectionPath };
}

export function query(target: any, ..._constraints: any[]): any {
  return target;
}

export function where(_field: string, _op: string, _value: any): any {
  return { type: 'where' };
}

export function orderBy(_field: string, _direction?: 'asc' | 'desc'): any {
  return { type: 'orderBy' };
}

export function limit(_count: number): any {
  return { type: 'limit' };
}

export async function getDoc<T = any>(ref: OfflineDocRef): Promise<OfflineDocSnapshot<T>> {
  return {
    id: ref?.id || '',
    exists: () => false,
    data: () => undefined as unknown as T,
    metadata: { fromCache: true, hasPendingWrites: false },
  };
}

export async function getDocFromServer<T = any>(ref: OfflineDocRef): Promise<OfflineDocSnapshot<T>> {
  return getDoc<T>(ref);
}

export async function getDocs<T = any>(_q: any): Promise<OfflineQuerySnapshot<T>> {
  return {
    empty: true,
    size: 0,
    docs: [],
    metadata: { fromCache: true, hasPendingWrites: false },
    forEach: () => {},
  };
}

export async function setDoc(_ref: any, _data: any, _options?: any): Promise<void> {
  // Persisted locally via IndexedDB / localStorage in Offline Mode
}

export async function deleteDoc(_ref: any): Promise<void> {
  // Persisted locally via IndexedDB / localStorage in Offline Mode
}

export function onSnapshot<T = any>(
  target: OfflineDocRef,
  onNext: (snapshot: OfflineDocSnapshot<T>) => void,
  onError?: (error: Error) => void
): Unsubscribe;
export function onSnapshot<T = any>(
  target: OfflineDocRef,
  options: { includeMetadataChanges?: boolean },
  onNext: (snapshot: OfflineDocSnapshot<T>) => void,
  onError?: (error: Error) => void
): Unsubscribe;
export function onSnapshot<T = any>(
  target: OfflineCollectionRef | any,
  onNext: (snapshot: OfflineQuerySnapshot<T>) => void,
  onError?: (error: Error) => void
): Unsubscribe;
export function onSnapshot<T = any>(
  target: OfflineCollectionRef | any,
  options: { includeMetadataChanges?: boolean },
  onNext: (snapshot: OfflineQuerySnapshot<T>) => void,
  onError?: (error: Error) => void
): Unsubscribe;
export function onSnapshot(_target: any, _arg2?: any, _arg3?: any, _arg4?: any): Unsubscribe {
  return () => {};
}

export function writeBatch(_db: any) {
  const batch = {
    set(_ref: any, _data: any, _options?: any) {
      return batch;
    },
    update(_ref: any, _data: any) {
      return batch;
    },
    delete(_ref: any) {
      return batch;
    },
    async commit() {},
  };
  return batch;
}

export async function runTransaction<T>(
  _db: any,
  updateFunction: (tx: {
    get: (ref: OfflineDocRef) => Promise<OfflineDocSnapshot>;
    set: (ref: any, data: any, options?: any) => any;
    update: (ref: any, data: any) => any;
    delete: (ref: any) => any;
  }) => Promise<T>
): Promise<T> {
  const tx = {
    get: (ref: OfflineDocRef) => getDoc(ref),
    set: (_ref: any, _data: any, _options?: any) => tx,
    update: (_ref: any, _data: any) => tx,
    delete: (_ref: any) => tx,
  };
  return updateFunction(tx);
}
