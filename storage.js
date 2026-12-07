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

export function saveProgress(id, changes) {
  return write("study", store => {
    const request = store.get(id);
    request.onsuccess = () => store.put({
      ...request.result, ...changes, id, updatedAt: Date.now(),
    }, id);
  });
}

function validRecord(record) {
  if (!record || typeof record.id !== "string" || !Number.isFinite(record.updatedAt)
      || record.updatedAt < 0 || record.updatedAt > Date.now() + 86400000) return false;
  if (record.id.startsWith("term:")) {
    return (record.starred === undefined || typeof record.starred === "boolean")
      && (record.reps === undefined || (Number.isInteger(record.reps) && record.reps >= 0))
      && (record.interval === undefined || (Number.isInteger(record.interval) && record.interval >= 0))
      && (record.ease === undefined || (Number.isFinite(record.ease) && record.ease >= 1.3))
      && (record.due === undefined || (typeof record.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.due)));
  }
  if (record.id.startsWith("quiz:")) {
    return Number.isInteger(record.selected) && record.selected >= 0 && typeof record.correct === "boolean";
  }
  return record.id.startsWith("seen:");
}

export async function importStudy(backup) {
  if (backup?.version !== 1 || !Array.isArray(backup.records) || !backup.records.every(validRecord)) {
    throw new Error("올바른 WSJ Study 학습 기록 JSON을 선택하세요.");
  }
  await write("study", store => {
    for (const record of backup.records) {
      const request = store.get(record.id);
      request.onsuccess = () => {
        if (!request.result || request.result.updatedAt < record.updatedAt) store.put(record, record.id);
      };
    }
  });
}
