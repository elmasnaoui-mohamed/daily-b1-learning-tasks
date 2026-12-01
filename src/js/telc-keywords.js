const STOP = new Set("aber auch bereits dabei dafür damit danach daher darum dass deren diese dieser dieses durch eigentlich einige einer eines einmal entweder etwas heute ihnen immer jedoch keine können könnte machen meist müssen nicht nichts noch oder schon selbst sollen sollte sondern sowie später statt über unsere unter viele welche werden wieder während wurde würden zusammen aufnahme antwort antworten behauptung aussage aussagen möglich richtig falsch ungefähr gegeben folgenden sowohl information personen menschen".split(" "));

function words(text) {
  return [...String(text || "").matchAll(/[\p{L}\p{N}]+/gu)]
    .map(([word]) => word.toLocaleLowerCase("de"))
    .filter((term) => term.length >= 5 && !STOP.has(term));
}

const CONTEXT_FAMILIES = [
  ["früher", "vergangen", "historisch", "damals"],
  ["licht", "beleucht", "lampen", "glühbirn", "kerzen"],
  ["ländlich", "landleb", "dörf", "dorf"],
  ["stadt", "großstäd", "metropol", "urban"],
  ["erhol", "entspann", "ausruh", "abschalt"],
  ["günstig", "preiswert", "billig", "kostengünstig"],
  ["teuer", "kostspielig", "hohe kosten"],
];

const LICHT_CONTEXT = [
  ["Vor der Erfindung der Elektrizität war das anders", "Gearbeitet wurde von Sonnenaufgang bis Sonnenuntergang",
    "Danach war Beleuchtung nur mit Hilfsmitteln wie Feuer, Kerzen oder Petroleum möglich",
    "wie sich das Landleben früher nach Einbruch der Dunkelheit gestaltete"],
  ["Immer mehr Menschen verlassen die Metropolen und ziehen zurück in ländliche Regionen",
    "Sie schätzen die Ruhe, die Nähe zur Natur, die Hilfsbereitschaft der Nachbarn und die niedrigeren Mieten"],
  ["zu viel Licht hat Folgen für Menschen und Tiere", "Zugvögel verlieren die Orientierung",
    "der Mensch wird durch das Kunstlicht um einen gesunden Schlaf gebracht", "weder die Nachtruhe stört noch die Umwelt belastet"],
  ["kauften sie sich ein Wochenendhaus im Wald", "Heute verbringen sie dort so viel Zeit wie möglich",
    "Im Laufe der Jahre bauten sie das Haus um"],
  ["für kurze Zeit dem hektischen Alltag zu entkommen", "Familien mit Kindern schätzen es, wenn sie ihre Freizeit in der Natur verbringen können",
    "Immer mehr Großstädter suchen daher Erholung in der Natur"],
];

function literal(text) {
  return String(text || "").replace(/\*\*/g, "").replace(/\s+/g, " ").trim().toLocaleLowerCase("de");
}

const NEGATION = /\b(?:nicht|nie|kein(?:e[rmns]?)?|weder|niemals)\b/u;

function stem(word) {
  return word.length >= 7 ? word.replace(/(?:ern|en|er|es|e|s)$/u, "") : word;
}

function related(left, right) {
  return stem(left) === stem(right) || CONTEXT_FAMILIES.some((family) =>
    family.some((part) => left.startsWith(part)) && family.some((part) => right.startsWith(part)));
}

function clauses(value) {
  return literal(value).split(/(?<=[.!?;])\s+|,\s*(?=(?:aber|sondern|während|obwohl|denn)\b)/u)
    .map((part) => part.trim().replace(/[.!?;]$/u, ""))
    .filter((part) => part.length <= 155 && part.split(/\s+/u).length >= 4);
}

function supportingPhrases(text, answer, prompt = "", alternatives = []) {
  const answerTerms = [...new Set(words(answer))];
  const promptTerms = [...new Set(words(prompt))];
  const distractors = alternatives.map(words);
  const distinctive = answerTerms.filter((word) => !distractors.some((terms) => terms.some((other) => related(word, other))));
  if (!answerTerms.length) return [];
  const ranked = [];
  for (const phrase of clauses(text)) {
    if (NEGATION.test(phrase) !== NEGATION.test(literal(answer))) continue;
    const available = words(phrase);
    const matched = answerTerms.filter((word) => available.some((other) => related(word, other)));
    const exact = matched.filter((word) => available.some((other) => stem(word) === stem(other)));
    const distinguishing = matched.filter((word) => distinctive.includes(word));
    const anchor = promptTerms.some((word) => !answerTerms.includes(word) && available.includes(word));
    const numbers = literal(answer).match(/\d+(?:[.,]\d+)*/gu) || [];
    if (numbers.some((number) => !(phrase.match(/\d+(?:[.,]\d+)*/gu) || []).includes(number))) continue;
    if (!exact.length || (matched.length < 2 && !(anchor && distinguishing.length))) continue;
    if (alternatives.length && !distinguishing.length) {
      const mostCompeting = Math.max(...distractors.map((terms) =>
        new Set(terms.filter((word) => available.includes(word))).size));
      if (exact.length <= mostCompeting) continue;
    }
    ranked.push({ phrase, score: 3 * distinguishing.length + 2 * exact.length + Number(anchor) });
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, 2).map(({ phrase }) => phrase);
}

function taskPhrases(text, relatedText) {
  const terms = new Set(words(relatedText));
  return clauses(text).filter((phrase) => new Set(words(phrase).filter((word) => terms.has(word))).size >= 2).slice(0, 2);
}

const GRAMMAR_PAIRS = [
  ["zwar", "aber"], ["einerseits", "andererseits"], ["weder", "noch"], ["entweder", "oder"],
  ["sowohl", "als auch"], ["nicht nur", "sondern auch"], ["je", "desto"],
];
const GRAMMAR_FRAMES = [
  [/in anspruch$/u, /^(nehmen|nimmt|nahm|nahmen)$/u],
  [/zur verfügung$/u, /^(stehen|steht|stellen|stellt)$/u],
  [/sich (?:sehr )?auf$/u, /^(freuen|freut)$/u],
  [/ist es schon (?:bald )?ein halbes jahr$/u, /^her$/u],
];

function grammarEvidence(item, gap, value) {
  const parts = literal(item.briefText).split(/(\[\d+b?\])/u);
  for (let i = 1; i < parts.length; i += 2) {
    if (parts[i] !== `[${gap.id}]` && parts[i] !== `[${gap.id}b]`) continue;
    const before = parts[i - 1].split(/[.!?;]/u).at(-1).trim();
    const after = parts[i + 1].split(/[.!?;]/u)[0].trim();
    for (const [left, right] of GRAMMAR_PAIRS) {
      const pair = value === left ? right : value === right ? left : null;
      if (!pair) continue;
      for (const side of [before, after]) {
        const tokens = side.split(/\s+/u);
        const index = tokens.findIndex((word, j) => tokens.slice(j, j + pair.split(" ").length).join(" ").replace(/[,.:]$/u, "") === pair);
        if (index >= 0 && tokens.length >= 3) {
          return [tokens.slice(Math.max(0, index - 2), index + pair.split(" ").length + 4).join(" ").replace(/[,.:]$/u, "")];
        }
      }
    }
    for (const [frame, answer] of GRAMMAR_FRAMES) {
      if (frame.test(before) && answer.test(value)) {
        return [before.split(/\s+/u).slice(-7).join(" ")];
      }
    }
  }
  return [];
}

function optionCues(option) {
  const text = literal(option);
  return text && text.length <= 100 ? [text] : [];
}

function textOf(node) {
  return node?.textContent || "";
}

function fieldMap(body, module) {
  const fields = new Map();
  const set = (name, selector) => {
    const node = body.querySelector(selector);
    if (node) fields.set(name, node);
  };
  const list = (name, selector) => body.querySelectorAll(selector)
    .forEach((node, index) => fields.set(`${name}.${index}`, node));
  if (module === "lesenTeil1") {
    list("texte", ".telc-text-card [data-vocabulary-passage]");
    list("headings", ".telc-heading-option span");
  } else if (module === "lesenTeil2") {
    set("text", ".telc-reading-paper [data-vocabulary-passage]");
  } else if (module === "lesenTeil3") {
    list("situations", ".telc-situation-card [data-vocabulary-passage]");
    body.querySelectorAll("[data-vocabulary-passage]").forEach((node) => {
      const code = node.dataset.vocabularyPassage.match(/:ad:([^:]+)$/);
      if (code) fields.set(`ad.${code[1].toLowerCase()}`, node);
    });
  } else if (module.startsWith("sprachbausteine")) {
    set("briefText", ".telc-gap-paper");
  } else if (module.startsWith("hoeren")) {
    list("statements", ".telc-radio-question legend, .telc-self-check__text");
    set("transcript", ".telc-transcript");
  } else if (module === "schreiben") {
    set("situation", ".telc-prompt-card > p");
    set("anzeige", ".telc-prompt-card blockquote");
    list("punkte", ".telc-prompt-card li");
  } else {
    set("teil2", ".telc-speaking-text");
    set("teil3", ".telc-prompt-card > p");
    list("opinions", ".telc-opinion-grid article");
    list("planning", ".telc-prompt-card li");
  }
  return fields;
}

function control(label, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "telc-keyword-toggle";
  button.dataset.keywordToggle = "group";
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-pressed", "false");
  button.title = label;
  const icon = document.createElement("span");
  icon.className = "telc-keyword-icon";
  icon.setAttribute("aria-hidden", "true");
  button.append(icon);
  button.addEventListener("click", action);
  return button;
}

function placeControl(anchor, button) {
  if (anchor.matches("[data-telc-custom-select], legend")) {
    const row = document.createElement(anchor.matches("legend, .telc-inline-select") ? "span" : "div");
    row.className = "telc-keyword-answer";
    if (anchor.matches("legend")) {
      const prompt = document.createElement("span");
      prompt.append(...anchor.childNodes);
      anchor.append(row);
      row.append(prompt, button);
    } else {
      anchor.before(row);
      row.append(button, anchor);
    }
  } else if (anchor.matches("summary, p, blockquote, li, h2, h3")) {
    anchor.after(button);
  } else {
    anchor.prepend(button);
  }
}

export function installTelcKeywords(shell, module, item, evidence, variant, gapItems, curated = {}) {
  const fields = fieldMap(shell, module);
  const plans = new Map();
  const groups = [];
  const register = (anchor, label, targets) => {
    if (!anchor) return;
    const id = groups.length;
    let planned = false;
    for (const { node, phrases, verified = false } of targets) {
      if (!node || !phrases?.length) continue;
      const usable = phrases.filter((phrase) => typeof phrase === "string" ? phrase.length > 0 : Boolean(phrase?.text));
      if (!usable.length) continue;
      const entries = plans.get(node) || [];
      entries.push({ id, phrases: usable, verified });
      plans.set(node, entries);
      planned = true;
    }
    if (!planned) return;
    const button = control(label, () => {
      const group = groups[id];
      group.active = !group.active;
      refresh();
    });
    groups.push({ anchor, button, active: false });
  };
  const derived = (node, phrases) => ({ node, phrases });
  const source = (node, path) => ({
    node,
    phrases: [
      ...(evidence[`variant.${variant}.${path}`] || (variant === 0 || module !== "lesenTeil2" ? evidence[path] : []) || []),
      ...(evidence["@live"]?.[`variant.${variant}.${path}`] ||
        (variant === 0 || module !== "lesenTeil2" ? evidence["@live"]?.[path] : []) || []),
    ],
    verified: true,
  });
  const optionsPanel = shell.querySelector(".telc-reference-panel > h2, .telc-question-panel > h2");

  if (module === "lesenTeil1") {
    item.texte.forEach((text, index) => {
      const name = `texte.${index}`;
      const passage = fields.get(name);
      const headingIndex = String(item.answers[index]).toLowerCase().charCodeAt(0) - 97;
      const headingName = `headings.${headingIndex}`;
      const heading = fields.get(headingName);
      if (!passage) return;
      const correct = item.headings[headingIndex];
      const alternatives = item.headings.filter((_, i) => i !== headingIndex);
      const published = evidence["@live"]?.[name]?.map((mark) => literal(mark.text)) || [];
      const cue = curated[String(index)];
      const candidates = cue?.answer === item.answers[index] && cue
        ? cue.phrases.map(literal)
        : item.key === "lv1_licht_new" ? LICHT_CONTEXT[index].map(literal) : supportingPhrases(text, correct, "", alternatives);
      const bridge = candidates.filter((phrase) =>
        !published.some((mark) => mark.length >= 12 && (mark.includes(phrase) || phrase.includes(mark))) &&
        new Set(published.filter((mark) => phrase.includes(mark))).size < 2);
      const clues = bridge.length ? optionCues(correct) : [];
      const group = [source(passage, name), derived(passage, bridge), source(heading, headingName), derived(heading, clues)];
      const select = passage.closest(".telc-text-card")?.querySelector("[data-telc-custom-select]");
      const dropdown = select?.querySelectorAll("[data-telc-select-option] > span")[headingIndex];
      register(select, `Schlüsselwörter für Text ${index + 1}`, [...group, derived(dropdown, clues)]);
    });
  } else if (module === "lesenTeil2") {
    const passage = fields.get("text");
    const questions = item.questions || item.variants?.[0]?.fragen || [];
    const passageTargets = [source(passage, "text")];
    const optionTargets = [];
    shell.querySelectorAll(".telc-radio-question").forEach((panel, index) => {
      const question = questions[index];
      if (!question) return;
      const correct = question.correct ?? question.answer;
      const choice = typeof correct === "number" ? correct : String(correct).toLowerCase().charCodeAt(0) - 97;
      const choices = question.options || question.opts || [];
      const others = choices.filter((_, i) => i !== choice);
      const option = panel.querySelectorAll("label > span")[choice];
      const prompt = panel.querySelector("legend");
      const cue = curated[`${variant}.${index}`];
      const bridge = cue && cue.answer === correct
        ? cue.phrases.map(literal)
        : supportingPhrases(item.text, choices[choice], question.text, others);
      const reference = evidence["@questions"]?.[`variant.${variant}.${index}`] || {};
      const passageHint = reference.passage?.length
        ? { node: passage, phrases: reference.passage, verified: true }
        : derived(passage, bridge);
      const questionHint = { node: prompt, phrases: reference.prompt, verified: true };
      const optionHint = { node: option, phrases: reference.options?.[choice], verified: true };
      const clues = bridge.length || reference.passage?.length ? optionCues(choices[choice]) : [];
      const visibleOptions = [source(prompt, `questions.${index}.text`), questionHint, derived(option, clues),
        source(option, `questions.${index}.options.${choice}`), optionHint];
      passageTargets.push(passageHint);
      optionTargets.push(...visibleOptions);
      register(prompt, `Schlüsselwörter für Aufgabe ${question.nr ?? index + 6}`, [passageHint, ...visibleOptions]);
    });
    register(passage, "Schlüsselwörter im Lesetext", passageTargets);
    register(optionsPanel, "Schlüsselwörter in den Antwortoptionen", optionTargets);
  } else if (module === "lesenTeil3") {
    const ads = new Map();
    const textSideOnly = Boolean(shell.querySelector(".telc-situation-workspace"));
    item.situations.forEach((situation, index) => {
      const name = `situations.${index}`;
      const prompt = fields.get(name);
      const letter = String(situation.answer).toLowerCase();
      const ad = fields.get(`ad.${letter}`);
      const candidate = shell.dataset.exerciseKey?.startsWith("B1:") ? curated[String(index)] : null;
      const cue = candidate?.answer === letter ? candidate : null;
      const contextAd = cue?.referenceLetter ? fields.get(`ad.${cue.referenceLetter}`) : ad;
      const matched = cue?.ad?.map(literal) || supportingPhrases(textOf(ad), textOf(prompt));
      const clue = cue?.prompt?.map(literal) || (matched.length ? supportingPhrases(textOf(prompt), matched.join(" ")) : []);
      const adIndex = [...fields.keys()].filter((field) => field.startsWith("ad.")).indexOf(`ad.${letter}`);
      const adHints = [source(ad, `advertisements.${adIndex}.1`), derived(contextAd, matched)];
      if (ad) ads.set(ad, [...(ads.get(ad) || []), ...adHints]);
      const select = prompt?.closest(".telc-situation-card")?.querySelector("[data-telc-custom-select]");
      if (!textSideOnly) {
        register(select, `Schlüsselwörter für Situation ${situation.id ?? index + 11}`,
          [source(prompt, name), derived(prompt, clue), ...adHints]);
      }
    });
    fields.forEach((node, name) => {
      if (name.startsWith("ad.")) {
        const heading = node.closest(".telc-advertisement")?.querySelector("[data-telc-custom-select]")
          || node.closest("details")?.querySelector("summary");
        register(heading, `Schlüsselwörter für Anzeige ${name.slice(3).toUpperCase()}`, ads.get(node) || []);
      }
    });
    if (!textSideOnly) {
      register(optionsPanel, "Schlüsselwörter in den Anzeigen", [...ads.values()].flat());
    }
  } else if (module.startsWith("sprachbausteine")) {
    const passage = fields.get("briefText");
    const gaps = gapItems(item);
    const bank = [...shell.querySelectorAll(".telc-word-bank > span")];
    const bankKeys = Object.keys(item.woerter || {});
    passage?.querySelectorAll("[data-telc-custom-select]").forEach((select) => {
      const index = Number(select.dataset.question);
      const gap = gaps[index];
      if (!gap) return;
      const answer = gap.answer;
      const option = [...select.querySelectorAll("[data-telc-select-option]")].find((node) => node.dataset.value === String(answer));
      const label = option?.querySelector(":scope > span");
      const keyedText = textOf(label).toLocaleLowerCase("de");
      const paragraph = select.closest("p");
      const cue = curated[String(gap.id)];
      const signals = grammarEvidence(item, gap, keyedText);
      const adjacent = [];
      if (cue && String(cue.answer) === String(answer)) {
        const context = literal(textOf(paragraph));
        signals.push(...cue.phrases.map(literal).filter((phrase) => context.includes(phrase)));
        const nextParagraph = paragraph?.nextElementSibling;
        if (nextParagraph?.matches("p")) {
          const nextContext = literal(textOf(nextParagraph));
          adjacent.push(...(cue.adjacentPhrases || []).map(literal).filter((phrase) => nextContext.includes(phrase)));
        }
      }
      const optionHint = signals.length || adjacent.length
        ? (item.answerIntegrityResolutions?.[index]?.accepted || [answer]).flatMap((value) => {
          const choice = [...select.querySelectorAll("[data-telc-select-option]")].find((node) => node.dataset.value === String(value));
          const choiceLabel = choice?.querySelector(":scope > span");
          return [
            { node: choiceLabel, phrases: [literal(textOf(choiceLabel))] },
            { node: bank[bankKeys.indexOf(String(value))], phrases: [literal(item.woerter?.[value])] },
          ];
        })
        : [];
      const contextHint = derived(paragraph, signals);
      register(select, `Schlüsselwörter für Lücke ${gap.id}`, [...optionHint, contextHint, derived(paragraph?.nextElementSibling, adjacent), source(paragraph, "briefText")]);
    });
  } else if (module.startsWith("hoeren")) {
    const transcript = fields.get("transcript");
    const transcriptTargets = [source(transcript, "hoertext")];
    const optionTargets = [];
    (item.items || item.aussagen || []).forEach((entry, index) => {
      const name = `statements.${index}`;
      const prompt = fields.get(name);
      const statement = literal(textOf(prompt)).replace(/[.!?]$/u, "");
      const quoted = entry.answer === true && statement.split(/\s+/u).length >= 4 &&
        clauses(textOf(transcript)).includes(statement) ? [statement] : [];
      const targets = [source(prompt, name), derived(prompt, quoted), derived(transcript, quoted)];
      if (quoted.length) {
        const option = prompt?.closest("fieldset")?.querySelectorAll("label > span")[entry.answer ? 0 : 1];
        const choice = derived(option, [textOf(option).toLowerCase()]);
        targets.push(choice);
        optionTargets.push(choice);
      }
      transcriptTargets.push(targets[2]);
      register(prompt, `Schlüsselwörter für Aussage ${index + 1}`, targets);
    });
    register(transcript?.querySelector("summary"), "Schlüsselwörter im Hörtext", transcriptTargets);
    register(optionsPanel, "Schlüsselwörter in den Antwortoptionen", optionTargets);
  } else {
    fields.forEach((node, name) => {
      const otherText = [...fields.values()].filter((field) => field !== node).map(textOf).join(" ");
      const title = textOf(shell.querySelector(".telc-prompt-card h2"));
      const cue = name.startsWith("punkte.")
        ? clauses(textOf(node)).slice(0, 1)
        : taskPhrases(textOf(node), `${title} ${otherText}`);
      register(node, module === "schreiben" ? "Schlüsselwörter für den Schreibauftrag" : "Schlüsselwörter für den Gesprächsauftrag",
        [source(node, name), derived(node, cue)]);
    });
  }

  const markers = renderMarks(plans);
  for (let id = 0; id < groups.length; id += 1) {
    if (markers.some((marker) => marker.entries.some((entry) => entry.id === id))) {
      const { anchor, button } = groups[id];
      placeControl(anchor, button);
    }
  }
  refresh();

  function refresh() {
    for (const group of groups) group.button.setAttribute("aria-pressed", String(group.active));
    for (const { element, entries } of markers) {
      const active = entries.filter((entry) => groups[entry.id].active);
      element.classList.toggle("is-keyword-active", active.length > 0);
      const kind = (active.length ? active : entries).some((entry) => entry.verified) ? "source" : "derived";
      element.dataset.keywordProvenance = kind;
      element.title = active.length ? (kind === "source" ? "Verifizierte Quellenmarkierung" : "Eigener Lernhinweis") : "";
    }
  }
}

function renderMarks(plans) {
  const byTextNode = new Map();
  const add = (node, entry, start, end) => {
    const found = byTextNode.get(node) || [];
    found.push({ id: entry.id, verified: entry.verified, start, end });
    byTextNode.set(node, found);
  };
  for (const [element, entries] of plans) {
    const nodes = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement.closest("button[data-telc-select-trigger], .telc-keyword-toggle")) continue;
      if (node.parentElement.closest("[data-telc-select-menu]") && !element.closest("[data-telc-select-menu]")) continue;
      nodes.push(node);
    }

    // A phrase may cross existing emphasis elements. Keep a map back to the original text nodes.
    let text = "";
    const offsets = [];
    for (const node of nodes) {
      for (let offset = 0; offset < node.length; offset += 1) {
        const char = node.data[offset];
        const space = /\s/u.test(char);
        if (space && (!text || text.endsWith(" "))) continue;
        text += space ? " " : char;
        offsets.push({ node, offset });
      }
    }

    for (const entry of entries) {
      for (const phrase of entry.phrases) {
        if (entry.verified && typeof phrase === "string") {
          for (const node of nodes) {
            if (!node.parentElement.closest(".telc-source-highlight")) continue;
            for (let start = node.data.indexOf(phrase); start >= 0; start = node.data.indexOf(phrase, start + phrase.length)) {
              add(node, entry, start, start + phrase.length);
            }
          }
          continue;
        }

        const expected = typeof phrase === "string" ? phrase : phrase.text;
        const escaped = expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const pattern = entry.verified ? new RegExp(escaped, "gu")
          : new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "giu");
        const matches = [...text.matchAll(pattern)];
        const selected = entry.verified ? matches.slice(phrase.occurrence, phrase.occurrence + 1) : matches;
        for (const match of selected) {
          const start = match.index;
          const limit = start + match[0].length;
          let j = start;
          while (j < limit) {
            const first = offsets[j];
            let end = j + 1;
            while (end < limit && offsets[end].node === first.node) end += 1;
            add(first.node, entry, first.offset, offsets[end - 1].offset + 1);
            j = end;
          }
        }
      }
    }
  }
  const markers = [];
  for (const [node, entries] of byTextNode) {
    const fragment = document.createDocumentFragment();
    const points = [...new Set([0, node.length, ...entries.flatMap(({ start, end }) => [start, end])])].sort((a, b) => a - b);
    for (let i = 1; i < points.length; i += 1) {
      const start = points[i - 1];
      const end = points[i];
      const text = node.data.slice(start, end);
      const covering = entries.filter((entry) => entry.start <= start && entry.end >= end);
      if (!covering.length) fragment.append(text);
      else {
        const element = document.createElement("mark");
        element.className = "telc-inline-keyword";
        element.textContent = text;
        markers.push({ element, entries: covering });
        fragment.append(element);
      }
    }
    node.replaceWith(fragment);
  }
  return markers;
}
