import { installTelcKeywords } from "./telc-keywords.js";

const STORAGE_KEY = "deutschRinkute:telc:v1";

const AREA_META = {
  lesen: {
    label: "القراءة",
    de: "Leseverstehen",
    description: "نصوص، عناوين، اختيار من متعدد ومطابقة الإعلانات.",
    modules: ["lesenTeil1", "lesenTeil2", "lesenTeil3"],
    accent: "violet",
  },
  sprachbausteine: {
    label: "التراكيب اللغوية",
    de: "Sprachbausteine",
    description: "قواعد ومفردات داخل رسائل ونصوص امتحانية.",
    modules: ["sprachbausteineTeil1", "sprachbausteineTeil2"],
    accent: "magenta",
  },
  hoeren: {
    label: "الاستماع",
    de: "Hörverstehen",
    description: "تدريب على فهم المقابلات والإعلانات والمواقف المسموعة.",
    modules: ["hoerenTeil1", "hoerenTeil2", "hoerenTeil3"],
    accent: "cyan",
  },
  tuerkei: {
    label: "Türkei Hören",
    de: "Türkei Hören",
    description: "Hörverstehen · Teile 1–3",
    modules: ["hoerenTuerkeiTeil1", "hoerenTuerkeiTeil2", "hoerenTuerkeiTeil3"],
    accent: "cyan",
  },
  schreiben: {
    label: "الكتابة",
    de: "Schreiben",
    description: "مواضيع كتابة مع نقاط واضحة ومسودة محفوظة تلقائيًا.",
    modules: ["schreiben"],
    accent: "orange",
  },
  sprechen: {
    label: "المحادثة",
    de: "Sprechen",
    description: "موضوعات الرأي، العرض والتخطيط المشترك للامتحان الشفهي.",
    modules: ["sprechen"],
    accent: "green",
  },
};

const MODULE_LABELS = {
  lesenTeil1: "Lesen Teil 1 · Überschriften",
  lesenTeil2: "Lesen Teil 2 · Auswahl",
  lesenTeil3: "Lesen Teil 3 · Situationen",
  sprachbausteineTeil1: "Sprachbausteine Teil 1",
  sprachbausteineTeil2: "Sprachbausteine Teil 2",
  hoerenTeil1: "Hören Teil 1",
  hoerenTeil2: "Hören Teil 2",
  hoerenTeil3: "Hören Teil 3",
  hoerenTuerkeiTeil1: "Türkei Hören Teil 1",
  hoerenTuerkeiTeil2: "Türkei Hören Teil 2",
  hoerenTuerkeiTeil3: "Türkei Hören Teil 3",
  schreiben: "Schreiben",
  sprechen: "Sprechen",
};

const PUBLIC_AREAS = Object.entries(AREA_META).filter(([area]) => area !== "tuerkei");
const PUBLIC_MODULES = new Set(PUBLIC_AREAS.flatMap(([, area]) => area.modules));

const dataCache = new Map();
const keywordEvidenceRequests = new Map();

export function createTelcApp({ root, headerRoot, entryLink, menuToggle, showToast = () => { } }) {
  const state = readState();
  let renderToken = 0;
  let activeRoute = null;
  let menuOpen = false;
  const confirmationDialog = createConfirmationDialog();

  root.addEventListener("change", handleChange);
  root.addEventListener("input", handleInput);
  root.addEventListener("click", handleClick);
  root.addEventListener("keydown", handleKeydown);
  root.addEventListener("pointerup", handleVocabularySelection);
  root.addEventListener("touchend", handleVocabularySelection);
  root.addEventListener("keyup", handleVocabularySelection);
  root.addEventListener("pointerover", handleVocabularyPointerOver);
  root.addEventListener("pointerout", handleVocabularyPointerOut);
  root.addEventListener("focusin", handleVocabularyFocusIn);
  root.addEventListener("focusout", handleVocabularyFocusOut);
  document.addEventListener("click", handleDocumentClick);
  menuToggle?.addEventListener("click", () => setMenuOpen(!menuOpen));
  headerRoot?.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("a")) setMenuOpen(false);
  });
  document.addEventListener("click", (event) => {
    if (menuOpen && event.target instanceof Node && !headerRoot?.parentElement?.contains(event.target)) {
      setMenuOpen(false);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menuOpen) {
      setMenuOpen(false);
      menuToggle?.focus();
    }
  });

  async function render(route) {
    const sameExercise = route.exercise != null && ["level", "area", "module", "exercise", "variant"]
      .every((part) => activeRoute?.[part] === route[part]);
    const priorScroll = sameExercise ? window.scrollY : null;
    activeRoute = route;
    syncSimulationForRoute(route);
    hideVocabularyPopover();
    renderHeader(route);
    const token = ++renderToken;
    root.innerHTML = loadingMarkup();

    if (!route.level) {
      const [b1, b2] = await Promise.all([loadLevel("B1"), loadLevel("B2")]);
      if (token !== renderToken) return;
      root.innerHTML = renderLevelSelector(b1, b2, state);
      document.title = "TELC Prüfungsstudio | Deutsch mit Rinkute";
      return;
    }

    const hasKeywordControls = route.area === "lesen" ||
      (route.level === "B2" && ["hoeren", "tuerkei"].includes(route.area));
    const [data, keywordEvidence] = await Promise.all([
      loadLevel(route.level),
      hasKeywordControls && route.exercise != null
        && !isSimulationExercise(route, state.simulations[route.level]) ? loadKeywordEvidence(route.level) : null,
    ]);
    if (token !== renderToken) return;
    if (route.level === "B2") {
      const migratedV1 = migrateFidelityAnswers(data, state, "sourceFidelityV1", "sourceFidelityAnswerMigration");
      const migratedV2 = migrateFidelityAnswers(data, state, "sourceFidelityV2", "sourceFidelityAnswerMigrationV2");
      const migratedV3 = migrateFidelityAnswers(data, state, "sourceFidelityV3", "sourceFidelityAnswerMigrationV3");
      const migratedIntegrity = migrateFidelityAnswers(data, state, "answerIntegrityV1", "answerIntegrityChoiceMigration");
      const archivedRepairChoices = archiveRevisedChoices(data, state);
      if (migratedV1 || migratedV2 || migratedV3 || migratedIntegrity || archivedRepairChoices) saveState(state);
    }

    if (!route.area) {
      root.innerHTML = renderDashboard(route.level, data, state);
      document.title = `TELC ${route.level} | Deutsch mit Rinkute`;
      return;
    }

    if (route.area === "results") {
      root.innerHTML = renderResults(route.level, data, state);
      document.title = `Ergebnisse · TELC ${route.level}`;
      return;
    }

    if (route.area === "simulation") {
      root.innerHTML = renderSimulation(route.level, data, state);
      document.title = `Prüfungssimulation · TELC ${route.level}`;
      updateSimulationTimers();
      return;
    }

    const area = AREA_META[route.area];
    if (route.area === "tuerkei" && route.level === "B2" && (!route.module || route.exercise == null)) {
      location.replace("#/telc/B2/hoeren");
      return;
    }
    if (!area || (route.area === "tuerkei" && route.level !== "B2")) {
      location.hash = `#/telc/${route.level}`;
      return;
    }

    if (!route.module || route.exercise == null) {
      root.innerHTML = renderLibrary(route.level, route.area, data, state, route.module);
      document.title = `${area.de} · TELC ${route.level}`;
      return;
    }

    const items = data.modules[route.module];
    const index = Number.parseInt(route.exercise, 10);
    if (!area.modules.includes(route.module) || !items || !Number.isInteger(index) || !items[index]) {
      location.replace(`#/telc/${route.level}/${route.area === "tuerkei" ? "hoeren" : route.area}`);
      return;
    }

    const item = items[index];
    const variant = route.level === "B2" && route.module === "lesenTeil2" ? Number(route.variant) : 0;
    const selected = Number.isInteger(variant) && variant > 0 && item.variants?.[variant] ? variant : 0;
    const exercise = selected ? { ...item, key: `${item.key ?? item.id}:variant:${selected}`, questions: item.variants[selected].fragen, text: item.variants[selected].text ?? item.text } : item;
    root.innerHTML = renderExercise(route.level, route.area, route.module, index, exercise, items.length, state, selected);
    if (isSimulationExercise(route, state.simulations[route.level])) {
      root.querySelector("[data-exercise-key]")?.classList.add("telc-simulation-exercise");
    }
    const player = root.querySelector("[data-telc-audio]");
    const audioStatus = root.querySelector("[data-telc-audio-status]");
    if (player && audioStatus) {
      player.addEventListener("loadstart", () => { audioStatus.textContent = "Audio wird geladen …"; });
      player.addEventListener("waiting", () => { audioStatus.textContent = "Audio puffert …"; });
      player.addEventListener("canplay", () => { audioStatus.textContent = ""; });
      player.addEventListener("playing", () => { audioStatus.textContent = ""; });
      player.addEventListener("error", () => { audioStatus.textContent = "Audio konnte nicht geladen werden."; });
    }
    {
      const shell = root.querySelector("[data-exercise-key]");
      shell.querySelectorAll("[data-vocabulary-passage], .telc-radio-question, .telc-self-check__text, .telc-transcript, .telc-prompt-card, .telc-gap-paper p, .telc-heading-option > span").forEach((element) => {
        element.lang = "de";
        element.dir = "ltr";
      });
      shell.querySelector("[data-telc-draft]")?.setAttribute("dir", "ltr");
      if (hasKeywordControls && !isSimulationExercise(route, state.simulations[route.level])) {
        installTelcKeywords(shell, route.module, exercise,
          keywordEvidence?.source?.[route.module]?.[item.key ?? item.id] || {}, selected, gapItems,
          keywordEvidence?.contextual?.[route.module]?.[item.key ?? item.id] || {});
      }
    }
    restoreVocabularyHighlights();
    if (priorScroll != null) window.scrollTo({ top: priorScroll, behavior: "instant" });
    document.title = `${exerciseTitle(items[index])} · TELC ${route.level}`;
  }

  let selectedVocabularyRange = null;
  let activeVocabularyMark = null;
  let vocabularyPopoverPinned = false;

  function handleVocabularySelection(event) {
    if (!root.querySelector("[data-vocabulary-enabled]")) return;
    if (event.target.closest?.("[data-vocab-selection-action], [data-vocab-popover]")) return;
    if (event.type === "keyup" && (!event.shiftKey || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key))) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) {
      hideVocabularySelectionAction();
      return;
    }
    const range = selection.getRangeAt(0);
    const passage = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? range.commonAncestorContainer.closest?.("[data-vocabulary-passage]")
      : range.commonAncestorContainer.parentElement?.closest("[data-vocabulary-passage]");
    if (!passage || !root.contains(passage) || !passage.contains(range.startContainer) || !passage.contains(range.endContainer)) {
      hideVocabularySelectionAction();
      return;
    }
    const model = buildPassageTextModel(passage);
    let start = passageOffsetAt(model, range.startContainer, range.startOffset);
    let end = passageOffsetAt(model, range.endContainer, range.endOffset);
    while (start < end && /\s/u.test(model.text[start])) start += 1;
    while (end > start && /\s/u.test(model.text[end - 1])) end -= 1;
    if (start >= end || !model.text.slice(start, end).trim()) {
      hideVocabularySelectionAction();
      return;
    }

    selectedVocabularyRange = {
      exerciseId: root.querySelector("[data-exercise-key]")?.dataset.exerciseKey,
      passageId: passage.dataset.vocabularyPassage,
      passageText: model.text,
      start,
      end,
      selectedText: model.text.slice(start, end),
      rect: range.getBoundingClientRect(),
    };
    const action = root.querySelector("[data-vocab-selection-action]");
    if (!action) return;
    action.hidden = false;
    placeVocabularyPopup(action, selectedVocabularyRange.rect);
  }

  function handleVocabularyPointerOver(event) {
    const mark = event.target.closest?.("[data-vocabulary-mark]");
    if (!mark || mark.contains(event.relatedTarget) || vocabularyPopoverPinned) return;
    openVocabularyPopover(mark, false);
  }

  function handleVocabularyPointerOut(event) {
    const mark = event.target.closest?.("[data-vocabulary-mark]");
    const popover = root.querySelector("[data-vocab-popover]");
    if (mark && !mark.contains(event.relatedTarget) && !popover?.contains(event.relatedTarget)) {
      if (!vocabularyPopoverPinned && !mark.matches(":focus")) hideVocabularyPopover();
    }
    if (popover?.contains(event.target) && !popover.contains(event.relatedTarget) && !vocabularyPopoverPinned) {
      hideVocabularyPopover();
    }
  }

  function handleVocabularyFocusIn(event) {
    const mark = event.target.closest?.("[data-vocabulary-mark]");
    if (mark && !vocabularyPopoverPinned) openVocabularyPopover(mark, false);
  }

  function handleVocabularyFocusOut(event) {
    const popover = root.querySelector("[data-vocab-popover]");
    if (popover?.contains(event.target) && !popover.contains(event.relatedTarget) && !vocabularyPopoverPinned) {
      hideVocabularyPopover();
    }
    const mark = event.target.closest?.("[data-vocabulary-mark]");
    if (mark && !mark.contains(event.relatedTarget) && !vocabularyPopoverPinned && !popover?.contains(event.relatedTarget)) {
      hideVocabularyPopover();
    }
  }

  function handleVocabularyClick(event) {
    const markAction = event.target.closest("[data-vocab-mark-selection]");
    if (markAction) {
      if (!selectedVocabularyRange) return;
      const action = root.querySelector("[data-vocab-selection-action]");
      if (action) action.hidden = true;
      openVocabularyEntry(selectedVocabularyRange);
      return true;
    }

    const saveButton = event.target.closest("[data-vocab-save]");
    if (saveButton) {
      saveVocabularyAnnotation();
      return true;
    }

    const cancelEntry = event.target.closest("[data-vocab-cancel-entry]");
    if (cancelEntry) {
      hideVocabularyPopover();
      return true;
    }

    const annotationMark = event.target.closest("[data-vocabulary-mark]");
    if (annotationMark) {
      openVocabularyPopover(annotationMark, true);
      return true;
    }

    const showTranslation = event.target.closest("[data-vocab-show-translation]");
    if (showTranslation) {
      const translation = root.querySelector("[data-vocab-translation]");
      if (translation) translation.hidden = !translation.hidden;
      showTranslation.textContent = translation?.hidden ? "إظهار الترجمة" : "إخفاء الترجمة";
      return true;
    }

    const editTranslation = event.target.closest("[data-vocab-edit]");
    if (editTranslation) {
      const annotation = state.vocabulary[activeVocabularyMark];
      const form = root.querySelector("[data-vocab-entry]");
      const field = root.querySelector("[data-vocab-translation-input]");
      if (!annotation || !form || !field) return true;
      form.hidden = false;
      root.querySelector("[data-vocab-annotation-actions]").hidden = true;
      field.value = annotation.translation;
      field.focus();
      return true;
    }

    const learn = event.target.closest("[data-vocab-learn]");
    if (learn) {
      delete state.vocabulary[activeVocabularyMark];
      saveState(state);
      hideVocabularyPopover();
      restoreVocabularyHighlights();
      showToast("تمت إزالة الكلمة من النص");
      return true;
    }

    const close = event.target.closest("[data-vocab-close]");
    if (close) {
      const markId = activeVocabularyMark;
      hideVocabularyPopover();
      [...root.querySelectorAll("[data-vocabulary-mark]")].find((mark) => mark.dataset.vocabularyMark === markId)?.focus();
      return true;
    }

    return false;
  }

  function openVocabularyEntry(selection) {
    const popover = root.querySelector("[data-vocab-popover]");
    const form = root.querySelector("[data-vocab-entry]");
    if (!popover || !form) return;
    activeVocabularyMark = null;
    vocabularyPopoverPinned = true;
    root.querySelector("[data-vocab-annotation-actions]").hidden = true;
    root.querySelector("[data-vocab-translation-container]").hidden = true;
    root.querySelector("[data-vocab-selected-text]").textContent = selection.selectedText;
    root.querySelector("[data-vocab-selected-text]").closest("[data-vocab-selected]").hidden = false;
    form.hidden = false;
    popover.hidden = false;
    const field = root.querySelector("[data-vocab-translation-input]");
    field.value = "";
    placeVocabularyPopup(popover, selection.rect);
    field.focus();
  }

  function openVocabularyPopover(mark, pinned) {
    const annotation = state.vocabulary[mark.dataset.vocabularyMark];
    const popover = root.querySelector("[data-vocab-popover]");
    if (!annotation || !popover) return;
    selectedVocabularyRange = null;
    hideVocabularySelectionAction();
    activeVocabularyMark = annotation.id;
    vocabularyPopoverPinned = pinned;
    root.querySelector("[data-vocab-entry]").hidden = true;
    root.querySelector("[data-vocab-selected]").hidden = true;
    root.querySelector("[data-vocab-translation]").textContent = annotation.translation;
    root.querySelector("[data-vocab-translation-container]").hidden = false;
    root.querySelector("[data-vocab-translation]").hidden = false;
    const actions = root.querySelector("[data-vocab-annotation-actions]");
    actions.hidden = !pinned;
    const showButton = root.querySelector("[data-vocab-show-translation]");
    showButton.textContent = "إخفاء الترجمة";
    popover.hidden = false;
    placeVocabularyPopup(popover, mark.getBoundingClientRect());
    if (pinned) showButton.focus();
  }

  function saveVocabularyAnnotation() {
    const selection = selectedVocabularyRange;
    const field = root.querySelector("[data-vocab-translation-input]");
    const translation = field?.value.trim();
    if (!translation) {
      field?.focus();
      showToast("أدخل معنى الكلمة أولًا");
      return;
    }

    if (activeVocabularyMark) {
      const annotation = state.vocabulary[activeVocabularyMark];
      if (!annotation) return;
      annotation.translation = translation;
      annotation.updatedAt = new Date().toISOString();
      saveState(state);
      hideVocabularyPopover();
      restoreVocabularyHighlights();
      [...root.querySelectorAll("[data-vocabulary-mark]")].find((mark) => mark.dataset.vocabularyMark === annotation.id)?.focus();
      showToast("تم تحديث الترجمة");
      return;
    }
    if (!selection) return;

    const overlaps = Object.values(state.vocabulary).some((annotation) =>
      annotation.exerciseId === selection.exerciseId
      && annotation.passageId === selection.passageId
      && selection.start < annotation.end
      && selection.end > annotation.start
    );
    if (overlaps) {
      showToast("هذا الجزء محدد بالفعل؛ اختر نصًا آخر");
      return;
    }

    const now = new Date().toISOString();
    const id = createVocabularyId();
    state.vocabulary[id] = {
      id,
      exerciseId: selection.exerciseId,
      passageId: selection.passageId,
      selectedText: selection.selectedText,
      start: selection.start,
      end: selection.end,
      passageText: selection.passageText,
      translation,
      createdAt: now,
      updatedAt: now,
    };
    saveState(state);
    hideVocabularyPopover();
    selectedVocabularyRange = null;
    restoreVocabularyHighlights();
    [...root.querySelectorAll("[data-vocabulary-mark]")].find((mark) => mark.dataset.vocabularyMark === id)?.focus();
    showToast("تم حفظ الكلمة");
  }

  function restoreVocabularyHighlights() {
    root.querySelectorAll("[data-vocabulary-mark]").forEach((mark) => {
      mark.replaceWith(...mark.childNodes);
    });
    const passages = new Map([...root.querySelectorAll("[data-vocabulary-passage]")].map((passage) => [passage.dataset.vocabularyPassage, passage]));
    const annotations = Object.values(state.vocabulary)
      .filter((annotation) => annotation.exerciseId === root.querySelector("[data-exercise-key]")?.dataset.exerciseKey)
      .sort((left, right) => right.start - left.start);
    for (const annotation of annotations) {
      const passage = passages.get(annotation.passageId);
      if (!passage) continue;
      const model = buildPassageTextModel(passage);
      if (model.text !== annotation.passageText || model.text.slice(annotation.start, annotation.end) !== annotation.selectedText) continue;
      const segments = model.segments.filter((segment) => segment.start < annotation.end && segment.end > annotation.start).reverse();
      let first = true;
      for (const segment of segments) {
        const start = Math.max(annotation.start, segment.start) - segment.start;
        const end = Math.min(annotation.end, segment.end) - segment.start;
        if (start >= end) continue;
        const range = document.createRange();
        range.setStart(segment.node, start);
        range.setEnd(segment.node, end);
        const mark = document.createElement("span");
        mark.className = "telc-vocab-mark";
        mark.dataset.vocabularyMark = annotation.id;
        mark.tabIndex = first ? 0 : -1;
        mark.setAttribute("role", "button");
        mark.setAttribute("aria-haspopup", "dialog");
        mark.setAttribute("aria-label", `${annotation.selectedText}، اضغط لإظهار الترجمة والإجراءات`);
        mark.append(range.extractContents());
        range.insertNode(mark);
        first = false;
      }
    }
  }

  function hideVocabularySelectionAction() {
    const action = root.querySelector("[data-vocab-selection-action]");
    if (action) action.hidden = true;
    selectedVocabularyRange = null;
  }

  function hideVocabularyPopover() {
    const popover = root.querySelector("[data-vocab-popover]");
    if (popover) popover.hidden = true;
    if (popover) {
      const translation = popover.querySelector("[data-vocab-translation]");
      if (translation) translation.hidden = true;
      const form = popover.querySelector("[data-vocab-entry]");
      if (form) form.hidden = true;
    }
    activeVocabularyMark = null;
    vocabularyPopoverPinned = false;
    selectedVocabularyRange = null;
  }

  function placeVocabularyPopup(element, rect) {
    if (!element || !rect) return;
    const gap = 8;
    const width = Math.min(element.offsetWidth || 280, window.innerWidth - 24);
    const height = element.offsetHeight || 80;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const preferredTop = rect.bottom + gap + height < window.innerHeight
      ? rect.bottom + gap
      : rect.top - height - gap;
    const top = Math.max(12, Math.min(preferredTop, window.innerHeight - height - 12));
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
  }

  function handleChange(event) {
    const answer = event.target.closest("[data-telc-answer]");
    if (!answer) return;
    const exercise = root.querySelector("[data-exercise-key]");
    if (!exercise) return;
    const key = exercise.dataset.exerciseKey;
    state.answers[key] ||= {};
    if (answer.type === "checkbox" && !answer.checked) delete state.answers[key][answer.dataset.telcAnswer];
    else state.answers[key][answer.dataset.telcAnswer] = answer.value;
    delete state.results[key];
    saveState(state);
    if (answer.matches("[data-telc-no-advertisement]")) {
      syncAdvertisementMatches(exercise, state.answers[key]);
    }
    updateSavedIndicator();
  }

  function handleInput(event) {
    const draft = event.target.closest("[data-telc-draft]");
    if (!draft) return;
    state.drafts[draft.dataset.telcDraft] = draft.value;
    saveState(state);
    const counter = draft.closest(".telc-editor-card")?.querySelector("[data-draft-count]");
    if (counter) counter.textContent = `${draft.value.length} Zeichen`;
    updateSavedIndicator();
  }

  async function handleClick(event) {
    if (handleVocabularyClick(event)) return;

    const characterButton = event.target.closest("[data-telc-character]");
    if (characterButton) {
      insertDraftCharacter(characterButton);
      return;
    }

    const selectTrigger = event.target.closest("[data-telc-select-trigger]");
    if (selectTrigger) {
      toggleCustomSelect(selectTrigger);
      return;
    }

    const selectOption = event.target.closest("[data-telc-select-option]");
    if (selectOption) {
      chooseCustomSelectOption(selectOption);
      return;
    }

    const simulationStart = event.target.closest("[data-simulation-start]");
    if (simulationStart) {
      startSimulation(simulationStart.dataset.simulationStart);
      return;
    }

    const simulationReset = event.target.closest("[data-simulation-reset]");
    if (simulationReset) {
      const confirmed = await askForConfirmation({
        title: "بدء محاكاة جديدة؟",
        message: "سيتم حذف جلسة المحاكاة الحالية ومؤقتها، بينما ستبقى نتائج تمارينك المحفوظة.",
        confirmLabel: "ابدأ جلسة جديدة",
      });
      if (!confirmed) return;
      delete state.simulations[simulationReset.dataset.simulationReset];
      saveState(state);
      rerenderCurrentRoute();
      return;
    }

    const simulationToggle = event.target.closest("[data-simulation-toggle]");
    if (simulationToggle) {
      const level = simulationToggle.dataset.simulationToggle;
      const session = state.simulations[level];
      if (!session || session.finishedAt) return;
      if (session.pausedAt) {
        resumeSimulation(level);
        showToast("تم استئناف مؤقت المحاكاة");
      } else {
        pauseSimulation(level);
        showToast("تم إيقاف مؤقت المحاكاة مؤقتًا");
      }
      rerenderCurrentRoute();
      return;
    }

    const submit = event.target.closest("[data-telc-submit]");
    if (submit) {
      submitExercise(submit.dataset.telcSubmit);
      return;
    }

    const complete = event.target.closest("[data-telc-complete]");
    if (complete) {
      state.completed[complete.dataset.telcComplete] = !state.completed[complete.dataset.telcComplete];
      if (state.completed[complete.dataset.telcComplete]) markSimulationStep(complete.dataset.telcComplete);
      saveState(state);
      showToast(state.completed[complete.dataset.telcComplete] ? "تم حفظ إنجاز التمرين" : "تم فتح التمرين من جديد");
      rerenderCurrentRoute();
      return;
    }

    const reset = event.target.closest("[data-telc-reset]");
    if (reset) {
      const key = reset.dataset.telcReset;
      const confirmed = await askForConfirmation({
        title: "إعادة ضبط التمرين؟",
        message: "سيتم حذف إجاباتك ونتيجتك المحفوظة لهذا التمرين فقط.",
        confirmLabel: "إعادة الضبط",
      });
      if (!confirmed) return;
      delete state.answers[key];
      delete state.results[key];
      delete state.drafts[key];
      delete state.completed[key];
      saveState(state);
      showToast("تمت إعادة ضبط التمرين");
      rerenderCurrentRoute();
    }
  }

  function handleDocumentClick(event) {
    if (!root.contains(event.target) || !event.target.closest("[data-telc-custom-select]")) closeCustomSelects();
    const popover = root.querySelector("[data-vocab-popover]");
    if (
      popover?.hidden
      || popover?.contains(event.target)
      || event.target.closest?.("[data-vocabulary-mark], [data-vocab-selection-action]")
    ) return;
    hideVocabularyPopover();
  }

  function handleKeydown(event) {
    const vocabularyMark = event.target.closest("[data-vocabulary-mark]");
    if (vocabularyMark && ["Enter", " "].includes(event.key)) {
      event.preventDefault();
      openVocabularyPopover(vocabularyMark, true);
      return;
    }
    if (event.key === "Escape" && !root.querySelector("[data-vocab-popover]")?.hidden) {
      event.preventDefault();
      const markId = activeVocabularyMark;
      hideVocabularyPopover();
      [...root.querySelectorAll("[data-vocabulary-mark]")].find((mark) => mark.dataset.vocabularyMark === markId)?.focus();
      return;
    }

    const trigger = event.target.closest("[data-telc-select-trigger]");
    if (trigger && ["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      openCustomSelect(trigger, event.key === "ArrowUp" ? "last" : "selected");
      return;
    }

    const option = event.target.closest("[data-telc-select-option]");
    if (!option) return;
    const options = [...option.parentElement.querySelectorAll("[data-telc-select-option]")];
    const index = options.indexOf(option);
    if (["Enter", " "].includes(event.key)) {
      event.preventDefault();
      chooseCustomSelectOption(option);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      options[(index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      options[event.key === "Home" ? 0 : options.length - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      const select = option.closest("[data-telc-custom-select]");
      closeCustomSelects();
      select?.querySelector("[data-telc-select-trigger]")?.focus();
    }
  }

  function toggleCustomSelect(trigger) {
    const select = trigger.closest("[data-telc-custom-select]");
    const wasOpen = select?.classList.contains("is-open");
    closeCustomSelects();
    if (!wasOpen) openCustomSelect(trigger, "selected");
  }

  function openCustomSelect(trigger, focusTarget = null) {
    const select = trigger.closest("[data-telc-custom-select]");
    if (!select) return;
    closeCustomSelects();
    select.classList.add("is-open");
    trigger.setAttribute("aria-expanded", "true");
    const menu = select.querySelector("[data-telc-select-menu]");
    const inlineKeywordSelect = select.matches(".telc-keyword-answer > .telc-inline-select");
    if (inlineKeywordSelect) {
      const viewport = document.documentElement.clientWidth;
      const { left, width } = select.getBoundingClientRect();
      const menuWidth = Math.min(Math.max(width, 230), 300, viewport - 32);
      const gutter = 8;
      const menuLeft = Math.max(gutter, Math.min(left, viewport - menuWidth - gutter));
      menu.style.setProperty("--telc-keyword-menu-offset", `${menuLeft - left}px`);
    }
    menu.hidden = false;
    const actions = select.closest(".telc-exam-shell")?.querySelector(".telc-exam-actions");
    if (actions) {
      const bottom = Math.min(document.documentElement.clientHeight, actions.getBoundingClientRect().top);
      const headerBottom = document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0;
      const anchor = trigger.getBoundingClientRect();
      const above = anchor.top - headerBottom - 8;
      const below = bottom - anchor.bottom - 8;
      const opensAbove = below < menu.scrollHeight && above > below;
      menu.toggleAttribute("data-menu-above", opensAbove);
      menu.style.setProperty("--telc-menu-space", `${Math.max(44, opensAbove ? above : below)}px`);
    }
    if (focusTarget) {
      const options = [...menu.querySelectorAll("[data-telc-select-option]")];
      const target = focusTarget === "last" ? options.at(-1) : menu.querySelector('[aria-selected="true"]') || options[0];
      target?.focus({ preventScroll: inlineKeywordSelect });
    }
  }

  function closeCustomSelects() {
    root.querySelectorAll("[data-telc-custom-select].is-open").forEach((select) => {
      select.classList.remove("is-open");
      select.querySelector("[data-telc-select-trigger]")?.setAttribute("aria-expanded", "false");
      const menu = select.querySelector("[data-telc-select-menu]");
      if (menu) menu.hidden = true;
    });
  }

  function syncAdvertisementMatches(exercise, answers) {
    exercise.querySelectorAll(".telc-advertisement-match").forEach((select) => {
      const selected = Object.keys(answers).find((index) => answers[index] === select.dataset.question);
      const trigger = select.querySelector("[data-telc-select-trigger]");
      const label = trigger.querySelector("[data-telc-select-label]");
      label.textContent = trigger.getAttribute("aria-label");
      trigger.classList.toggle("has-value", selected != null);
      select.querySelectorAll("[data-telc-select-option]").forEach((option) => {
        const active = option.dataset.value === selected;
        option.classList.toggle("is-selected", active);
        option.setAttribute("aria-selected", String(active));
        if (active) label.textContent = option.dataset.display;
      });
    });
    exercise.querySelectorAll("[data-telc-no-advertisement]").forEach((checkbox) => {
      checkbox.checked = answers[checkbox.dataset.telcAnswer] === checkbox.value;
    });
  }

  function chooseCustomSelectOption(option) {
    const select = option.closest("[data-telc-custom-select]");
    const exercise = root.querySelector("[data-exercise-key]");
    if (!select || !exercise) return;
    const key = exercise.dataset.exerciseKey;
    const question = select.dataset.question;
    const value = option.dataset.value;
    state.answers[key] ||= {};
    if (select.matches(".telc-advertisement-match")) {
      const answers = state.answers[key];
      Object.keys(answers).forEach((index) => {
        if (answers[index] === question) delete answers[index];
      });
      if (value !== "–") answers[value] = question;
      syncAdvertisementMatches(exercise, answers);
    } else {
      state.answers[key][question] = value;
    }
    delete state.results[key];
    saveState(state);

    const trigger = select.querySelector("[data-telc-select-trigger]");
    [...root.querySelectorAll("[data-telc-custom-select]:not(.telc-advertisement-match)")].filter((item) => item.dataset.question === question).forEach((matchingSelect) => {
      const selectedOption = [...matchingSelect.querySelectorAll("[data-telc-select-option]")].find((item) => item.dataset.value === value);
      matchingSelect.querySelectorAll("[data-telc-select-option]").forEach((item) => {
        const selected = item.dataset.value === value;
        item.classList.toggle("is-selected", selected);
        item.setAttribute("aria-selected", String(selected));
      });
      const matchingTrigger = matchingSelect.querySelector("[data-telc-select-trigger]");
      const label = matchingTrigger?.querySelector("[data-telc-select-label]");
      if (label && selectedOption) label.textContent = selectedOption.dataset.display;
      matchingTrigger?.classList.add("has-value");
    });
    closeCustomSelects();
    trigger?.focus();
    updateSavedIndicator();
  }

  function insertDraftCharacter(button) {
    const editor = button.closest(".telc-editor-card")?.querySelector("[data-telc-draft]");
    if (!editor) return;
    const character = button.dataset.telcCharacter || "";
    const start = editor.selectionStart ?? editor.value.length;
    const end = editor.selectionEnd ?? start;
    editor.setRangeText(character, start, end, "end");
    editor.focus();
    editor.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function askForConfirmation({ title, message, confirmLabel }) {
    return confirmationDialog.open({ title, message, confirmLabel });
  }

  function submitExercise(key) {
    const exercise = root.querySelector("[data-exercise-key]");
    if (!exercise) return;
    const expected = JSON.parse(exercise.dataset.expected || "null");
    if (!expected) {
      state.completed[key] = true;
      markSimulationStep(key);
      saveState(state);
      showToast("تم حفظ إنجاز التمرين");
      rerenderCurrentRoute();
      return;
    }

    const answers = state.answers[key] || {};
    const entries = Object.entries(expected);
    const answered = entries.filter(([question]) => answers[question] != null).length;
    if (answered < entries.length) {
      showToast(`أجب عن جميع الأسئلة أولًا (${answered}/${entries.length})`);
      return;
    }

    const accepted = JSON.parse(exercise.dataset.acceptedAnswers || "{}");
    const score = entries.filter(([question, value]) => matchesAnswer(answers[question], accepted[question] || value)).length;
    state.results[key] = {
      score,
      total: entries.length,
      percent: Math.round((score / entries.length) * 100),
      submittedAt: new Date().toISOString(),
    };
    state.completed[key] = true;
    markSimulationStep(key);
    saveState(state);
    showToast(`النتيجة ${score} من ${entries.length} — يمكنك المحاولة بلا حدود`);
    rerenderCurrentRoute();
  }

  function rerenderCurrentRoute() {
    const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
    render({ view: "telc", level: parts[1], area: parts[2], module: parts[3], exercise: parts[4], variant: parts[5] });
  }

  function updateSavedIndicator() {
    const indicator = root.querySelector("[data-saved-indicator]");
    if (!indicator) return;
    indicator.textContent = "تم الحفظ الآن";
    indicator.classList.add("is-saved");
    window.setTimeout(() => indicator.classList.remove("is-saved"), 900);
  }

  async function startSimulation(level) {
    const data = await loadLevel(level);
    const plan = Object.entries(data.modules).flatMap(([module, items]) => {
      const eligible = simulationIndices(level, module, items);
      if (!eligible.length) return [];
      const index = eligible[Math.floor(Math.random() * eligible.length)];
      const item = items[index];
      return [{
        module,
        area: areaForModule(module),
        index,
        key: exerciseKey(level, module, item),
        title: exerciseTitle(item),
      }];
    });
    state.simulations[level] = {
      startedAt: Date.now(),
      durationSeconds: level === "B1" ? 150 * 60 : 180 * 60,
      plan,
      completed: [],
    };
    saveState(state);
    showToast("بدأت محاكاة الامتحان — المؤقت يعمل الآن");
    rerenderCurrentRoute();
  }

  function markSimulationStep(key) {
    const level = key.split(":")[0];
    const session = state.simulations[level];
    if (!session?.plan?.some((step) => step.key === key)) return;
    if (!session.completed.includes(key)) session.completed.push(key);
    if (session.completed.length === session.plan.length) session.finishedAt = Date.now();
    saveState(state);
    renderHeader(activeRoute);
  }

  function syncSimulationForRoute(route) {
    if (!route.level) {
      Object.keys(state.simulations).forEach((level) => pauseSimulation(level));
      return;
    }
    const session = state.simulations[route.level];
    if (!session || session.finishedAt || session.pausedAt) return;
    const insideSimulation = route.area === "simulation" || isSimulationExercise(route, session);
    if (!insideSimulation) pauseSimulation(route.level);
  }

  function pauseSimulation(level) {
    const session = state.simulations[level];
    if (!session || session.finishedAt || session.pausedAt) return;
    session.pausedAt = Date.now();
    saveState(state);
  }

  function resumeSimulation(level) {
    const session = state.simulations[level];
    if (!session?.pausedAt || session.finishedAt) return;
    session.startedAt += Date.now() - session.pausedAt;
    delete session.pausedAt;
    saveState(state);
  }

  function renderHeader(route) {
    if (entryLink) entryLink.hidden = true;
    if (!headerRoot) return;
    headerRoot.hidden = false;
    const level = route.level;
    headerRoot.classList.toggle("telc-header-nav--landing", !level);
    if (menuToggle) menuToggle.hidden = !level;
    setMenuOpen(false);
    const session = level ? state.simulations[level] : null;
    const showTimer = session && (route.area === "simulation" || isSimulationExercise(route, session));
    headerRoot.innerHTML = [
      '<a href="#/level/A1">منصة التعلّم</a>',
      level && route.area ? `<a href="#/telc/${level}">لوحة ${level}</a>` : "",
      level ? `<a href="#/telc/${level}/simulation" class="telc-header-nav__simulation">محاكاة${showTimer ? ' · <time data-simulation-timer></time>' : ""}</a>` : "",
      level ? `<a href="#/telc/${level}/results">النتائج</a>` : "",
      level ? '<a href="#/telc">تغيير المستوى</a>' : "",
    ].join("");
    updateSimulationTimers();
  }

  function leave() {
    confirmationDialog.close(false);
    if (entryLink) entryLink.hidden = false;
    if (headerRoot) {
      setMenuOpen(false);
      headerRoot.hidden = true;
      headerRoot.classList.remove("telc-header-nav--landing");
      headerRoot.innerHTML = "";
    }
    if (menuToggle) menuToggle.hidden = true;
  }

  function setMenuOpen(open) {
    menuOpen = open;
    headerRoot?.classList.toggle("is-open", open);
    menuToggle?.setAttribute("aria-expanded", String(open));
    menuToggle?.setAttribute("aria-label", open ? "إغلاق قائمة التنقل" : "فتح قائمة التنقل");
  }

  function updateSimulationTimers() {
    document.querySelectorAll("[data-simulation-timer]").forEach((timer) => {
      const level = timer.closest("[data-simulation-level]")?.dataset.simulationLevel || activeRoute?.level;
      const session = state.simulations[level];
      timer.textContent = session ? formatRemaining(session) : "";
    });
  }

  window.setInterval(updateSimulationTimers, 1000);

  return { render, leave };
}

function createConfirmationDialog() {
  const dialog = document.createElement("dialog");
  dialog.className = "telc-confirm-dialog";
  dialog.setAttribute("aria-labelledby", "telc-confirm-title");
  dialog.setAttribute("aria-describedby", "telc-confirm-message");
  dialog.innerHTML = `<div class="telc-confirm-dialog__panel" dir="rtl">
    <span class="telc-confirm-dialog__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 8v5m0 3.5v.5M10.3 4.5 3.6 16.1A2 2 0 0 0 5.3 19h13.4a2 2 0 0 0 1.7-2.9L13.7 4.5a2 2 0 0 0-3.4 0Z"/></svg></span>
    <div><span class="telc-kicker">تأكيد الإجراء</span><h2 id="telc-confirm-title"></h2><p id="telc-confirm-message"></p></div>
    <div class="telc-confirm-dialog__actions"><button class="telc-quiet-button" type="button" data-dialog-cancel>إلغاء</button><button class="telc-submit-button" type="button" data-dialog-confirm></button></div>
  </div>`;
  document.body.append(dialog);
  const title = dialog.querySelector("#telc-confirm-title");
  const message = dialog.querySelector("#telc-confirm-message");
  const confirmButton = dialog.querySelector("[data-dialog-confirm]");
  const cancelButton = dialog.querySelector("[data-dialog-cancel]");
  let resolver = null;

  function settle(value) {
    if (!dialog.open) return;
    dialog.close();
    const resolve = resolver;
    resolver = null;
    resolve?.(value);
  }

  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) settle(false);
  });
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    settle(false);
  });
  cancelButton.addEventListener("click", () => settle(false));
  confirmButton.addEventListener("click", () => settle(true));

  return {
    open(content) {
      if (dialog.open) settle(false);
      title.textContent = content.title;
      message.textContent = content.message;
      confirmButton.textContent = content.confirmLabel;
      const result = new Promise((resolve) => { resolver = resolve; });
      dialog.showModal();
      cancelButton.focus();
      return result;
    },
    close(value = false) {
      settle(value);
    },
  };
}

async function loadLevel(level) {
  if (!dataCache.has(level)) {
    dataCache.set(level, fetch(`./src/data/telc/${level.toLowerCase()}.json`).then((response) => {
      if (!response.ok) throw new Error(`Unable to load TELC ${level} data`);
      return response.json();
    }));
  }
  return dataCache.get(level);
}

function loadKeywordEvidence(level) {
  if (!keywordEvidenceRequests.has(level)) {
    const prefix = level.toLowerCase();
    const read = (name) => fetch(`./src/data/telc/${prefix}-${name}.json`)
      .then((response) => response.ok ? response.json() : null)
      .catch(() => null);
    keywordEvidenceRequests.set(level, Promise.all([
      read("keyword-evidence"), read("contextual-hints"),
    ]).then(([source, contextual]) => ({ source, contextual })));
  }
  return keywordEvidenceRequests.get(level);
}

function listeningAvailability(item, module, level) {
  if (isVerifiedListening(item, module, level)) return "verified";
  return item.audioReferences?.some((url) => typeof url === "string" && url.startsWith("https://telccfree.com/"))
    ? "unverified" : "unavailable";
}

function readState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    const answers = saved?.answers || {};
    const migrations = saved?.migrations || {};
    const key = "B2:sprachbausteineTeil1:b2_sb1_heike";
    if (!migrations.heikeGapOrder && answers[key]) {
      const previous = answers[key];
      migrations.heikeGapOrder = { previous };
      answers[key] = Object.fromEntries(Object.entries(previous).filter(([index]) => /^\d$/.test(index) && Number(index) < 9)
        .map(([index, value]) => [Number(index) < 4 ? index : String(Number(index) + 1), value]));
    }
    return {
      ...(saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {}),
      answers,
      migrations,
      drafts: saved?.drafts || {},
      results: saved?.results || {},
      completed: saved?.completed || {},
      simulations: saved?.simulations || {},
      vocabulary: saved?.vocabulary && typeof saved.vocabulary === "object" && !Array.isArray(saved.vocabulary) ? saved.vocabulary : {},
    };
  } catch {
    return { answers: {}, drafts: {}, results: {}, completed: {}, simulations: {}, vocabulary: {} };
  }
}

function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function migrateFidelityAnswers(data, state, version, mappingField) {
  state.migrations ??= {};
  if (state.migrations[version]) return false;
  const previous = {};
  for (const [module, items] of Object.entries(data.modules)) {
    for (const item of items) {
      const mapping = item[mappingField];
      const key = exerciseKey("B2", module, item);
      const saved = state.answers[key];
      if (!mapping || !saved || typeof saved !== "object") continue;
      previous[key] = saved;
      const retained = {};
      for (const [position, value] of Object.entries(saved)) {
        const target = mapping[position];
        if (target && Object.hasOwn(target.values, String(value))) {
          retained[target.position] = target.values[String(value)];
        }
      }
      state.answers[key] = retained;
    }
  }
  state.migrations[version] = { previous };
  return true;
}

function archiveRevisedChoices(data, state) {
  state.migrations ??= {};
  if (state.migrations.answerIntegrityV2) return false;
  const previous = {};
  for (const [module, items] of Object.entries(data.modules)) {
    for (const item of items) {
      if (!item.answerIntegrityV2Archive) continue;
      const key = exerciseKey("B2", module, item);
      const saved = state.answers[key];
      if (!saved) continue;
      for (const [position, values] of Object.entries(item.answerIntegrityV2Archive)) {
        if (!Object.hasOwn(saved, position) || (values && !values.includes(String(saved[position])))) continue;
        previous[key] ??= {};
        previous[key][position] = saved[position];
        delete saved[position];
      }
    }
  }
  state.migrations.answerIntegrityV2 = { previous };
  return true;
}

function renderLevelSelector(b1, b2, state) {
  return `<div class="telc-shell telc-selector">
    <header class="telc-hero">
      <span class="telc-kicker">Prüfungsstudio · استوديو الامتحانات</span>
      <h1>اختر مستوى امتحانك</h1>
      <p>تدرّب على بنية امتحان TELC الحقيقية، واحفظ إجاباتك وتقدمك تلقائيًا على هذا الجهاز.</p>
    </header>
    <div class="telc-level-grid">
      ${levelCard("B1", b1, state, "lime")}
      ${levelCard("B2", b2, state, "violet")}
    </div>
  </div>`;
}

function levelCard(level, data, state, accent) {
  const stats = levelStats(level, data, state);
  return `<a class="telc-level-card" data-accent="${accent}" href="#/telc/${level}" aria-label="فتح تدريب TELC ${level}">
    <div class="telc-level-card__head"><span class="telc-level-mark">${level}</span><span>${stats.completed}/${stats.total} مكتمل</span></div>
    <h2>TELC ${level}</h2>
    <p>Niveau ${level} · تدريب متكامل على أقسام الامتحان</p>
    <div class="telc-metric-row"><span><strong>${stats.total}</strong> مجموعة تدريب</span><span><strong>5</strong> مهارات</span><span><strong>${stats.percent}%</strong> تقدم</span></div>
    <div class="telc-progress" aria-label="تقدم ${level}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${stats.percent}"><span style="width:${stats.percent}%"></span></div>
    <span class="telc-primary-link">ابدأ تدريب ${level}<span aria-hidden="true">←</span></span>
  </a>`;
}

function renderDashboard(level, data, state) {
  const stats = levelStats(level, data, state);
  return `<div class="telc-shell">
    <header class="telc-dashboard-hero">
      <div><span class="telc-kicker">TELC Deutsch ${level}</span><h1>مساحة تدريبك للامتحان</h1><p>اختر المهارة، أكمل التمارين بالترتيب، وارجع في أي وقت لتجد إجاباتك محفوظة.</p></div>
      <div class="telc-progress-card"><strong>${stats.percent}%</strong><span>${stats.completed} من ${stats.total} مجموعة مكتملة</span><div class="telc-progress"><span style="width:${stats.percent}%"></span></div></div>
    </header>
    <section class="telc-area-grid" aria-label="أقسام امتحان TELC ${level}">
      ${PUBLIC_AREAS.map(([key, area], index) => areaCard(level, key, area, index, data, state)).join("")}
    </section>
    ${renderSimulationCard(level, data, state)}
  </div>`;
}

function simulationIndices(level, module, items) {
  if (!PUBLIC_MODULES.has(module)) return [];
  return items.flatMap((item, index) =>
    !item.sourceEditionAliasOf && hasSimulationQuestions(module, item) &&
    (!module.startsWith("hoeren") || isVerifiedListening(item, module, level)) ? [index] : []);
}

function simulationModuleCount(level, data) {
  return Object.entries(data.modules).filter(([module, items]) => simulationIndices(level, module, items).length).length;
}

function renderSimulationCard(level, data, state) {
  const session = state.simulations[level];
  const moduleCount = session?.plan.length ?? simulationModuleCount(level, data);
  const completed = session?.completed?.length || 0;
  return `<section class="telc-simulation-card" data-simulation-level="${level}">
    <div class="telc-simulation-card__copy"><span class="telc-kicker">Prüfungssimulation · محاكاة الامتحان</span><h2>اختبر استعدادك في جلسة كاملة</h2><p>تمرين واحد من كل جزء، مؤقت مستمر، وإجابات محفوظة حتى عند مغادرة الصفحة.</p></div>
    <div class="telc-simulation-card__status"><strong>${session ? `${completed}/${moduleCount}` : moduleCount}</strong><span>${session ? `أجزاء مكتملة${session.pausedAt ? " · متوقفة مؤقتًا" : ""}` : "أجزاء الامتحان"}</span></div>
    <a class="telc-primary-link" href="#/telc/${level}/simulation">${session ? "تابع المحاكاة" : "ابدأ المحاكاة"}<span aria-hidden="true">←</span></a>
  </section>`;
}

function renderSimulation(level, data, state) {
  const session = state.simulations[level];
  if (!session) {
    return `<div class="telc-shell telc-simulation" data-simulation-level="${level}">
      <header class="telc-simulation-hero"><span class="telc-kicker">TELC ${level} · Prüfungssimulation</span><h1>محاكاة امتحان كاملة</h1><p>سنختار تمرينًا من كل جزء من أجزاء الامتحان. يعمل المؤقت باستمرار، وتبقى إجاباتك محفوظة محليًا إذا غادرت وعدت لاحقًا.</p></header>
      <section class="telc-simulation-overview"><div><strong>${simulationModuleCount(level, data)}</strong><span>أجزاء امتحانية</span></div><div><strong>${level === "B1" ? "150" : "180"}</strong><span>دقيقة</span></div><div><strong>∞</strong><span>إعادة بلا حدود</span></div></section>
      <button class="telc-primary-link telc-simulation-start" type="button" data-simulation-start="${level}">ابدأ المحاكاة الآن</button>
    </div>`;
  }

  const finished = session.completed.length === session.plan.length;
  const paused = Boolean(session.pausedAt) && !finished;
  return `<div class="telc-shell telc-simulation" data-simulation-level="${level}">
    <header class="telc-simulation-hero"><span class="telc-kicker">TELC ${level} · Prüfungssimulation</span><h1>${finished ? "اكتملت المحاكاة" : paused ? "المحاكاة متوقفة مؤقتًا" : "المحاكاة قيد التنفيذ"}</h1><p>${finished ? "أكملت جميع أجزاء هذه الجلسة. يمكنك مراجعة إجاباتك أو بدء جلسة جديدة." : paused ? "المؤقت متوقف وإجاباتك محفوظة. استأنف عندما تكون جاهزًا." : "أكمل الأجزاء بالترتيب الذي يناسبك. المؤقت والتقدم محفوظان تلقائيًا."}</p><time class="telc-simulation-clock" data-simulation-timer aria-live="polite"></time><div class="telc-simulation-controls">${finished ? "" : `<button class="telc-submit-button" type="button" data-simulation-toggle="${level}">${paused ? "استئناف المؤقت" : "إيقاف المؤقت"}</button>`}<button class="telc-quiet-button" type="button" data-simulation-reset="${level}">بدء محاكاة جديدة</button></div></header>
    <section class="telc-simulation-plan" aria-label="أجزاء المحاكاة">${session.plan.map((step, index) => {
    const complete = session.completed.includes(step.key);
    return `<a class="telc-simulation-step ${complete ? "is-complete" : ""}" href="#/telc/${level}/${step.area}/${step.module}/${step.index}"><span>${String(index + 1).padStart(2, "0")}</span><div><small>${MODULE_LABELS[step.module]}</small><h2>${escapeHtml(step.title)}</h2></div><strong>${complete ? "مكتمل ✓" : "ابدأ"}</strong></a>`;
  }).join("")}</section>
  </div>`;
}

function renderResults(level, data, state) {
  const stats = levelStats(level, data, state);
  const scored = Object.entries(state.results).filter(([key]) =>
    key.startsWith(`${level}:`) && PUBLIC_MODULES.has(key.split(":")[1]));
  const correct = scored.reduce((sum, [, result]) => sum + result.score, 0);
  const total = scored.reduce((sum, [, result]) => sum + result.total, 0);
  const average = total ? Math.round((correct / total) * 100) : 0;
  return `<div class="telc-shell">
    <header class="telc-library-head"><span class="telc-kicker">Ergebnisse · النتائج</span><h1>تقدمك في TELC ${level}</h1><p>ملخص محلي مبني على التمارين التي صححتها أو أكملتها على هذا الجهاز.</p></header>
    <section class="telc-results-summary">
      <article><span>الإنجاز</span><strong>${stats.percent}%</strong><p>${stats.completed} من ${stats.total} مجموعة</p></article>
      <article><span>متوسط التصحيح</span><strong>${average}%</strong><p>${correct} من ${total || 0} إجابة صحيحة</p></article>
      <article><span>محاولات مصححة</span><strong>${scored.length}</strong><p>يمكنك إعادة أي تمرين بلا حدود</p></article>
    </section>
    <section class="telc-result-breakdown">${PUBLIC_AREAS.map(([areaKey, area]) => {
    const moduleNames = new Set(area.modules);
    const areaResults = scored.filter(([key]) => moduleNames.has(key.split(":")[1]));
    const areaCorrect = areaResults.reduce((sum, [, result]) => sum + result.score, 0);
    const areaTotal = areaResults.reduce((sum, [, result]) => sum + result.total, 0);
    const percent = areaTotal ? Math.round((areaCorrect / areaTotal) * 100) : 0;
    return `<a href="#/telc/${level}/${areaKey}"><div><span>${area.de}</span><h2>${area.label}</h2></div><strong>${areaTotal ? `${percent}%` : "—"}</strong></a>`;
  }).join("")}</section>
  </div>`;
}

function areaCard(level, key, area, index, data, state) {
  const keys = area.modules.flatMap((module) => (data.modules[module] || []).map((item) => exerciseKey(level, module, item)));
  const completed = keys.filter((itemKey) => state.completed[itemKey]).length;
  return `<a class="telc-area-card" data-accent="${area.accent}" href="#/telc/${level}/${key}">
    <div class="telc-area-card__top"><span class="telc-area-index">${String(index + 1).padStart(2, "0")}</span><span>${completed}/${keys.length}</span></div>
    <h2>${area.label}</h2><strong>${area.de}</strong><p>${area.description}</p>
    <div class="telc-area-card__footer"><span>عرض التمارين</span><span aria-hidden="true">←</span></div>
  </a>`;
}

function renderLibrary(level, areaKey, data, state, selectedModule) {
  const area = AREA_META[areaKey];
  const modules = selectedModule && area.modules.includes(selectedModule) ? [selectedModule] : area.modules;
  return `<div class="telc-shell">
    <header class="telc-library-head"><span class="telc-kicker">${area.de}</span><h1>${area.label}</h1><p>${area.description}</p></header>
    ${area.modules.length > 1 ? `<nav class="telc-module-tabs" aria-label="أجزاء ${area.de}">
      <a class="${selectedModule ? "" : "is-active"}" href="#/telc/${level}/${areaKey}">الكل</a>
      ${area.modules.map((module) => `<a class="${selectedModule === module ? "is-active" : ""}" href="#/telc/${level}/${areaKey}/${module}">${MODULE_LABELS[module]}</a>`).join("")}
    </nav>` : ""}
    ${modules.map((module) => exerciseSection(level, areaKey, module, data.modules[module] || [], state, area.modules.length > 1)).join("")}
  </div>`;
}

function exerciseSection(level, areaKey, module, items, state, showHeading) {
  return `<section class="telc-exercise-section">${showHeading ? `<div class="telc-section-heading"><h2 lang="de" dir="ltr">${MODULE_LABELS[module]}</h2><strong>${items.length} مجموعة</strong></div>` : ""}
    <div class="telc-exercise-grid">${items.map((item, index) => {
    const key = exerciseKey(level, module, item);
    const result = state.results[key];
    const complete = Boolean(state.completed[key]);
    return `<a class="telc-exercise-card ${complete ? "is-complete" : ""}" href="#/telc/${level}/${areaKey}/${module}/${index}">
        <span class="telc-exercise-number">${String(index + 1).padStart(2, "0")}</span>
        <div><h3 dir="auto">${escapeHtml(exerciseTitle(item))}</h3><p>${exerciseSubtitle(module, item)}</p></div>
        <span class="telc-exercise-status">${result ? `${result.score}/${result.total}` : complete ? "مكتمل" : "ابدأ"}</span>
      </a>`;
  }).join("")}</div></section>`;
}

function renderExercise(level, areaKey, module, index, item, total, state, selectedVariant = 0) {
  const key = exerciseKey(level, module, item);
  const saved = state.answers[key] || {};
  const session = state.simulations[level];
  const inSimulation = isSimulationExercise({ module, exercise: index }, session);
  const inExam = inSimulation && !session.completed.includes(key);
  const expected = scorableAnswers(module, item, inSimulation);
  const resolutions = item.answerIntegrityResolutions || {};
  const accepted = Object.fromEntries(Object.entries(resolutions).flatMap(([position, repair]) =>
    !inSimulation && repair.accepted.length > 1 ? [[position, repair.accepted]] : []));
  const flaggedNumbers = Object.values(item.answerIntegrityFlags || {}).map(({ number }) => number);
  const studyOnlyNumbers = Object.values(resolutions).filter(({ accepted }) => accepted.length > 1).map(({ number }) => number);
  const result = inExam ? null : state.results[key];
  const complete = Boolean(state.completed[key]);
  const feedback = result && (flaggedNumbers.length || Object.keys(resolutions).length)
    ? { ...result, expected, accepted }
    : result;
  const body = renderExerciseBody(module, item, key, saved, feedback, state.drafts[key] || "");
  const previous = index > 0 ? `#/telc/${level}/${areaKey}/${module}/${index - 1}` : null;
  const list = areaKey === "tuerkei" ? `#/telc/${level}/hoeren` : `#/telc/${level}/${areaKey}/${module}`;
  const next = index + 1 < total ? `#/telc/${level}/${areaKey}/${module}/${index + 1}` : list;

  const vocabularyControls = areaKey === "lesen" ? renderVocabularyControls() : "";
  const variants = level === "B2" && module === "lesenTeil2" && item.variants?.length > 1 ? `<nav class="telc-module-tabs" aria-label="Varianten">${item.variants.map((variant, i) => `<a ${i === selectedVariant ? 'aria-current="page" class="is-active"' : ""} href="#/telc/${level}/${areaKey}/${module}/${index}${i ? `/${i}` : ""}">${escapeHtml(variant.variantName || `Variante ${i + 1}`)}</a>`).join("")}</nav>` : "";
  return `<div class="telc-exam-shell" data-exercise-key="${escapeAttribute(key)}" ${level === "B2" || areaKey === "lesen" ? 'data-b2-keywords' : ""} ${/^(sprachbausteine|schreiben|sprechen)/.test(module) ? 'data-hide-keywords' : ""} data-expected="${escapeAttribute(JSON.stringify(expected))}" data-accepted-answers="${escapeAttribute(JSON.stringify(accepted))}" ${areaKey === "lesen" ? "data-vocabulary-enabled" : ""}>
    <div class="telc-frame telc-exam-content">
    <header class="telc-exam-head"><div><span class="telc-kicker" lang="de">${MODULE_LABELS[module]} · ${index + 1}/${total}</span><h1 id="telc-exam-title">${escapeHtml(exerciseTitle(item))}</h1></div><span dir="rtl" data-saved-indicator aria-live="polite"></span></header>
    ${result ? `<div class="telc-result ${result.percent >= 60 ? "is-pass" : "is-review"}"><strong>${result.score}/${result.total}</strong><span>${result.percent >= 60 ? "أحسنت — نتيجة ناجحة" : "راجع الإجابات وحاول مجددًا"}</span><em>${result.percent}%</em></div>` : ""}
    ${variants}
    ${flaggedNumbers.length ? `<p class="telc-grading-note" data-answer-integrity role="status" lang="de" dir="ltr">Aufgabe ${flaggedNumbers.join(", ")} wird nicht gewertet.</p>` : ""}
    ${studyOnlyNumbers.length ? `<p class="telc-grading-note" data-study-only-answers lang="de" dir="ltr">Aufgabe ${studyOnlyNumbers.join(", ")}: mehrere gültige Antworten im Training · ohne Wertung in der Simulation</p>` : ""}
    ${body}
    ${(level === "B2" || Object.keys(resolutions).length) && expected && result && !inExam && /^(lesen|sprachbausteine)/.test(module) ? renderAnswerReview(module, item, expected, saved) : ""}
    </div>
    ${vocabularyControls}
    <footer class="telc-frame telc-exam-actions">
      <div><a class="telc-secondary-link" href="${list}">العودة للقائمة</a>${previous ? `<a class="telc-secondary-link" href="${previous}">السابق</a>` : ""}<a class="telc-secondary-link" href="${next}">التالي</a></div>
      <div><button class="telc-quiet-button" type="button" data-telc-reset="${escapeAttribute(key)}">إعادة الضبط</button><button class="telc-submit-button" type="button" data-telc-${expected ? "submit" : "complete"}="${escapeAttribute(key)}">${expected ? "تصحيح الإجابات" : complete ? "تم الإنجاز ✓" : "حفظ كمنجز"}</button></div>
    </footer>
  </div>`;
}

function answerEvidence(module, item, index, value) {
  const letter = String(value ?? "").toLowerCase();
  const choice = typeof value === "number" || /^\d+$/.test(letter) ? Number(value) : letter.charCodeAt(0) - 97;
  if (module === "lesenTeil1") {
    return { label: item.headings[choice], text: item.texte[index], number: index + 1 };
  }
  if (module === "lesenTeil2") {
    const question = (item.questions || item.variants?.[0]?.fragen || [])[index];
    return { label: (question?.opts || question?.options || [])[choice], text: item.text, prompt: question?.text, number: question?.nr ?? index + 6 };
  }
  if (module === "lesenTeil3") {
    const situation = item.situations[index];
    const ads = item.anzeigen || item.infotexts || {};
    const ad = Object.entries(ads).find(([key]) => key.toLowerCase() === letter)?.[1];
    return { label: letter === "x" ? "Keine passende Anzeige / No matching advertisement" : `Anzeige ${letter.toUpperCase()}`,
      text: letter === "x" ? situation?.text : ad, prompt: situation?.text, number: situation?.id ?? index + 11 };
  }
  const gap = gapItems(item)[index];
  const label = gap?.opts?.[choice] ?? item.woerter?.[letter];
  const pattern = new RegExp(`\\[${Number(gap?.id)}(b?)\\]`, "g");
  const blocks = String(item.briefText ?? "").split(/\n{2,}/).filter((block) => [...block.matchAll(pattern)].length);
  return { label, number: gap?.id ?? index + 1,
    text: blocks.map((block) => block.replace(pattern, (_, suffix) => splitPairedOption(label ?? "", Boolean(suffix)))).join(" "),
    masked: blocks.map((block) => block.replace(pattern, "_____")).join(" "),
    grammar: true };
}

function clueExcerpt(text, cue) {
  const sections = stripFormatting(text).match(/[^.!?]+[.!?]?/g) || [];
  const words = (value) => [...new Set((stripFormatting(value).toLowerCase().match(/[\p{L}]{5,}/gu) || []))];
  const terms = words(cue);
  const ranked = sections.map((sentence, index) => ({ sentence: sentence.trim(), index,
    score: words(sentence).filter((word) => terms.some((term) => word === term)).length }));
  const best = ranked.reduce((winner, entry) => entry.score > (winner?.score ?? 0) ? entry : winner, null);
  return (best?.sentence || ranked[0]?.sentence || "").slice(0, 440);
}

const STUDY_GRAMMAR_RULES = {
  obwohl: ["„Obwohl“ leitet einen einräumenden Nebensatz ein. Das finite Verb steht am Ende.", "Obwohl introduces a concessive subordinate clause with the finite verb at the end."],
  weil: ["„Weil“ nennt einen Grund und leitet einen Nebensatz ein.", "Weil gives a reason and introduces a subordinate clause."],
  während: ["„Während“ kann Gleichzeitigkeit oder einen Gegensatz ausdrücken; vor einer Nominalgruppe kann es auch eine Präposition sein.", "Während can express simultaneity or contrast. Before a noun phrase it can also be a preposition."],
  deshalb: ["„Deshalb“ bezeichnet eine Folge. Steht es am Satzanfang, folgt im Hauptsatz das finite Verb.", "Deshalb marks a consequence. When it begins a main clause, the finite verb follows it."],
  sondern: ["„Sondern“ korrigiert oder ergänzt eine vorangehende Verneinung, etwa bei „nicht nur …, sondern auch …“.", "Sondern corrects or adds to a preceding negative, as in nicht nur …, sondern auch … ."],
  "so dass": ["„So dass“ leitet einen Nebensatz ein, der eine Folge beschreibt.", "So dass introduces a subordinate clause that states a consequence."],
  "um … zu": ["„Um … zu“ kennzeichnet einen Zweck und wird mit einem Infinitiv verwendet.", "Um … zu expresses purpose and is used with an infinitive."],
  damit: ["„Damit“ nennt einen Zweck oder ein Ziel.", "Damit introduces a purpose or goal."],
  trotzdem: ["„Trotzdem“ markiert einen Gegensatz zu einer Erwartung.", "Trotzdem marks a contrast with an expectation."],
  wenn: ["„Wenn“ kann eine Bedingung oder einen wiederholten Zeitpunkt einleiten.", "Wenn can introduce a condition or a recurring time."],
  als: ["„Als“ kann einen einmaligen Zeitpunkt in der Vergangenheit einleiten oder einen Vergleich ausdrücken.", "Als can introduce a single past time or express a comparison."],
};

function distractorContrast(module, item, position, selected, correct) {
  const same = value => String(value).toLowerCase() === String(selected).toLowerCase();
  if (module === "lesenTeil1") {
    const destination = item.answers.findIndex(same);
    if (destination >= 0 && destination !== position) {
      return ["Diese Überschrift gehört laut Lösung zu Text " + (destination + 1) + ". Vergleiche dessen Thema mit diesem Text.",
        "The answer key assigns this heading to passage " + (destination + 1) + ". Compare that passage’s topic with this one."];
    }
  }
  if (module === "lesenTeil3" && !same("x")) {
    const destination = item.situations.findIndex((entry,index) => index !== position && same(entry.answer));
    if (destination >= 0) {
      const number = item.situations[destination].id ?? destination + 11;
      return ["Diese Anzeige gehört laut Lösung zu Situation " + number + ". Vergleiche die Anforderungen der beiden Situationen.",
        "The answer key assigns this advertisement to situation " + number + ". Compare the two situations’ requirements."];
    }
  }
  if (module.startsWith("sprachbausteine")) {
    const ruleFor = value => STUDY_GRAMMAR_RULES[stripFormatting(answerEvidence(module,item,position,value).label).toLowerCase()];
    const wrongRule = ruleFor(selected);
    const rightRule = ruleFor(correct);
    if (wrongRule && rightRule && wrongRule !== rightRule) {
      return ["Deine Wahl: " + wrongRule[0] + " Im gegebenen Satz: " + rightRule[0],
        "Your choice: " + wrongRule[1] + " In the given sentence: " + rightRule[1]];
    }
  }
  return null;
}

function renderAnswerReview(module, item, expected, saved) {
  const rows = Object.entries(expected).map(([position, answer]) => {
    const index = Number(position);
    const detail = answerEvidence(module, item, index, answer);
    const choice = saved[position];
    const repair = item.answerIntegrityResolutions?.[position];
    const accepted = repair?.accepted || [answer];
    const wrong = choice != null && !matchesAnswer(choice, accepted);
    const picked = wrong ? answerEvidence(module, item, index, choice) : null;
    const specific = wrong ? distractorContrast(module,item,index,choice,answer) : null;
    const excerpt = detail.grammar ? stripFormatting(detail.text) : clueExcerpt(detail.text, `${detail.label ?? ""} ${detail.prompt ?? ""}`);
    const rule = detail.grammar && STUDY_GRAMMAR_RULES[stripFormatting(detail.label).toLowerCase()];
    const reason = rule || (detail.grammar ?
      ["Der eingesetzte Ausdruck zeigt die Kombination, die für diese Lücke im Lösungsschlüssel steht.", "The completed context shows the expression the answer key assigns to this gap."] :
      ["Prüfe die richtige Auswahl am Ausschnitt. Der Ausschnitt ist ein Lesehinweis und kann weiteren Kontext benötigen.", "Check the keyed choice against the excerpt. It is a reading clue and may need additional context."]);
    const answerLabel = typeof answer === "number" ? String.fromCharCode(65 + answer) : String(answer).toUpperCase();
    if (repair) {
      const labels = accepted.map((value) => stripFormatting(answerEvidence(module, item, index, value).label));
      const keyLabel = repair.sourceAnswerKind === "legacy" ? "Bisher / Previous" : "Quellenschlüssel / Source key";
      return `<article data-answer-review-item data-answer-repair="${escapeAttribute(repair.kind)}"><h3>Aufgabe ${escapeHtml(detail.number)}</h3>
        <p><strong>Gültig / Accepted:</strong> ${escapeHtml(labels.join(" · "))}</p>
        <p><strong>${keyLabel}:</strong> ${escapeHtml(repair.sourceAnswer)}</p>
        ${wrong ? `<p><strong>Deine Auswahl / Your choice:</strong> ${escapeHtml(stripFormatting(picked?.label || choice))}</p>` : ""}
        <p lang="de">${escapeHtml(repair.explanation.de)}</p><p lang="en">${escapeHtml(repair.explanation.en)}</p>
        <blockquote lang="de" dir="ltr">${escapeHtml(repair.evidence.join(" … "))}</blockquote></article>`;
    }
    const revealed = `<p><strong>Richtig / Correct:</strong> ${escapeHtml(answerLabel)}${detail.label ? ` · ${escapeHtml(stripFormatting(detail.label))}` : ""}</p><p lang="de">${reason[0]}</p><p lang="en">${reason[1]}</p>`;
    const contrast = picked ? `<p><strong>Deine Auswahl / Your choice:</strong> ${escapeHtml(stripFormatting(picked.label || choice))}</p>
      <p lang="de">${escapeHtml(specific?.[0] || (detail.grammar ? "Vergleiche die beiden eingesetzten Ausdrücke im selben Satz." : "Vergleiche die Aussage deiner Auswahl mit dem Textausschnitt."))}</p>
      <p lang="en">${escapeHtml(specific?.[1] || (detail.grammar ? "Compare how the two expressions read in the same sentence." : "Compare the claim made by your choice with the quoted context."))}</p>
      ${detail.grammar && picked.text ? `<blockquote>${escapeHtml(stripFormatting(picked.text))}</blockquote>` : ""}` : "";
    return `<article data-answer-review-item><h3>Aufgabe ${escapeHtml(detail.number)}</h3>
      ${revealed}${excerpt ? `<blockquote lang="de" dir="ltr">${escapeHtml(excerpt)}</blockquote>` : ""}${contrast}</article>`;
  });
  return `<section class="telc-answer-review" lang="de" dir="ltr" aria-label="Lösungen und Erklärungen" data-answer-review>
    <h2>Lösungen · Answer review</h2>${rows.join("")}</section>`;
}

function renderVocabularyControls() {
  return `<div class="telc-vocab-selection-action" data-vocab-selection-action hidden>
      <button type="button" data-vocab-mark-selection>Markiere das Wort</button>
    </div>
    <section class="telc-vocab-popover" data-vocab-popover role="dialog" aria-label="مفردات النص" hidden>
      <p class="telc-vocab-selected" data-vocab-selected hidden><bdi data-vocab-selected-text dir="auto"></bdi></p>
      <div class="telc-vocab-translation" data-vocab-translation-container hidden>
        <span>المعنى المحفوظ</span><bdi data-vocab-translation dir="auto" hidden></bdi>
      </div>
      <div class="telc-vocab-actions" data-vocab-annotation-actions hidden>
        <button type="button" data-vocab-show-translation>إظهار الترجمة</button>
        <button type="button" data-vocab-edit>تعديل الترجمة</button>
        <button type="button" data-vocab-learn>تعلمتها وإزالة التحديد</button>
        <button type="button" data-vocab-close>إغلاق</button>
      </div>
      <form class="telc-vocab-entry" data-vocab-entry hidden>
        <label for="telc-vocab-translation-input">أدخل المعنى الذي تريد حفظه</label>
        <textarea id="telc-vocab-translation-input" data-vocab-translation-input rows="3" dir="auto"></textarea>
        <div><button type="button" data-vocab-cancel-entry>إلغاء</button><button type="button" data-vocab-save>حفظ</button></div>
      </form>
    </section>`;
}

function renderVocabularyPassage(text, passageId) {
  return `<div data-vocabulary-passage="${escapeAttribute(passageId)}">${formatRichText(text)}</div>`;
}

function renderExerciseBody(module, item, key, saved, result, draft) {
  if (module === "lesenTeil1") return renderHeadingMatch(item, key, saved, result);
  if (module === "lesenTeil2") return renderReadingChoice(item, key, saved, result);
  if (module === "lesenTeil3") return renderSituationMatch(item, key, saved, result);
  if (module === "sprachbausteineTeil1") return renderGapOptions(item, saved, result);
  if (module === "sprachbausteineTeil2") return item.woerter ? renderWordBank(item, saved, result) : renderGapOptions(item, saved, result);
  if (module.startsWith("hoeren")) return renderListening(item, saved, result, module, key.split(":")[0]);
  if (module === "schreiben") return renderWriting(item, key, draft);
  return renderSpeaking(item, key, draft);
}

function renderHeadingMatch(item, key, saved, result) {
  const letters = item.headings.map((_, index) => String.fromCharCode(97 + index));
  const headingLabels = Object.fromEntries(letters.map((letter, index) => [letter, item.headings[index]]));
  return `<div class="telc-workspace"><main class="telc-content-stack">${item.texte.map((text, index) => {
    const question = String(index);
    return `<article class="telc-text-card ${feedbackClass(questionFeedback(result, question), saved[question], result?.accepted?.[question] || item.answers[index])}"><div class="telc-text-card__answer"><span>Text ${index + 1}</span>${selectControl(question, letters, saved[question], "اختر العنوان", headingLabels)}</div>${renderVocabularyPassage(text, `${key}:text:${index}`)}</article>`;
  }).join("")}</main><aside class="telc-reference-panel"><h2>Überschriften</h2>${item.headings.map((heading, index) => `<div class="telc-heading-option"><strong>${letters[index].toUpperCase()}</strong><span>${inlineRichText(heading)}</span></div>`).join("")}</aside></div>`;
}

function renderReadingChoice(item, key, saved, result) {
  const variant = item.variants?.[0];
  const questions = item.questions || variant?.fragen || [];
  return `<div class="telc-workspace"><article class="telc-reading-paper">${renderVocabularyPassage(item.text, `${key}:text`)}</article><aside class="telc-question-panel"><h2>Aufgaben</h2>${questions.map((question, index) => {
    const options = question.opts || question.options || [];
    const expected = question.answer ?? question.correct;
    return radioQuestion(String(index), question.text, options, saved[String(index)], expected, questionFeedback(result, index), typeof expected === "number" ? "index" : "letter");
  }).join("")}</aside></div>`;
}

function renderSituationMatch(item, key, saved, result) {
  const materials = item.anzeigen || item.infotexts || {};
  const keys = Object.keys(materials);
  const noMatch = item.situations.find(({ answer }) => /^x$/i.test(answer))?.answer;
  if ((noMatch || key.startsWith("B2:")) && !keys.some((letter) => /^x$/i.test(letter))) {
    keys.push(noMatch || (keys[0] === keys[0]?.toUpperCase() ? "X" : "x"));
  }
  const showTextsFirst = key.startsWith("B2:");
  const situationLabels = Object.fromEntries(item.situations.map((situation, index) => [index, String(situation.id ?? index + 1)]));
  const situationChoices = Object.keys(situationLabels);
  const noAd = keys.find((letter) => /^x$/i.test(letter));
  const situations = item.situations.map((situation, index) => {
    const answerControl = showTextsFirst
      ? `<label class="telc-situation-no-match"><input type="checkbox" data-telc-no-advertisement data-telc-answer="${index}" value="${escapeAttribute(noAd)}" ${saved[index] === noAd ? "checked" : ""}> X · Keine Anzeige</label>`
      : selectControl(String(index), keys, saved[index], "اختر الإعلان");
    return `<article class="telc-situation-card ${feedbackClass(key.startsWith("B1:") ? questionFeedback(result, index) : result, saved[index], situation.answer)}"><span>${situationLabels[index]}</span><div>${renderVocabularyPassage(situation.text, `${key}:situation:${situation.id ?? index}`)}</div>${answerControl}</article>`;
  }).join("");
  const advertisements = `<aside class="telc-reference-panel telc-reference-panel--wide"><h2>Anzeigen</h2>${Object.keys(materials).filter((letter) => letter.toLowerCase() !== "x").map((letter) => {
    const label = `<strong>${letter}</strong> Anzeige ${letter}`;
    const text = renderVocabularyPassage(materials[letter], `${key}:ad:${letter}`);
    return showTextsFirst
      ? `<article class="telc-advertisement"><header class="telc-advertisement__header"><h3>Anzeige ${escapeHtml(letter.toUpperCase())}</h3>${selectControl(letter, ["–", ...situationChoices], situationChoices.find((index) => saved[index] === letter), "اختر الحالة", situationLabels, "telc-advertisement-match")}</header>${text}</article>`
      : `<details><summary>${label}</summary>${text}</details>`;
  }).join("")}</aside>`;

  if (showTextsFirst) {
    return `<div class="telc-workspace telc-situation-workspace">${advertisements}<section class="telc-content-stack" aria-label="Situationen">${situations}</section></div>`;
  }
  return `<div class="telc-workspace"><main class="telc-content-stack">${situations}</main>${advertisements}</div>`;
}

function renderGapOptions(item, saved, result) {
  return `<article class="telc-reading-paper telc-gap-paper"><div class="telc-gap-paper__intro"><span>Sprachbausteine</span><strong>اختر الإجابة مباشرة داخل النص</strong></div>${formatGapText(item, saved, result)}</article>`;
}

function renderWordBank(item, saved, result) {
  const words = item.woerter || {};
  const keys = Object.keys(words);
  return `<div class="telc-workspace telc-gap-workspace"><article class="telc-reading-paper telc-gap-paper"><div class="telc-gap-paper__intro"><span>Sprachbausteine</span><strong>اختر الكلمة مباشرة داخل النص</strong></div>${formatGapText(item, saved, result, words)}</article><aside class="telc-reference-panel"><h2>Wortbank</h2><div class="telc-word-bank">${keys.map((letter) => `<span><strong>${letter.toUpperCase()}</strong>${escapeHtml(words[letter])}</span>`).join("")}</div></aside></div>`;
}

function renderListening(item, saved, result, module, level) {
  const items = item.items || (item.aussagen || []).map((text, index) => ({ id: index + 1, text }));
  const hasAnswers = items.every((entry) => typeof entry.answer === "boolean");
  const audio = listeningAvailability(item, module, level);
  const audioUrl = item.audioReferences?.find((url) => typeof url === "string" && url.startsWith("https://telccfree.com/"));
  const player = audioUrl ? `<audio class="telc-listening-player" data-telc-audio controls preload="${item.sourceFidelityRecordingUnverified ? "none" : "metadata"}" aria-label="Hörtext" src="${escapeAttribute(audioUrl)}"></audio><p role="status" lang="de" dir="ltr" data-telc-audio-status></p>` : "";
  const availability = audio === "unverified"
    ? '<p class="telc-listening-note" lang="de" dir="ltr">Audio nur zum Üben verfügbar.</p>'
    : !audioUrl ? '<p class="telc-listening-note" lang="de" dir="ltr">Kein Audio verfügbar.</p>' : "";
  return `<div class="telc-workspace"><main class="telc-content-stack"><section class="telc-listening-intro" ${audio ? `data-listening-availability="${audio}"` : ""}><h2 lang="de" dir="ltr">Hörtraining</h2><p>${hasAnswers ? "استمع ثم اختر صحيح أو خطأ." : "استمع وعلّم العبارات التي راجعتها."}</p>${player}${availability}${!audioUrl && item.code ? `<p lang="de" dir="ltr">Audio-Code: ${escapeHtml(item.code)}</p>` : ""}</section>${item.hoertext ? `<details class="telc-transcript"><summary>إظهار نص الاستماع · Hörtext</summary>${formatRichText(item.hoertext)}</details>` : ""}</main><aside class="telc-question-panel telc-listening-questions"><h2 lang="de" dir="ltr">Aussagen</h2>${items.map((entry, index) => hasAnswers ? renderListeningStatement(entry, index, saved, result) : `<label class="telc-self-check"><input type="checkbox" data-telc-answer="${index}" value="reviewed" ${saved[String(index)] ? "checked" : ""}><span class="telc-checkmark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg></span><span class="telc-self-check__text">${escapeHtml(entry.text)}</span></label>`).join("")}</aside></div>`;
}

function renderListeningStatement(entry, index, saved, result) {
  const value = saved[String(index)];
  const reviewed = value === "reviewed"
    ? "<small data-listening-previously-reviewed>Bereits angesehen</small>"
    : "";
  return reviewed + radioQuestion(String(index), entry.text, ["Richtig", "Falsch"], value, entry.answer, result, "boolean");
}

function renderWriting(item, key, draft) {
  return `<div class="telc-writing-layout"><section class="telc-prompt-card"><h2>Situation</h2>${key.startsWith("B1:") && item.sourceUrl ? formatRichText(item.situation) : `<p>${escapeHtml(item.situation)}</p>`}${item.anzeige ? `<blockquote>${escapeHtml(item.anzeige)}</blockquote>` : ""}<h3>${key.startsWith("B1:") && item.sourceInstructions ? escapeHtml(item.sourceInstructions) : "Behandeln Sie diese Punkte:"}</h3><ol>${item.punkte.map((point) => `<li>${escapeHtml(point)}</li>`).join("")}</ol></section><section class="telc-editor-card"><label for="telc-draft">Ihre Antwort</label>${characterToolbar("telc-draft")}<textarea id="telc-draft" data-telc-draft="${escapeAttribute(key)}" placeholder="Schreiben Sie hier Ihre Antwort …">${escapeHtml(draft)}</textarea><div><span data-draft-count>${draft.length} Zeichen</span><span>المسودة محفوظة تلقائيًا</span></div></section></div>`;
}

function renderSpeaking(item, key, draft) {
  const planningPoints = item.teil3s || item.teil3_stichworte || [];
  return `<div class="telc-speaking-layout"><section class="telc-prompt-card"><h2>Thema</h2>${item.mA ? `<div class="telc-opinion-grid"><article><strong>${escapeHtml(item.mA.name)}</strong>${formatRichText(item.mA.text)}</article><article><strong>${escapeHtml(item.mB?.name || "Position B")}</strong>${formatRichText(item.mB?.text || "")}</article></div>` : item.teil2 ? `<div class="telc-speaking-text">${formatRichText(item.teil2)}</div>` : ""}${item.speakingPart === 2 ? "" : `<h3>Gemeinsam planen</h3>${key.startsWith("B1:") && item.sourceUrl ? formatRichText(item.teil3 || "") : `<p>${escapeHtml(item.teil3 || "")}</p>`}`}${planningPoints.length ? `<ul>${planningPoints.map((point) => `<li>${escapeHtml(point)}</li>`).join("")}</ul>` : ""}</section><section class="telc-editor-card"><label for="telc-notes">Notizen und Redemittel</label>${characterToolbar("telc-notes")}<textarea id="telc-notes" data-telc-draft="${escapeAttribute(key)}" placeholder="Notieren Sie Argumente, Beispiele und Redemittel …">${escapeHtml(draft)}</textarea><div><span data-draft-count>${draft.length} Zeichen</span><span>تُحفظ ملاحظاتك تلقائيًا</span></div></section></div>`;
}

function characterToolbar(targetId) {
  return `<div class="telc-character-toolbar" role="group" aria-label="Deutsche Sonderzeichen">${["ä", "Ä", "ö", "Ö", "ü", "Ü", "ß"].map((character) => `<button type="button" data-telc-character="${character}" aria-label="${character} in das Textfeld einfügen" aria-controls="${targetId}">${character}</button>`).join("")}</div>`;
}

function gapItems(item) {
  if (Array.isArray(item.items)) return item.items;
  if (!item.woerter || !item.answers || Array.isArray(item.answers)) return [];
  return Object.entries(item.answers).map(([id, answer]) => ({ id, answer }));
}

function formatGapText(item, saved, result, wordLabels = null) {
  const gaps = new Map(gapItems(item).map((gap, index) => [String(gap.id), { gap, index }]));
  return String(item.briefText ?? "").split(/\n{2,}/).map((paragraph) => {
    let cursor = 0;
    let content = "";
    const placeholder = /\[(\d+)(b?)\]/g;
    for (const match of paragraph.matchAll(placeholder)) {
      content += inlineRichText(paragraph.slice(cursor, match.index)).replace(/\n/g, "<br>");
      const entry = gaps.get(match[1]);
      if (!entry) {
        content += escapeHtml(match[0]);
      } else {
        const { gap, index } = entry;
        const options = gap.opts ? gap.opts.map((_, optionIndex) => String.fromCharCode(97 + optionIndex)) : Object.keys(wordLabels || {});
        const labels = gap.opts
          ? Object.fromEntries(options.map((letter, optionIndex) => [letter, splitPairedOption(gap.opts[optionIndex], Boolean(match[2]))]))
          : wordLabels;
        const feedback = feedbackClass(questionFeedback(result, index), saved[String(index)], result?.accepted?.[index] || gap.answer);
        content += selectControl(String(index), options, saved[String(index)], `Lücke ${match[1]}${match[2]}`, labels, `telc-inline-select ${feedback}`);
      }
      cursor = match.index + match[0].length;
    }
    content += inlineRichText(paragraph.slice(cursor)).replace(/\n/g, "<br>");
    return `<p>${content}</p>`;
  }).join("");
}

function splitPairedOption(option, useSecondPart) {
  const parts = String(option).split(/\s*(?:\.\.\.|---)\s*/);
  return parts.length > 1 ? parts[useSecondPart ? 1 : 0] : option;
}

function radioQuestion(questionKey, prompt, options, saved, expected, result, mode) {
  return `<fieldset class="telc-radio-question"><legend>${inlineRichText(prompt)}</legend>${options.map((option, index) => {
    const value = mode === "boolean" ? String(index === 0) : mode === "index" ? String(index) : String.fromCharCode(97 + index);
    const stateClass = result ? String(value) === String(expected) ? "is-correct" : String(saved) === value ? "is-wrong" : "" : "";
    return `<label class="${stateClass}"><input type="radio" name="q-${questionKey}" data-telc-answer="${questionKey}" value="${value}" ${String(saved) === value ? "checked" : ""}><span>${inlineRichText(option)}</span></label>`;
  }).join("")}</fieldset>`;
}

function selectControl(question, options, saved, placeholder, labels = null, className = "") {
  const selected = options.find((value) => String(saved) === String(value));
  const isAdvertisement = className === "telc-advertisement-match";
  const displayFor = (value) => isAdvertisement ? labels[value] ?? value : optionDisplayLabel(value, labels);
  const displayLabel = selected == null ? placeholder : displayFor(selected);
  const listboxId = `telc-select-${question}-${Math.random().toString(36).slice(2, 8)}`;
  return `<span class="telc-custom-select ${className}" data-telc-custom-select data-question="${escapeAttribute(question)}">
    <button class="telc-custom-select__trigger ${selected == null ? "" : "has-value"}" type="button" data-telc-select-trigger aria-haspopup="listbox" aria-expanded="false" aria-controls="${listboxId}" aria-label="${escapeAttribute(placeholder)}"><span data-telc-select-label>${escapeHtml(displayLabel)}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></button>
    <span class="telc-custom-select__menu" id="${listboxId}" role="listbox" data-telc-select-menu hidden>${options.map((value) => {
    const isSelected = String(saved) === String(value);
    const title = labels ? stripFormatting(labels[value]) : "";
    const display = displayFor(value);
    return `<button class="telc-custom-select__option ${isSelected ? "is-selected" : ""}" type="button" role="option" aria-selected="${isSelected}" data-telc-select-option data-value="${escapeAttribute(value)}" data-display="${escapeAttribute(display)}" title="${escapeAttribute(display)}"><strong>${escapeHtml(isAdvertisement ? display : String(value).toUpperCase())}</strong>${title && !isAdvertisement ? `<span>${escapeHtml(title)}</span>` : ""}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg></button>`;
  }).join("")}</span>
  </span>`;
}

function optionDisplayLabel(value, labels) {
  const letter = String(value).toUpperCase();
  const title = labels ? stripFormatting(labels[value]) : "";
  return title ? `${letter} · ${title}` : letter;
}

function stripFormatting(value) {
  return String(value ?? "").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
}

function isVerifiedListening(item, module, level) {
  const evidence = item.listeningVerification;
  const count = module.endsWith("2") ? 10 : 5;
  return Boolean(evidence?.sourceIdentity === "verified" &&
    evidence.sourceUrl === item.sourceUrl && typeof item.sourceUrl === "string" &&
    evidence.recordingAlignment === "verified" && evidence.playback === "verified" &&
    typeof evidence.recordingUrl === "string" && /^https:\/\/telccfree\.com\//i.test(evidence.recordingUrl) &&
    item.audioReferences?.[0] === evidence.recordingUrl &&
    (level === "B1" ? ["chromium"] : ["chromium", "firefox", "webkit"]).every((engine) =>
      (["continuous_or_seek_probe", "prior_positional_probe"].includes(evidence.browserEvidence?.[engine]) ||
        (level === "B1" && evidence.browserEvidence?.[engine] === "start_playback_verified"))) &&
    Array.isArray(item.items) && item.items.length === count &&
    new Set(item.items.map((statement) => statement.id)).size === count &&
    item.items.every((statement) => statement.id != null && typeof statement.text === "string" &&
      statement.text.trim() && typeof statement.answer === "boolean") &&
    evidence.answers === "verified");
}

function expectedAnswers(module, item) {
  if (module === "lesenTeil1") return Object.fromEntries(item.answers.map((answer, index) => [String(index), answer]));
  if (module === "lesenTeil2") {
    const questions = item.questions || item.variants?.[0]?.fragen || [];
    return Object.fromEntries(questions.map((question, index) => [String(index), question.answer ?? question.correct]));
  }
  if (module === "lesenTeil3") return Object.fromEntries(item.situations.map((entry, index) => [String(index), entry.answer]));
  if (module.startsWith("sprachbausteine")) {
    const visibleGaps = new Set(Array.from(String(item.briefText ?? "").matchAll(/\[(\d+)b?\]/g), (match) => match[1]));
    const entries = gapItems(item).flatMap((entry, index) => visibleGaps.has(String(entry.id)) ? [[String(index), entry.answer]] : []);
    return entries.length ? Object.fromEntries(entries) : null;
  }
  if (module.startsWith("hoeren") && item.items?.every((entry) => typeof entry.answer === "boolean")) return Object.fromEntries(item.items.map((entry, index) => [String(index), String(entry.answer)]));
  return null;
}

function levelStats(level, data, state) {
  const keys = Object.entries(data.modules).filter(([module]) => PUBLIC_MODULES.has(module))
    .flatMap(([module, items]) => items.map((item) => exerciseKey(level, module, item)));
  const completed = keys.filter((key) => state.completed[key]).length;
  return { total: keys.length, completed, percent: keys.length ? Math.round((completed / keys.length) * 100) : 0 };
}

function exerciseKey(level, module, item) {
  return `${level}:${module}:${item.key ?? item.id}`;
}

function exerciseTitle(item) {
  return item.title || item.titel || item.name || item.thema || "Übung";
}

function exerciseSubtitle(module, item) {
  if (module === "schreiben") return `${item.punkte?.length || 0} نقاط للمعالجة`;
  if (module === "sprechen") return escapeHtml(item.thema || "Mündliche Prüfung");
  if (item.items) return `${item.items.length} Aufgaben`;
  if (item.texte) return `${item.texte.length} Texte · ${item.headings.length} Überschriften`;
  if (item.situations) return `${item.situations.length} Situationen`;
  if (item.aussagen) return `${item.aussagen.length} Aussagen`;
  return MODULE_LABELS[module];
}

function matchesAnswer(value, expected) {
  const choices = Array.isArray(expected) ? expected : [expected];
  return value != null && choices.some((choice) => String(value) === String(choice));
}

function scorableAnswers(module, item, inSimulation) {
  const expected = expectedAnswers(module, item);
  if (!expected) return null;
  const entries = Object.entries(expected).filter(([position]) =>
    !item.answerIntegrityFlags?.[position] &&
    !(inSimulation && item.answerIntegrityResolutions?.[position]?.accepted.length > 1));
  return entries.length ? Object.fromEntries(entries) : null;
}

function hasSimulationQuestions(module, item) {
  if (!item.answerIntegrityFlags && !item.answerIntegrityResolutions) return true;
  return scorableAnswers(module, item, true) !== null;
}

function questionFeedback(result, position) {
  if (!result || !Object.hasOwn(result, "expected") || Object.hasOwn(result.expected || {}, position)) return result;
  return null;
}

function feedbackClass(result, answer, expected) {
  if (!result || answer == null) return "";
  return matchesAnswer(answer, expected) ? "is-correct" : "is-wrong";
}

function areaForModule(module) {
  return Object.entries(AREA_META).find(([, area]) => area.modules.includes(module))?.[0] || "lesen";
}

function isSimulationExercise(route, session) {
  if (!route?.module || route.exercise == null || !session?.plan) return false;
  return session.plan.some((step) => step.module === route.module && String(step.index) === String(route.exercise));
}

function formatRemaining(session) {
  if (session.finishedAt) return "مكتمل";
  const referenceTime = session.pausedAt || Date.now();
  const elapsed = Math.floor((referenceTime - session.startedAt) / 1000);
  const remaining = Math.max(0, session.durationSeconds - elapsed);
  if (remaining === 0) return "انتهى الوقت";
  const hours = Math.floor(remaining / 3600);
  const minutes = Math.floor((remaining % 3600) / 60);
  const seconds = remaining % 60;
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
}

function loadingMarkup() {
  return `<div class="telc-loading"><span></span><p>جارٍ تجهيز استوديو الامتحان…</p></div>`;
}

function inlineRichText(value) {
  return escapeHtml(value ?? "").replace(/\*\*(.+?)\*\*/g, '<strong class="telc-source-highlight">$1</strong>');
}

function formatRichText(value) {
  return String(value ?? "").split(/\n{2,}/).map((paragraph) => `<p>${inlineRichText(paragraph).replace(/\n/g, "<br>")}</p>`).join("");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/`/g, "&#96;");
}

function buildPassageTextModel(passage) {
  let text = "";
  let paragraphCount = 0;
  const segments = [];

  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const start = text.length;
      text += node.nodeValue;
      segments.push({ node, start, end: text.length });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.tagName === "P") {
      if (paragraphCount > 0 && text && !text.endsWith("\n\n")) text += "\n\n";
      paragraphCount += 1;
    } else if (node.tagName === "BR") {
      if (!text.endsWith("\n")) text += "\n";
      return;
    }
    node.childNodes.forEach(visit);
  }

  passage.childNodes.forEach(visit);
  return { text, segments };
}

function passageOffsetAt(model, container, offset) {
  const segment = model.segments.find((part) => part.node === container);
  if (segment) return segment.start + Math.max(0, Math.min(offset, segment.end - segment.start));

  const point = document.createRange();
  point.setStart(container, offset);
  point.collapse(true);
  let previousEnd = 0;
  for (const part of model.segments) {
    const start = document.createRange();
    start.setStart(part.node, 0);
    start.collapse(true);
    if (point.compareBoundaryPoints(Range.START_TO_START, start) <= 0) return part.start;
    const end = document.createRange();
    end.setStart(part.node, part.end - part.start);
    end.collapse(true);
    if (point.compareBoundaryPoints(Range.START_TO_START, end) <= 0) return part.end;
    previousEnd = part.end;
  }
  return previousEnd;
}

function createVocabularyId() {
  return globalThis.crypto?.randomUUID?.() || `vocab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
