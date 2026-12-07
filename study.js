export const categoryLabel = {
  finance: "금융", economy: "경제", markets: "시장", politics: "정치",
  business: "기업", world: "국제", tech: "기술", other: "기타", expression: "표현",
};

export const termKey = term => term.trim().toLowerCase();

export function indexTerms(articles) {
  const terms = new Map();
  for (const article of articles) {
    for (const term of article.analysis.terms) {
      const key = termKey(term.term);
      if (!key) continue;
      if (!terms.has(key)) terms.set(key, { ...term, key, examples: new Map() });
      const entry = terms.get(key);
      if (!entry.examples.has(article.url)) entry.examples.set(article.url, { article, term });
    }
  }
  return [...terms.values()].sort((a, b) =>
    b.examples.size - a.examples.size || a.term.localeCompare(b.term, "en")
  );
}

export function localDate(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, "0")).join("-");
}

export function reviewTerm(previous, grade, now = new Date()) {
  let { ease = 2.5, interval = 0, reps = 0 } = previous || {};
  if (grade === 0) {
    reps = 0;
    interval = 0;
    ease = Math.max(1.3, ease - 0.2);
  } else {
    reps += 1;
    if (reps === 1) interval = grade < 3 ? 1 : 3;
    else if (reps === 2) interval = grade < 3 ? 3 : 6;
    else {
      const multiplier = { 1: 1.2, 2: ease, 3: 1.3 }[grade];
      const next = interval * multiplier;
      // Python round() rounds ties to an even integer.
      const rounded = next % 1 === 0.5 ? Math.floor(next) + (Math.floor(next) % 2) : Math.round(next);
      interval = Math.max(interval + 1, rounded);
    }
    ease = Math.max(1.3, ease + { 1: -0.15, 2: 0, 3: 0.15 }[grade]);
  }
  const due = new Date(now);
  due.setDate(due.getDate() + interval);
  return { ease, interval, reps, due: localDate(due) };
}
