import { loadSettings, saveSettings } from "./storage.js";
import { button, element, group, muted } from "./ui.js";
import { localDate } from "./study.js";

const dev = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)
  && new URLSearchParams(location.search).get("dev") === "1";
let settings = loadSettings();

export const sourceKey = () => dev ? "dev" : `${settings.owner || ""}/${settings.repo || ""}`.toLowerCase();
export const canRefresh = () => Boolean(dev || settings.token);
export const articleStatus = count => dev ? `로컬 샘플 · 기사 ${count}건` : `기사 ${count}건 · 업데이트 완료`;
export const settingsOnly = false;

export async function fetchArticles(signal) {
  const url = dev ? "./sample/articles.json" : `https://api.github.com/repos/${encodeURIComponent(settings.owner)}/${encodeURIComponent(settings.repo)}/contents/articles.json?ref=data`;
  const headers = dev ? {} : { Accept: "application/vnd.github.raw+json", Authorization: `Bearer ${settings.token}` };
  const response = await fetch(url, { headers, cache: "no-store", redirect: "error", signal });
  if (response.status === 401 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") !== "0")) {
    return { settingsMessage: "GitHub 토큰이 만료됐거나 권한이 부족합니다. 저장된 기사는 계속 볼 수 있습니다." };
  }
  if (response.status === 404 && !dev) {
    return { settingsMessage: "기사 파일을 찾을 수 없습니다. 저장소 이름, 토큰 권한, data 브랜치를 확인하세요." };
  }
  if (!response.ok) throw new Error("Could not retrieve articles");
  return { articles: await response.json() };
}

function field(label, type, value = "") {
  const input = element("input");
  input.type = type;
  input.value = value;
  input.required = type !== "password";
  input.autocomplete = "off";
  input.autocapitalize = "none";
  input.spellcheck = false;
  return { input, label: group("label", null, document.createTextNode(label), input) };
}

export function connectionSettings({ changeSource, showStatus, storageError }) {
  if (dev) return null;
  const owner = field("GitHub 소유자", "text", settings.owner);
  const repo = field("저장소 이름", "text", settings.repo);
  const token = field("읽기 전용 GitHub 토큰", "password");
  token.input.placeholder = settings.token ? "저장됨 · 교체할 때만 입력" : "fine-grained PAT";
  token.input.autocomplete = "new-password";
  const message = muted("");
  message.setAttribute("role", "status");
  const form = group("form", "card", element("h2", "GitHub 연결"),
    muted("해당 저장소의 Contents 읽기 권한만 있는 토큰을 사용하세요. 토큰은 이 브라우저에 저장됩니다."),
    owner.label, repo.label, token.label, message);
  const save = element("button", "연결 저장", "primary");
  save.type = "submit";
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const next = { owner: owner.input.value.trim(), repo: repo.input.value.trim(), token: token.input.value.trim() };
    const previousSource = sourceKey();
    const unchanged = `${next.owner}/${next.repo}`.toLowerCase() === previousSource;
    if (!next.token && unchanged) next.token = settings.token;
    if (!/^[\w.-]+$/.test(next.owner) || !/^[\w.-]+$/.test(next.repo) || !next.token) {
      message.textContent = "소유자, 저장소 이름, 읽기 토큰을 확인하세요.";
      return;
    }
    try {
      saveSettings(next);
      settings = next;
      token.input.value = "";
      await changeSource(true);
    } catch {
      storageError();
    }
  });
  form.append(group("div", "actions", save, button("토큰 지우기", () => {
    try {
      const next = { owner: settings.owner, repo: settings.repo };
      saveSettings(next);
      settings = next;
      changeSource(false);
      token.input.value = "";
      token.input.placeholder = "fine-grained PAT";
      showStatus("GitHub 토큰을 지웠습니다. 저장된 기사와 학습 기록은 계속 볼 수 있습니다.");
    } catch {
      storageError();
    }
  })));
  return form;
}

export function exportBackup(serialized) {
  const blob = new Blob([serialized], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = element("a");
  link.href = url;
  link.download = `wsj-study-${localDate()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const backupLabel = "JSON 내보내기";

export async function setupOffline() {
  if ("serviceWorker" in navigator) await navigator.serviceWorker.register("./sw.js");
}
