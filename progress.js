export const isNewer = (record, previous) => !previous || record.updatedAt > previous.updatedAt;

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

export function backupRecords(backup) {
  if (backup?.version !== 1 || !Array.isArray(backup.records) || !backup.records.every(validRecord)) {
    throw new Error("올바른 WSJ Study 학습 기록 JSON을 선택하세요.");
  }
  return backup.records;
}
