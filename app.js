import * as storage from "./storage.js";
import * as platform from "./platform.js";
import { button, element, group, muted } from "./ui.js";
const { importStudy, readArticles, readStudy, saveArticles, saveProgress } = storage;
import { categoryLabel, indexTerms, localDate, reviewTerm, termKey } from "./study.js";

const view = document.querySelector("#view");
const status = document.querySelector("#status");
const refreshButton = document.querySelector("#refresh");
let articles = [];
let issues = [];
let issueDate;
let terms = [];
let study = new Map();
let route = { tab: platform.canRefresh() ? "articles" : "settings" };
let pending;
let questionSet;
let reviewQueue;

function speak(text) {
  if (!text || !("speechSynthesis" in window)) return null;
  const control = button("🔊", () => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
  }, "speak");
  control.setAttribute("aria-label", "영어 발음 듣기");
  return control;
}

function title(text) {
  return element("h1", text, "heading");
}

function section(heading, ...children) {
  return group("section", "card", element("h2", heading), ...children);
}

const headline = article => article.analysis.headline_ko || article.title || article.url;
const category = value => Object.hasOwn(categoryLabel, value) ? categoryLabel[value] : "기타";
const dateOf = article => (article.published || "").slice(0, 10);
const progress = key => study.get(`term:${key}`) || {};
function showStatus(message, needsSettings = false) {
  status.replaceChildren(document.createTextNode(message));
  if (needsSettings) status.append(button("설정 열기", () => navigate("settings")));
}

function replaceArticles(payload) {
  const list = Array.isArray(payload) ? payload : payload.articles;
  issues = Array.isArray(payload.issues) ? payload.issues : [];
  issueDate = payload.issue_date;
  articles = [...list].sort((a, b) => (b.published || "").localeCompare(a.published || ""));
  terms = indexTerms(articles);
}

function validArticles(payload) {
  const value = Array.isArray(payload) ? payload : payload?.articles;
  const texts = values => Array.isArray(values) && values.every(text => typeof text === "string");
  return Array.isArray(value) && value.every(article => {
    const analysis = article?.analysis;
    return typeof article?.url === "string" && typeof article.body === "string"
      && (article.published == null || typeof article.published === "string")
      && analysis && texts(analysis.key_points_ko) && texts(analysis.key_points_en)
      && Array.isArray(analysis.terms) && analysis.terms.every(term => typeof term?.term === "string")
      && Array.isArray(analysis.sentences) && analysis.sentences.every(sentence => texts(sentence?.points_ko))
      && Array.isArray(analysis.quiz) && analysis.quiz.every(q => texts(q?.choices)
        && Number.isInteger(q.answer_index) && q.answer_index >= 0 && q.answer_index < q.choices.length);
  });
}

async function refreshData() {
  const key = platform.sourceKey();
  if (pending) return;
  if (!platform.canRefresh()) {
    showStatus(articles.length ? "저장된 기사 보기 · GitHub 연결이 해제됐습니다." : "설정에서 기사 저장소를 연결하세요.", true);
    return;
  }

  const request = new AbortController();
  pending = request;
  const timeout = setTimeout(() => request.abort(), 15000);
  refreshButton.disabled = true;
  showStatus("새 기사를 확인하는 중입니다.");
  try {
    const { articles: list, settingsMessage } = await platform.fetchArticles(request.signal);
    if (pending !== request) return;
    if (settingsMessage) {
      showStatus(settingsMessage, true);
      return;
    }
    if (!validArticles(list)) throw new Error("Unexpected article format");
    if (pending !== request) return;
    await saveArticles(key, list);
    if (pending !== request) return;
    const wasEmpty = !articles.length;
    replaceArticles(list);
    showStatus(platform.articleStatus(articles.length));
    if (route.tab === "settings" && platform.settingsOnly) {
      view.querySelector("#data-info").textContent = platform.dataInfo(articles.length);
    }
    if (wasEmpty) {
      reviewQueue = null;
      questionSet = null;
    }
    if ((route.tab === "articles" && !route.article) || (route.tab === "vocab" && !route.term)
        || (wasEmpty && ["review", "quiz"].includes(route.tab))) render();
  } catch {
    if (pending === request) {
      showStatus(articles.length ? "연결할 수 없어 저장된 기사를 표시합니다." : "기사를 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도하세요.");
    }
  } finally {
    clearTimeout(timeout);
    if (pending === request) {
      pending = null;
      refreshButton.disabled = false;
    }
  }
}

function cancelRefresh() {
  pending?.abort();
  pending = null;
  refreshButton.disabled = false;
}

async function record(key, changes) {
  study.set(key, await saveProgress(key, changes));
}

function storageError() {
  showStatus("이 기기에 기록을 저장하지 못했습니다. 브라우저 저장 공간을 확인하세요.");
}

function navigate(tab, detail = {}) {
  route = { tab, ...detail };
  if (tab === "review") reviewQueue = null;
  if (tab === "quiz") questionSet = null;
  render();
  window.scrollTo(0, 0);
}

function openArticle(article) {
  const key = `seen:${article.url}`;
  if (!study.has(key)) record(key, {}).catch(storageError);
  navigate("articles", { article, pane: "summary" });
}

const sectionLabels = {
  economy: "Economy", finance: "Markets & Finance", politics: "Politics",
  world: "World", business: "Business", tech: "Tech",
};
const labelCategory = value => ({
  "energy-oil": "Energy & Oil", "commodities-futures": "Commodities & Futures",
})[value] || value.split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");

function articleGroup(article) {
  const [, root, sub, slug] = new URL(article.url, location.href).pathname.toLowerCase().split("/");
  const key = root || article.section?.toLowerCase() || "";
  if (key === "finance") {
    const value = slug ? sub : "finance";
    return ["finance", value === "finance" ? "일반" : labelCategory(value)];
  }
  if (key === "business") {
    const value = ["energy-oil", "earnings"].includes(article.category) ? article.category : slug && sub;
    return ["business", ["energy-oil", "earnings"].includes(value) ? labelCategory(value) : "기타"];
  }
  return [key, ""];
}

function reasonBadges(article) {
  const reasons = Array.isArray(article.reasons) ? article.reasons : [];
  const labels = [];
  if (reasons.some(reason => reason === "multi_section" || reason.startsWith("topic:"))) labels.push("이슈");
  if (reasons.includes("chart")) labels.push("차트");
  for (const reason of reasons) {
    if (reason.startsWith("finance:")) {
      const value = reason.slice("finance:".length);
      labels.push(value === "finance" ? "금융 일반" : labelCategory(value));
    }
    if (reason.startsWith("business:")) labels.push(labelCategory(reason.slice("business:".length)));
  }
  return [...new Set(labels)].map(label => element("span", label, "badge"));
}

function articleList() {
  view.append(title("기사"));
  if (issues.length) {
    const labels = issues.map(issue => `${issue.keyword} · 기사 ${issue.count}건`);
    const more = labels.length > 5
      ? group("details", null, element("summary", "이슈 더 보기"), points(labels.slice(5))) : null;
    view.append(section("오늘의 이슈", issueDate ? muted(issueDate) : null, points(labels.slice(0, 5)), more));
  }
  if (!articles.length) {
    view.append(muted("저장된 기사가 없습니다."), button("설정 열기", () => navigate("settings")));
    return;
  }
  const sections = new Map();
  for (const article of articles) {
    const [root, categoryName] = articleGroup(article);
    if (!sections.has(root)) sections.set(root, new Map());
    const categories = sections.get(root);
    if (!categories.has(categoryName)) categories.set(categoryName, []);
    categories.get(categoryName).push(article);
  }
  for (const [root, categories] of sections) {
    const block = group("section", "article-section", element("h2", sectionLabels[root] || labelCategory(root || "기타")));
    for (const [label, items] of categories) {
      if (label) block.append(element("h3", label));
      for (const article of items) {
        const row = button("", () => openArticle(article), "article-row card");
        row.append(group("span", "meta", ...reasonBadges(article), element("span", dateOf(article)),
          study.has(`seen:${article.url}`) ? null : element("span", "새 기사", "badge")),
          element("strong", headline(article)));
        block.append(row);
      }
    }
    view.append(block);
  }
}

function points(items) {
  return group("ul", null, ...items.map(point => element("li", point)));
}

function textAndSpeech(text, className = "en") {
  return group("p", className, document.createTextNode(text || ""), speak(text));
}

function example(term) {
  return group("blockquote", null, textAndSpeech(term.sentence_from_article), muted(term.sentence_ko),
    element("p", term.extra_example, "en"));
}

function star(key) {
  const saved = button("", async () => {
    saved.disabled = true;
    try {
      await record(`term:${key}`, { starred: !progress(key).starred });
      paint();
      if (filterActive()) refreshVocabulary();
    } catch {
      storageError();
    } finally {
      saved.disabled = false;
    }
  });
  function paint() {
    const active = Boolean(progress(key).starred);
    saved.textContent = active ? "★" : "☆";
    saved.setAttribute("aria-label", active ? "별표 해제" : "별표 추가");
    saved.setAttribute("aria-pressed", String(active));
  }
  paint();
  return saved;
}

function termCard(term) {
  const heading = group("h2", "en", document.createTextNode(term.term), speak(term.term));
  return group("section", "card", group("div", "row", heading, star(termKey(term.term))),
    muted([term.part_of_speech, category(term.category)].filter(Boolean).join(" · ")),
    element("p", term.meaning_ko), element("p", term.meaning_en, "en"), muted(term.note_ko));
}

function renderBody(article) {
  const lookup = new Map(article.analysis.terms.filter(term => termKey(term.term))
    .map(term => [termKey(term.term), term.meaning_ko]));
  const escaped = [...lookup.keys()].sort((a, b) => b.length - a.length)
    .map(key => key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const expression = escaped.length ? new RegExp(`\\b(${escaped.join("|")})\\w*`, "gi") : null;
  const tip = element("p", "", "tip");
  tip.hidden = true;
  tip.setAttribute("role", "status");
  const body = group("section", "card article-body", tip);
  for (const block of article.body.split(/\r?\n\r?\n/)) {
    if (!block.trim()) continue;
    const heading = block.startsWith("## ");
    const text = heading ? block.slice(3) : block;
    const paragraph = element(heading ? "h2" : "p", null, "en");
    let cursor = 0;
    for (const match of expression ? text.matchAll(expression) : []) {
      paragraph.append(document.createTextNode(text.slice(cursor, match.index)));
      const mark = button(match[0], () => {
        tip.textContent = `${match[0]} · ${lookup.get(match[1].toLowerCase()) || ""}`;
        tip.hidden = false;
        paragraph.after(tip);
      }, "highlight");
      paragraph.append(mark);
      cursor = match.index + match[0].length;
    }
    paragraph.append(document.createTextNode(text.slice(cursor)));
    body.append(paragraph);
  }
  return body;
}

function articleDetail(article) {
  const analysis = article.analysis;
  view.append(button("← 기사 목록", () => navigate("articles"), "back"), element("h1", headline(article)),
    group("div", "meta", element("span", category(analysis.category), "badge"), element("span", dateOf(article))),
    textAndSpeech(article.title, "en source-title"), muted(article.dek));
  const tabs = [["summary", "요약"], ["terms", "용어"], ["sentences", "문장 해석"], ["quiz", "퀴즈"], ["body", "원문"]];
  const controls = group("div", "tabs");
  controls.setAttribute("aria-label", "기사 학습 메뉴");
  for (const [pane, label] of tabs) {
    const tab = button(label, () => {
      route.pane = pane;
      render();
      view.querySelector('.tabs button[aria-pressed="true"]')?.focus({ preventScroll: true });
    });
    tab.setAttribute("aria-pressed", String(route.pane === pane));
    controls.append(tab);
  }
  view.append(controls);
  if (route.pane === "summary") {
    view.append(section("한국어 요약", element("p", analysis.summary_ko), points(analysis.key_points_ko)),
      section("영어 요약", textAndSpeech(analysis.summary_en), points(analysis.key_points_en)));
  } else if (route.pane === "terms") {
    for (const term of analysis.terms) {
      const card = termCard(term);
      card.append(example(term));
      view.append(card);
    }
  } else if (route.pane === "sentences") {
    for (const sentence of analysis.sentences) {
      view.append(group("section", "card", textAndSpeech(sentence.en),
        element("p", `직역 · ${sentence.literal_ko}`), element("p", `의역 · ${sentence.natural_ko}`), points(sentence.points_ko)));
    }
  } else if (route.pane === "quiz") {
    renderQuizQuestions(quizItems(article));
  } else {
    view.append(renderBody(article));
  }
}

function filterActive() {
  return route.tab === "vocab" && !route.term && route.starred;
}

function refreshVocabulary() {
  const list = view.querySelector("#term-list");
  if (!list) return;
  const query = (route.query || "").trim().toLowerCase();
  const shown = terms.filter(term =>
    (!route.starred || progress(term.key).starred)
    && [term.term, term.meaning_ko, term.meaning_en].some(value => String(value ?? "").toLowerCase().includes(query))
  );
  list.replaceChildren();
  if (!shown.length) list.append(muted("조건에 맞는 용어가 없습니다."));
  for (const term of shown) {
    const label = button("", () => navigate("vocab", { term, query: route.query, starred: route.starred }), "term-button");
    label.append(element("strong", term.term, "en"), muted(`${term.meaning_ko || ""} · 기사 ${term.examples.size}건`));
    list.append(group("div", "card row", label, star(term.key)));
  }
}

function vocabulary() {
  if (route.term) {
    view.append(button("← 단어장", () => navigate("vocab", { query: route.query, starred: route.starred }), "back"), termCard(route.term));
    for (const { article, term } of route.term.examples.values()) {
      view.append(group("section", "card", button(headline(article), () => openArticle(article)), example(term)));
    }
    return;
  }
  const input = element("input");
  input.type = "search";
  input.placeholder = "영어 또는 한국어";
  input.value = route.query || "";
  input.addEventListener("input", () => {
    route.query = input.value;
    refreshVocabulary();
  });
  const checkbox = element("input");
  checkbox.type = "checkbox";
  checkbox.checked = Boolean(route.starred);
  checkbox.addEventListener("change", () => {
    route.starred = checkbox.checked;
    refreshVocabulary();
  });
  const list = element("div");
  list.id = "term-list";
  view.append(title("단어장"), group("div", "row",
    group("label", null, document.createTextNode("용어 검색"), input),
    group("label", "check", checkbox, document.createTextNode("★만 보기"))), list);
  refreshVocabulary();
}

function review() {
  if (!reviewQueue) {
    const today = localDate();
    reviewQueue = terms.filter(term => (progress(term.key).due || today) <= today)
      .sort((a, b) => Number(Boolean(progress(b.key).starred)) - Number(Boolean(progress(a.key).starred))
        || Number(!progress(a.key).reps) - Number(!progress(b.key).reps)
        || (progress(a.key).due || today).localeCompare(progress(b.key).due || today))
      .slice(0, 30);
  }
  view.append(title("복습"));
  const term = reviewQueue[0];
  if (!term) {
    view.append(muted("오늘 복습할 카드가 없습니다."));
    return;
  }
  const card = section(term.term, speak(term.term));
  card.classList.add("flash");
  const controls = group("div", "grades");
  controls.hidden = true;
  const answer = group("div", null, element("p", term.meaning_ko), element("p", term.meaning_en, "en"), muted(term.note_ko));
  answer.hidden = true;
  const reveal = button("뜻 보기", () => {
    reveal.hidden = true;
    answer.hidden = controls.hidden = false;
    controls.firstElementChild.focus();
  }, "primary");
  card.append(reveal, answer, controls);
  for (const [grade, label] of ["모름", "어려움", "알맞음", "쉬움"].entries()) {
    controls.append(button(label, async () => {
      const queue = reviewQueue;
      const active = route;
      Array.from(controls.children).forEach(control => { control.disabled = true; });
      try {
        await record(`term:${term.key}`, reviewTerm(progress(term.key), grade));
        queue.shift();
        if (grade === 0) queue.push(term);
        if (route === active) render();
      } catch {
        storageError();
        Array.from(controls.children).forEach(control => { control.disabled = false; });
      }
    }));
  }
  view.append(muted(`남은 카드 ${reviewQueue.length}장`), card);
}

function quizItems(article) {
  return article.analysis.quiz.map((question, index) => ({
    article, question, key: `quiz:${article.url}:${index}`,
  }));
}

function renderQuizQuestions(items, practice = false) {
  if (!items.length) {
    view.append(muted("풀이할 문제가 없습니다."));
    return;
  }
  const completed = new Map();
  const score = muted("");
  score.setAttribute("role", "status");
  function updateScore() {
    score.textContent = `${completed.size} / ${items.length}문항 풀이 · ${[...completed.values()].filter(Boolean).length}개 정답`;
  }
  view.append(score);
  for (const { article, question, key } of items) {
    const card = group("section", "card", element("h2", question.question, "en"));
    const feedback = muted(question.explanation_ko);
    feedback.hidden = true;
    feedback.setAttribute("role", "status");
    const choices = question.choices.map((choice, index) =>
      button(choice, async () => {
        choices.forEach(control => { control.disabled = true; });
        const correct = index === question.answer_index;
        try {
          await record(key, { selected: index, correct });
          showAnswer(index);
          completed.set(key, correct);
          updateScore();
        } catch {
          storageError();
          choices.forEach(control => { control.disabled = false; });
        }
      }, "choice en"));
    function showAnswer(index) {
      choices.forEach((control, choiceIndex) => {
        control.disabled = true;
        if (choiceIndex === question.answer_index) control.classList.add("right");
        if (choiceIndex === index && choiceIndex !== question.answer_index) control.classList.add("wrong");
      });
      feedback.hidden = false;
    }
    card.append(...choices, feedback);
    if (practice) card.append(button(headline(article), () => openArticle(article)));
    const previous = study.get(key);
    if (!practice && previous && previous.selected < choices.length) {
      showAnswer(previous.selected);
      completed.set(key, previous.selected === question.answer_index);
    }
    view.append(card);
  }
  updateScore();
}

function quiz() {
  view.append(title("퀴즈"));
  if (!questionSet) {
    const pool = articles.flatMap(quizItems);
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    questionSet = pool.slice(0, 10);
  }
  view.append(button("문제 다시 뽑기", () => navigate("quiz")));
  renderQuizQuestions(questionSet, true);
}

function settingsPage() {
  view.append(title("설정"));
  const connection = platform.connectionSettings({
    async changeSource(reload) {
      cancelRefresh();
      if (reload) {
        replaceArticles(await readArticles(platform.sourceKey()) || []);
        navigate("articles");
        await refreshData();
      }
    },
    showStatus, storageError,
  });
  const file = element("input");
  file.type = "file";
  file.accept = ".json,application/json";
  file.hidden = true;
  async function restore(text) {
    try {
      await importStudy(JSON.parse(text));
      setStudy(await readStudy());
      showStatus("학습 기록을 가져왔습니다.");
    } catch {
      showStatus("학습 기록을 가져오지 못했습니다. 백업 JSON을 확인하세요.");
    }
  }
  file.addEventListener("change", async () => {
    try {
      if (file.files[0]) await restore(await file.files[0].text());
    } catch {
      showStatus("백업 파일을 읽지 못했습니다.");
    } finally {
      file.value = "";
    }
  });
  const results = [...study.keys()].filter(key => key.startsWith("quiz:")).length;
  const copyFallback = element("textarea");
  copyFallback.readOnly = true;
  copyFallback.hidden = true;
  copyFallback.setAttribute("aria-label", "백업 JSON 복사");
  const pasted = element("textarea");
  pasted.placeholder = "백업 JSON 붙여넣기";
  pasted.setAttribute("aria-label", "백업 JSON 붙여넣기");
  const copyButton = button(platform.backupLabel, async () => {
    let serialized = "";
    try {
      const records = platform.settingsOnly ? [...study.values()] : await readStudy();
      serialized = JSON.stringify({ version: 1, records }, null, 2);
      await platform.exportBackup(serialized);
      if (platform.settingsOnly) showStatus("학습 기록을 클립보드에 복사했습니다.");
    } catch {
      copyFallback.value = serialized;
      copyFallback.hidden = false;
      copyFallback.focus();
      copyFallback.select();
      showStatus("아래 백업 JSON을 직접 복사하세요.");
    }
  });
  const fileButton = button(platform.settingsOnly ? "파일 가져오기" : "JSON 가져오기", () => file.click());
  const backup = section("학습 기록 백업",
    muted(`저장한 퀴즈 결과 ${results}건 · 별표, 복습 일정과 퀴즈 결과를 JSON으로 옮길 수 있습니다.`),
    group("div", "actions", copyButton, fileButton), file, copyFallback,
    platform.settingsOnly ? pasted : null,
    platform.settingsOnly ? button("붙여넣은 기록 가져오기", () => restore(pasted.value)) : null);
  if (platform.settingsOnly) {
    const dataInfo = muted(platform.dataInfo(articles.length));
    dataInfo.id = "data-info";
    view.append(section("기사 데이터", dataInfo), backup);
  } else {
    if (connection) view.append(connection);
    view.append(backup, section("홈 화면에 설치",
      muted("iPhone Safari는 공유 메뉴의 ‘홈 화면에 추가’를, Android Chrome은 메뉴의 ‘앱 설치’ 또는 ‘홈 화면에 추가’를 선택하세요.")));
  }
}

function render() {
  view.replaceChildren();
  for (const control of document.querySelectorAll(".bottom-nav button")) {
    if (control.dataset.tab === route.tab) control.setAttribute("aria-current", "page");
    else control.removeAttribute("aria-current");
  }
  if (route.tab === "articles") {
    if (route.article) articleDetail(route.article);
    else articleList();
  } else {
    ({ vocab: vocabulary, review, quiz, settings: settingsPage })[route.tab]();
  }
}

let touchStart;
document.addEventListener("touchstart", event => {
  touchStart = window.scrollY === 0 && event.touches.length === 1
    ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
}, { passive: true });
document.addEventListener("touchend", event => {
  const end = event.changedTouches[0];
  if (touchStart && window.scrollY === 0 && end.clientY - touchStart.y > 85
      && Math.abs(end.clientX - touchStart.x) < 50) refreshData();
  touchStart = null;
}, { passive: true });
document.addEventListener("touchcancel", () => { touchStart = null; }, { passive: true });

function setStudy(records) {
  study = new Map(records.map(item => [item.id, item]));
  if (route.tab === "vocab" && !route.term) refreshVocabulary();
  if (route.tab === "articles" && !route.article) render();
  if (route.tab === "review") {
    reviewQueue = null;
    render();
  }
}

async function start() {
  try {
    const [cached, records] = await Promise.all([readArticles(platform.sourceKey()), readStudy()]);
    replaceArticles(cached || []);
    setStudy(records);
    if (articles.length && !platform.canRefresh()) route = { tab: "articles" };
  } catch {
    storageError();
  }
  for (const control of document.querySelectorAll(".bottom-nav button")) {
    control.addEventListener("click", () => navigate(control.dataset.tab));
  }
  refreshButton.addEventListener("click", refreshData);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshData();
  });
  window.addEventListener("online", refreshData);
  render();
  refreshData();
  platform.setupOffline?.().catch(() => {
    showStatus("오프라인 앱을 준비하지 못했습니다. HTTPS 또는 localhost에서 다시 여세요.");
  });
  storage.connectStudy?.(setStudy);
}

start();
