const DB_NAME = 'mydeemo-private-sharing';
const DB_VERSION = 1;
const STORES = ['credentials', 'metadata'];
const DEFAULT_REPOSITORY_KEY = 'naoto74/mydeemo_data';
const PAT_PREFIX = 'github_pat_';

let openPromise;

export function openSharingDB() {
  if (openPromise) return openPromise;
  if (!globalThis.indexedDB) return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
  openPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB.'));
    request.onblocked = () => reject(new Error('IndexedDB upgrade is blocked by another tab.'));
  });
  return openPromise;
}

export async function getDBValue(storeName, key) {
  const db = await openSharingDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const request = tx.objectStore(storeName).get(key);
    request.onsuccess = () => resolve(request.result?.value);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB read failed.'));
  });
}

export async function setDBValue(storeName, key, value) {
  const db = await openSharingDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put({ key, value });
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted.'));
  });
}

export async function deleteDBValue(storeName, key) {
  const db = await openSharingDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB delete aborted.'));
  });
}

export function normalizeGitHubPAT(input) {
  let value = String(input ?? '').replace(/[^a-zA-Z0-9_]/g, '');
  if (!value) throw new Error('PATを入力してください。');
  if (!value.startsWith(PAT_PREFIX)) value = `${PAT_PREFIX}${value}`;
  if (value.length <= PAT_PREFIX.length) throw new Error('PAT本体が入力されていません。');
  return value;
}

export function credentialKey(repository = null) {
  const key = typeof repository === 'string'
    ? repository
    : repository?.key ?? (repository?.owner && repository?.repo ? `${repository.owner}/${repository.repo}` : DEFAULT_REPOSITORY_KEY);
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(key)) throw new Error('PAT保存先のリポジトリ指定が不正です。');
  return `githubPat:${key}`;
}

export async function getGitHubPAT(repository = null) {
  const key = credentialKey(repository);
  const saved = await getDBValue('credentials', key);
  if (saved) return saved;
  // Migrate the original v1.0-v1.3 single-token key to the default repository only.
  const repositoryKey = typeof repository === 'string' ? repository : repository?.key ?? DEFAULT_REPOSITORY_KEY;
  if (repositoryKey === DEFAULT_REPOSITORY_KEY) {
    const legacy = await getDBValue('credentials', 'githubPat');
    if (legacy) {
      await setDBValue('credentials', key, legacy);
      await deleteDBValue('credentials', 'githubPat');
      return legacy;
    }
  }
  return '';
}

export async function setGitHubPAT(token, repository = null) {
  const value = normalizeGitHubPAT(token);
  return setDBValue('credentials', credentialKey(repository), value);
}

export async function deleteGitHubPAT(repository = null) {
  return deleteDBValue('credentials', credentialKey(repository));
}

export async function getSharingMetadata(key) {
  return getDBValue('metadata', key);
}

export async function setSharingMetadata(key, value) {
  return setDBValue('metadata', key, value);
}

export async function clearSharingMetadata() {
  const db = await openSharingDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('metadata', 'readwrite');
    tx.objectStore('metadata').clear();
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error ?? new Error('Could not clear sharing metadata.'));
    tx.onabort = () => reject(tx.error ?? new Error('Could not clear sharing metadata.'));
  });
}
