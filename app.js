const MENU_SOURCE = "https://www.schoolcafe.com/WCSDNutrition";
const ICONS = {
  ENTREES: "🍽️",
  FRUITS: "🍎",
  VEGETABLES: "🥦",
  GRAINS: "🍚",
  MILK: "🥛",
  OTHER: "🥣"
};
const FOOD_PHOTO_OVERRIDES = {
  "wild mike's personal cheese pizza": "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/ca/2022-02-07_08_50_53_A_DiGiorno_stuffed_cheese_four-cheese_personal_pizza_after_heating_in_the_Franklin_Farm_section_of_Oak_Hill%2C_Fairfax_County%2C_Virginia.jpg/330px-2022-02-07_08_50_53_A_DiGiorno_stuffed_cheese_four-cheese_personal_pizza_after_heating_in_the_Franklin_Farm_section_of_Oak_Hill%2C_Fairfax_County%2C_Virginia.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail"
};
const STUDENT_ENTREES = [
  {
    name: "Hot Dog",
    category: "ENTREES",
    categoryType: "ENTREES",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/d/d1/Hot_Dogs_on_a_Bun.jpg"
  },
  {
    name: "Cheeseburger",
    category: "ENTREES",
    categoryType: "ENTREES",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/4/4d/Cheeseburger.jpg"
  }
];

const state = {
  menu: [],
  yearItems: [],
  upcomingEntrees: [],
  ratings: [],
  selectedDish: null,
  selectedStars: 0,
  activeForm: "inline",
  editingExisting: false,
  voterId: getVoterId()
};

const elements = {
  date: document.querySelector("#today-date"),
  menu: document.querySelector("#today-menu"),
  itemCount: document.querySelector("#item-count"),
  menuStatus: document.querySelector("#menu-status"),
  search: document.querySelector("#dish-search"),
  searchResults: document.querySelector("#search-results"),
  selectedDish: document.querySelector("#selected-dish"),
  starPicker: document.querySelector("#star-picker"),
  ratingCaption: document.querySelector("#rating-caption"),
  suggestion: document.querySelector("#suggestion"),
  charCount: document.querySelector("#char-count"),
  submit: document.querySelector("#submit-rating"),
  submitStatus: document.querySelector("#submit-status"),
  dialog: document.querySelector("#rating-dialog"),
  dialogDish: document.querySelector("#dialog-dish"),
  dialogAverage: document.querySelector("#dialog-average"),
  dialogEdit: document.querySelector("#dialog-edit-review"),
  dialogClose: document.querySelector("#dialog-close"),
  dialogStarPicker: document.querySelector("#dialog-star-picker"),
  dialogRatingCaption: document.querySelector("#dialog-rating-caption"),
  dialogSuggestion: document.querySelector("#dialog-suggestion"),
  dialogCharCount: document.querySelector("#dialog-char-count"),
  dialogSubmit: document.querySelector("#dialog-submit"),
  dialogSubmitStatus: document.querySelector("#dialog-submit-status"),
  entreeLeaderboard: document.querySelector("#entree-leaderboard"),
  sideLeaderboard: document.querySelector("#side-leaderboard"),
  entreeRankingCount: document.querySelector("#entree-ranking-count"),
  sideRankingCount: document.querySelector("#side-ranking-count")
};

const ratingForms = {
  inline: {
    picker: elements.starPicker,
    caption: elements.ratingCaption,
    suggestion: elements.suggestion,
    charCount: elements.charCount,
    submit: elements.submit,
    status: elements.submitStatus
  },
  dialog: {
    picker: elements.dialogStarPicker,
    caption: elements.dialogRatingCaption,
    suggestion: elements.dialogSuggestion,
    charCount: elements.dialogCharCount,
    submit: elements.dialogSubmit,
    status: elements.dialogSubmitStatus
  }
};

function getVoterId() {
  const storageKey = "lunchrank-voter-id";
  let voterId = localStorage.getItem(storageKey);

  if (!voterId) {
    voterId = crypto.randomUUID();
    localStorage.setItem(storageKey, voterId);
  }

  return voterId;
}

function schoolDate() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function formatSchoolDate(date) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    weekday: "long",
    month: "long",
    day: "numeric"
  }).format(new Date(`${date}T12:00:00`));
}

function normalizeDish(name) {
  return name.trim().toLocaleLowerCase();
}

function getRating(name) {
  return state.ratings.find((rating) => normalizeDish(rating.dish) === normalizeDish(name));
}

function hasMyRating(rating) {
  return rating?.myStars !== null && rating?.myStars !== undefined;
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function formatAverage(value) {
  return Number(value).toFixed(1);
}

function makeFoodImage(dish, className, fallbackIcon) {
  const image = makeElement("div", className);
  image.setAttribute("aria-hidden", "true");
  image.append(makeElement("span", "food-fallback", fallbackIcon));

  const photoSource = dish.imageUrl
    || FOOD_PHOTO_OVERRIDES[normalizeDish(dish.name)]
    || (dish.imageId ? `/api/food-image?itemId=${encodeURIComponent(dish.imageId)}` : null);
  if (photoSource) {
    const photo = makeElement("img", "food-photo");
    photo.alt = "";
    photo.loading = "lazy";
    photo.decoding = "async";
    photo.src = photoSource;
    photo.addEventListener("load", () => image.classList.add("has-photo"), { once: true });
    photo.addEventListener("error", () => photo.remove(), { once: true });
    image.append(photo);
  }

  return image;
}

function renderMenu() {
  elements.menu.replaceChildren();
  elements.itemCount.textContent = `${state.menu.length} ${state.menu.length === 1 ? "item" : "items"}`;

  if (state.menu.length === 0) {
    const empty = makeElement("div", "menu-empty");
    const title = makeElement("strong", "", "No lunch is listed for today.");
    const text = makeElement("span", "", "There may be no school or the menu may not have been published yet. Search for a dish to see its rating or submit a review.");
    empty.append(title, text);
    elements.menu.append(empty);
    return;
  }

  for (const dish of state.menu) {
    const card = makeElement("article", "menu-card");
    const image = makeFoodImage(dish, "food-image", ICONS[dish.category] || ICONS.OTHER);

    const copy = makeElement("div", "food-copy");
    const name = makeElement("h3", "food-name", dish.name);
    const category = makeElement("span", "food-category", dish.category);
    copy.append(name, category);

    const rating = getRating(dish.name);
    const score = makeElement("div", "food-rating");
    const scoreValue = makeElement("strong", "", rating ? `${formatAverage(rating.average)} ★` : "—");
    const scoreCount = makeElement("span", "", rating ? `${rating.count} ${rating.count === 1 ? "rating" : "ratings"}` : "No ratings");
    score.append(scoreValue, scoreCount);

    const action = makeElement("button", "menu-action", rating ? "Rate / view" : "Rate this →");
    action.type = "button";
    action.setAttribute("aria-label", `Rate or view ratings for ${dish.name}`);
    action.addEventListener("click", () => openRatingDialog(dish));

    card.append(image, copy, score, action);
    elements.menu.append(card);
  }
}

function dishCategoryType(dish) {
  if (dish.categoryType === "ENTREES" || dish.categoryType === "SIDES") return dish.categoryType;
  return String(dish.category || "").toUpperCase() === "ENTREES" ? "ENTREES" : "SIDES";
}

function isMilkDish(dish) {
  return ["MILK", "DAIRY"].includes(String(dish.category || "").toUpperCase());
}

function isExcludedEntree(dishName) {
  const name = normalizeDish(dishName).replace(/['\u2019]/g, "");
  return name === "diced ham" || name === "cooks choice";
}

function getDishCatalog() {
  const dishes = new Map();
  for (const dish of [
    ...state.yearItems,
    ...state.upcomingEntrees,
    ...state.menu,
    ...STUDENT_ENTREES
  ]) {
    const key = normalizeDish(dish.name);
    if (!dishes.has(key)) dishes.set(key, dish);
  }
  for (const rating of state.ratings) {
    const key = normalizeDish(rating.dish);
    if (!dishes.has(key)) {
      dishes.set(key, {
        name: rating.dish,
        category: rating.category || "OTHER",
        categoryType: rating.categoryType
      });
    }
  }
  return [...dishes.values()];
}

function renderLeaderboardSection(container, countElement, categoryType) {
  container.replaceChildren();
  const catalog = getDishCatalog().filter((dish) =>
    dishCategoryType(dish) === categoryType
      && (categoryType !== "SIDES" || !isMilkDish(dish))
      && (categoryType !== "ENTREES" || !isExcludedEntree(dish.name))
  );
  const entries = catalog.map((dish) => ({ dish, rating: getRating(dish.name) }));
  const includedRatings = new Set(entries.map(({ dish }) => normalizeDish(dish.name)));

  for (const rating of state.ratings) {
    if (includedRatings.has(normalizeDish(rating.dish))) continue;
    if (dishCategoryType(rating) !== categoryType) continue;
    if (categoryType === "SIDES" && isMilkDish(rating)) continue;
    if (categoryType === "ENTREES" && isExcludedEntree(rating.dish)) continue;
    entries.push({
      dish: {
        name: rating.dish,
        category: rating.category || "OTHER",
        categoryType: rating.categoryType
      },
      rating
    });
  }

  entries.sort((first, second) => {
    if (Boolean(first.rating) !== Boolean(second.rating)) return first.rating ? -1 : 1;
    if (first.rating && second.rating) {
      return second.rating.average - first.rating.average
        || second.rating.count - first.rating.count
        || first.dish.name.localeCompare(second.dish.name);
    }
    return first.dish.name.localeCompare(second.dish.name);
  });

  const label = categoryType === "ENTREES" ? "ENTREE" : "SIDE";
  countElement.textContent = `${entries.length} ${label}${entries.length === 1 ? "" : "S"}`;

  if (entries.length === 0) {
    const empty = makeElement("div", "empty-rankings");
    const heading = makeElement("h4", "", categoryType === "ENTREES" ? "No entrees listed yet." : "No sides listed yet.");
    const text = makeElement("p", "", "Try searching for a dish or check back when the menu is available.");
    empty.append(heading, text);
    container.append(empty);
    return;
  }

  entries.forEach(({ dish, rating }, index) => {
    const row = makeElement("article", "rank-row");
    const rank = makeElement("span", "rank-number", String(index + 1).padStart(2, "0"));
    rank.setAttribute("aria-label", `Rank ${index + 1}`);
    const image = makeFoodImage(dish, "rank-image", ICONS[dish.category] || ICONS.OTHER);

    const dishDetails = makeElement("div", "rank-dish");
    const name = makeElement("h4", "rank-dish-name", dish.name);
    const category = makeElement(
      "span",
      "rank-category",
      dish.isUpcoming ? "Upcoming menu item" : (dish.category || "Lunch favorite")
    );
    dishDetails.append(name, category);

    const score = makeElement("div", "rank-score");
    if (rating) {
      score.setAttribute("aria-label", `${formatAverage(rating.average)} out of 5 stars`);
      score.append(makeElement("strong", "", formatAverage(rating.average)), makeElement("span", "", "★"));
    } else {
      score.append(makeElement("strong", "", "—"));
    }

    const votes = makeElement("div", "rank-votes", rating
      ? `${rating.count} ${rating.count === 1 ? "rating" : "ratings"}`
      : "No ratings yet");
    const action = makeElement("button", "rank-action", rating ? "Rate / view" : "Rate this");
    action.type = "button";
    action.addEventListener("click", () => openRatingDialog(dish));
    row.append(rank, image, dishDetails, score, votes, action);

    const suggestions = (rating?.suggestions || []).filter(Boolean).slice(0, 3);
    if (suggestions.length) {
      const details = makeElement("details", "rank-suggestions");
      const summary = makeElement("summary", "", `${suggestions.length} student ${suggestions.length === 1 ? "suggestion" : "suggestions"}`);
      details.append(summary);
      for (const suggestion of suggestions) {
        details.append(makeElement("p", "suggestion-quote", `“${suggestion}”`));
      }
      row.append(details);
    }

    container.append(row);
  });
}

function renderLeaderboard() {
  renderLeaderboardSection(elements.entreeLeaderboard, elements.entreeRankingCount, "ENTREES");
  renderLeaderboardSection(elements.sideLeaderboard, elements.sideRankingCount, "SIDES");
}

function renderSearchResults(query) {
  elements.searchResults.replaceChildren();
  const normalizedQuery = normalizeDish(query);

  if (!normalizedQuery) {
    elements.searchResults.hidden = true;
    elements.search.setAttribute("aria-expanded", "false");
    return;
  }

  const candidates = new Map(getDishCatalog().map((dish) => [normalizeDish(dish.name), dish]));

  const matches = [...candidates.values()]
    .filter((dish) => normalizeDish(dish.name).includes(normalizedQuery))
    .slice(0, 5);

  for (const dish of matches) {
    const button = makeElement("button", "search-result");
    button.type = "button";
    button.setAttribute("role", "option");
    const image = makeFoodImage(dish, "search-image", ICONS[dish.category] || ICONS.OTHER);
    const name = makeElement("span", "", dish.name);
    const rating = getRating(dish.name);
    const meta = makeElement(
      "span",
      "result-meta",
      rating ? `${formatAverage(rating.average)} ★ · ${rating.count}`
        : (dish.isUpcoming ? "Upcoming entree" : (dish.category || "Menu item"))
    );
    button.append(image, name, meta);
    button.addEventListener("click", () => selectDish(dish, "inline"));
    elements.searchResults.append(button);
  }

  if (matches.length === 0) {
    const custom = makeElement("div", "search-result custom-result");
    custom.append(makeElement("span", "", `Rate “${query.trim()}”`));
    for (const categoryType of ["ENTREES", "SIDES"]) {
      const option = makeElement("button", "", categoryType === "ENTREES" ? "As entree" : "As side");
      option.type = "button";
      option.addEventListener("click", () => selectDish({
        name: query.trim(),
        category: categoryType === "ENTREES" ? "ENTREES" : "OTHER",
        categoryType
      }, "inline"));
      custom.append(option);
    }
    elements.searchResults.append(custom);
  }

  elements.searchResults.hidden = false;
  elements.search.setAttribute("aria-expanded", "true");
}

function selectDish(dish, formName = "inline") {
  const form = ratingForms[formName];
  state.selectedDish = dish;
  state.activeForm = formName;
  state.editingExisting = false;
  state.selectedStars = 0;
  form.status.textContent = "";
  form.status.classList.remove("is-error");

  if (formName === "inline") {
    elements.search.value = dish.name;
    elements.searchResults.hidden = true;
    elements.search.setAttribute("aria-expanded", "false");
  }

  form.suggestion.value = "";
  form.charCount.textContent = "0 / 280";
  updateSelectedDishDetails(formName);
}

function updateSelectedDishDetails(formName) {
  const dish = state.selectedDish;
  if (!dish) return;

  const form = ratingForms[formName];
  const rating = getRating(dish.name);
  if (formName === "inline") {
    elements.selectedDish.replaceChildren(makeElement("span", "", dish.name));
    if (rating) {
      elements.selectedDish.append(
        makeElement("span", "selected-average", `Student average: ${formatAverage(rating.average)} ★ · ${rating.count} ${rating.count === 1 ? "rating" : "ratings"}`)
      );
      if (hasMyRating(rating)) {
        elements.selectedDish.append(makeEditReviewButton("inline"));
      }
    }
  } else {
    elements.dialogDish.textContent = dish.name;
    elements.dialogAverage.textContent = rating
      ? `Student average: ${formatAverage(rating.average)} ★ · ${rating.count} ${rating.count === 1 ? "rating" : "ratings"}`
      : "";
    elements.dialogEdit.hidden = !hasMyRating(rating);
  }

  if (hasMyRating(rating)) {
    const hasStartedReview = state.selectedStars > 0 || Boolean(form.suggestion.value.trim());
    if (hasStartedReview) state.editingExisting = true;
    form.submit.querySelector("span").textContent = state.editingExisting
      ? "Update my rating"
      : "Edit your previous review first";
  } else {
    state.editingExisting = false;
    form.submit.querySelector("span").textContent = "Send my rating";
  }
  setStars(state.selectedStars, formName);
}

function makeEditReviewButton(formName) {
  const button = makeElement("button", "edit-review-button", "Edit your previous review");
  button.type = "button";
  button.addEventListener("click", () => startEditingReview(formName));
  return button;
}

function startEditingReview(formName) {
  const rating = state.selectedDish && getRating(state.selectedDish.name);
  if (!hasMyRating(rating)) return;

  const form = ratingForms[formName];
  state.activeForm = formName;
  state.editingExisting = true;
  form.suggestion.value = rating.mySuggestion || "";
  form.charCount.textContent = `${form.suggestion.value.length} / 280`;
  form.submit.querySelector("span").textContent = "Update my rating";
  setStars(rating.myStars, formName);
  form.picker.querySelector(`[data-stars="${rating.myStars}"]`)?.focus();
}

function openRatingDialog(dish) {
  clearRatingForm("inline");
  selectDish(dish, "dialog");
  elements.dialog.showModal();
}

function resetRatingForm(formName) {
  const form = ratingForms[formName];
  form.suggestion.value = "";
  form.charCount.textContent = "0 / 280";
  form.status.textContent = "";
  form.status.classList.remove("is-error");
  form.submit.querySelector("span").textContent = "Send my rating";
  if (formName === "inline") {
    elements.search.value = "";
    elements.searchResults.replaceChildren();
    elements.searchResults.hidden = true;
    elements.search.setAttribute("aria-expanded", "false");
    elements.selectedDish.replaceChildren(
      makeElement("span", "selected-placeholder", "Choose a dish from today’s menu or search for one.")
    );
  } else {
    elements.dialogDish.textContent = "";
    elements.dialogAverage.textContent = "";
    elements.dialogEdit.hidden = true;
  }
}

function clearRatingForm(formName) {
  state.selectedDish = null;
  state.editingExisting = false;
  state.activeForm = formName;
  resetRatingForm(formName);
  setStars(0, formName);
}

function setStars(value, formName = state.activeForm) {
  state.selectedStars = value;
  const form = ratingForms[formName];
  const rating = state.selectedDish && getRating(state.selectedDish.name);
  const locked = hasMyRating(rating) && !state.editingExisting;
  const starButtons = [...form.picker.querySelectorAll(".star-choice")];
  for (const button of starButtons) {
    const stars = Number(button.dataset.stars);
    const selected = stars <= value;
    button.classList.toggle("is-active", selected);
    button.classList.remove("is-preview");
    button.setAttribute("aria-checked", String(stars === value));
    button.tabIndex = stars === (value || 0.5) ? 0 : -1;
    button.disabled = locked;
  }
  const label = value < 1.5 ? "Not for me"
    : value < 2.5 ? "It was okay"
      : value < 3.5 ? "Pretty good"
        : value < 4.5 ? "Really good" : "Loved it";
  form.caption.textContent = value ? `${value} ${value === 1 ? "star" : "stars"} · ${label}` : "Tap a star to rate";
  form.submit.disabled = !state.selectedDish || value === 0 || locked;
}

async function loadRatings() {
  const response = await fetch(`/api/ratings?voterId=${encodeURIComponent(state.voterId)}`);
  if (!response.ok) throw new Error("Could not load student ratings.");
  const data = await response.json();
  state.ratings = Array.isArray(data.ratings) ? data.ratings : [];
}

async function loadMenu() {
  const date = schoolDate();
  elements.date.textContent = formatSchoolDate(date);
  const response = await fetch(`/api/menu?date=${encodeURIComponent(date)}`);
  if (!response.ok) throw new Error("The official menu could not be loaded.");
  const data = await response.json();
  state.menu = Array.isArray(data.items) ? data.items : [];
  state.yearItems = Array.isArray(data.yearItems) ? data.yearItems : [];
  state.upcomingEntrees = Array.isArray(data.upcomingEntrees) ? data.upcomingEntrees : [];
  renderMenu();

  if (data.message) {
    elements.menuStatus.textContent = `${data.message} ${data.yearMenuNote || ""}`.trim();
  } else {
    elements.menuStatus.textContent = `${data.yearMenuNote || "Year rankings use published SchoolCafe menus."} Menu supplied by Waukee Nutrition Services.`;
  }
  renderLeaderboard();
}

async function refreshRatings() {
  try {
    await loadRatings();
    renderMenu();
    renderLeaderboard();
    if (state.selectedDish) updateSelectedDishDetails(state.activeForm);
  } catch (error) {
    elements.submitStatus.textContent = error.message;
    elements.submitStatus.classList.add("is-error");
    elements.entreeLeaderboard.replaceChildren(makeElement("p", "menu-empty", "Student ratings could not be loaded. Please refresh to try again."));
    elements.sideLeaderboard.replaceChildren(makeElement("p", "menu-empty", "Student ratings could not be loaded. Please refresh to try again."));
  }
}

async function submitRating() {
  if (!state.selectedDish || !state.selectedStars) return;

  const formName = state.activeForm;
  const form = ratingForms[formName];
  const dish = state.selectedDish;
  form.submit.disabled = true;
  form.status.textContent = "Saving your review…";
  form.status.classList.remove("is-error");

  try {
    const response = await fetch("/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        voterId: state.voterId,
        dish: dish.name,
        category: dish.category || "OTHER",
        categoryType: dishCategoryType(dish),
        stars: state.selectedStars,
        suggestion: form.suggestion.value.trim()
      })
    });

    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Your rating could not be saved.");

    state.ratings = result.ratings;
    renderMenu();
    renderLeaderboard();
    clearRatingForm(formName);
    if (formName === "dialog" && elements.dialog.open) elements.dialog.close();
    elements.submitStatus.textContent = "Thanks! Your rating is on the leaderboard.";
  } catch (error) {
    form.status.textContent = error.message;
    form.status.classList.add("is-error");
    form.submit.disabled = !state.selectedStars;
  }
}

function initialize() {
  elements.date.textContent = formatSchoolDate(schoolDate());
  setStars(0, "inline");
  setStars(0, "dialog");

  elements.search.addEventListener("input", () => renderSearchResults(elements.search.value));
  elements.search.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      elements.searchResults.hidden = true;
      elements.search.setAttribute("aria-expanded", "false");
    }
    if (event.key === "Enter" && !elements.searchResults.hidden) {
      event.preventDefault();
      elements.searchResults.querySelector("button")?.click();
    }
  });

  document.addEventListener("click", (event) => {
    if (!event.target.closest(".search-wrap")) {
      elements.searchResults.hidden = true;
      elements.search.setAttribute("aria-expanded", "false");
    }
  });

  for (const [formName, form] of Object.entries(ratingForms)) {
    form.picker.addEventListener("click", (event) => {
      const button = event.target.closest(".star-choice");
      if (!button) return;
      state.activeForm = formName;
      setStars(Number(button.dataset.stars), formName);
    });
    form.picker.addEventListener("mouseover", (event) => {
      const button = event.target.closest(".star-choice");
      if (!button) return;
      for (const star of form.picker.querySelectorAll(".star-choice")) {
        star.classList.toggle("is-preview", Number(star.dataset.stars) <= Number(button.dataset.stars));
      }
    });
    form.picker.addEventListener("mouseleave", () => {
      for (const star of form.picker.querySelectorAll(".star-choice")) star.classList.remove("is-preview");
    });
    form.picker.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      state.activeForm = formName;
      const change = ["ArrowRight", "ArrowUp"].includes(event.key) ? 1 : -1;
      const next = Math.min(10, Math.max(1, Math.round((state.selectedStars || 0.5) * 2) + change)) / 2;
      setStars(next, formName);
      form.picker.querySelector(`[data-stars="${next}"]`).focus();
    });
    form.suggestion.addEventListener("input", () => {
      form.charCount.textContent = `${form.suggestion.value.length} / 280`;
    });
    form.submit.addEventListener("click", submitRating);
  }

  elements.dialogEdit.addEventListener("click", () => startEditingReview("dialog"));
  elements.dialogClose.addEventListener("click", () => elements.dialog.close());
  elements.dialog.addEventListener("close", () => {
    if (state.activeForm === "dialog") {
      clearRatingForm("dialog");
      state.activeForm = "inline";
    }
  });

  Promise.all([loadMenu(), refreshRatings()]).catch((error) => {
    elements.menu.replaceChildren();
    const empty = makeElement("div", "menu-empty");
    empty.append(
      makeElement("strong", "", "We couldn’t load the menu."),
      makeElement("span", "", `${error.message} Check the official SchoolCafe menu for today’s offerings.`)
    );
    elements.menu.append(empty);
    elements.itemCount.textContent = "Menu unavailable";
    elements.menuStatus.replaceChildren();
    const source = makeElement("a", "text-link", "Open SchoolCafe menu ↗");
    source.href = MENU_SOURCE;
    source.target = "_blank";
    source.rel = "noreferrer";
    elements.menuStatus.append(source);
  });
}

initialize();
