import { backupRecords, isNewer } from "./progress.js";

const scope = new URL(".", import.meta.url).pathname;
const settingsKey = `wsj-study:${scope}:settings`;
const database = new Promise((resolve, reject) => {
  const request = indexedDB.open(`wsj-study:${scope}`, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("articles");
    request.result.createObjectStore("study");
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(settingsKey)) || {};
  } catch {
    return {};
  }
}

export function saveSettings(settings) {
  localStorage.setItem(settingsKey, JSON.stringify(settings));
}

async function read(store, key) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const objectStore = db.transaction(store).objectStore(store);
    const request = key === undefined ? objectStore.getAll() : objectStore.get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function write(store, update) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, "readwrite");
    update(transaction.objectStore(store));
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || new Error("저장이 중단됐습니다."));
  });
}

export const readArticles = source => read("articles", source);
export const saveArticles = (source, articles) => write("articles", store => store.put(articles, source));
export const readStudy = () => read("study");

export async function saveProgress(id, changes) {
  let record;
  await write("study", store => {
    const request = store.get(id);
    request.onsuccess = () => {
      record = { ...request.result, ...changes, id, updatedAt: Date.now() };
      store.put(record, id);
    };
  });
  return record;
}

export async function importStudy(backup) {
  const records = backupRecords(backup);
  await write("study", store => {
    for (const record of records) {
      const request = store.get(record.id);
      request.onsuccess = () => {
        if (isNewer(record, request.result)) store.put(record, record.id);
      };
    }
  });
}
