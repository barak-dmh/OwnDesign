// Design brief, finishes and moodboard for one saved project (?project=<id>). Everything shown comes from the API.
import { api, requireSession, signOut } from "../api.js";
import * as L from "../design-logic.js";
import * as D from "../detection-logic.js";
import { has, t, tn } from "../i18n.js";
import { $, h, run, showStudio } from "../ui.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const requested = new URLSearchParams(location.search).get("project");
const projectId = UUID.test(requested ?? "") ? requested : null; // anything else (like "..") is not used in an API path
const base = `/v1/projects/${encodeURIComponent(projectId)}`;
const SURFACE_LABEL = { floor: t("design.surface.floor"), walls: t("design.surface.walls"), ceiling: t("design.surface.ceiling"), cabinets: t("design.surface.cabinets") };
const KIND_LABEL = { inspiration: t("design.kindInspiration"), existing_item: t("design.kindOwnedShort") };

// The catalog (styles, materials) and detected items come from the server in English; known ids are shown in the active language.
const styleLabel = (style) => (has(`style.${style.id}.label`) ? t(`style.${style.id}.label`) : style.label);
const styleDescription = (style) => (has(`style.${style.id}.description`) ? t(`style.${style.id}.description`) : style.description);
const materialLabel = (material) => (has(`material.${material.id}`) ? t(`material.${material.id}`) : material.label);
const roomTypeLabel = (type) => (has(`roomType.${type}`) ? t(`roomType.${type}`) : String(type).replaceAll("_", " "));
const detectKey = (itemClass) => `detect.${String(itemClass).replaceAll(" ", "_")}`;
const itemLabel = (item) => (has(detectKey(item.item_class)) ? t(detectKey(item.item_class)) : item.label);
const TABS = ["brief", "finishes", "moodboard"];

const state = {
  catalog: { styles: [], materials: [], surfaces: [] },
  styles: [], // brief: chosen style ids
  colors: [], // brief: chosen hex colours
  rooms: [], // rooms of the latest saved plan
  finishes: {}, // finishKey -> material id
  assets: [],
  board: [],
  owned: [], // items the user accepted from photos
};

const icon = (name) => h("span", { class: "icon", "aria-hidden": "true" }, name);

function setStatus(node, message, kind = "ok") {
  node.textContent = message;
  node.classList.toggle("error", kind === "error");
}

// Runs a save / upload: the button is disabled while busy and the outcome is announced beside it.
async function busy(button, status, work, done) {
  button.disabled = true;
  setStatus(status, t("common.working"));
  try {
    await work();
    setStatus(status, done);
  } catch (error) {
    setStatus(status, error.message || t("common.error.generic"), "error");
  } finally {
    button.disabled = false;
  }
}

const swatch = (color) => {
  const node = h("span", { class: "swatch-dot", "aria-hidden": "true" });
  node.style.backgroundColor = L.swatchColor(color);
  return node;
};

const styleById = (id) => state.catalog.styles.find((style) => style.id === id);
const materialById = (id) => state.catalog.materials.find((material) => material.id === id);
const assetById = (id) => state.assets.find((asset) => asset.id === id);

// ---- tabs -------------------------------------------------------------------------------------------

function showTab(name, focus = false) {
  for (const tab of TABS) {
    const button = $(`#tab-${tab}`);
    const selected = tab === name;
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
    $(`#panel-${tab}`).hidden = !selected;
    if (selected && focus) button.focus();
  }
  history.replaceState(null, "", `#${name}`);
  if (name === "moodboard") refreshImageLinks();
}

// Signed image links expire after 10 minutes, so they are renewed whenever the Moodboard tab is shown.
async function refreshImageLinks() {
  try {
    state.assets = await api(`${base}/assets`);
    renderAssets();
    renderBoard();
  } catch {
    /* the images already on screen stay as they are */
  }
}

function initTabs() {
  for (const tab of TABS) $(`#tab-${tab}`).addEventListener("click", () => showTab(tab));
  $(".tablist").addEventListener("keydown", (event) => {
    const current = TABS.findIndex((tab) => $(`#tab-${tab}`).getAttribute("aria-selected") === "true");
    const forward = document.documentElement.dir === "rtl" ? "ArrowLeft" : "ArrowRight"; // the arrows follow the reading direction
    const back = forward === "ArrowRight" ? "ArrowLeft" : "ArrowRight";
    const next = { [forward]: current + 1, [back]: current - 1, Home: 0, End: TABS.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    showTab(TABS[(next + TABS.length) % TABS.length], true);
  });
  const wanted = location.hash.slice(1);
  showTab(TABS.includes(wanted) ? wanted : "brief");
}

// ---- brief ------------------------------------------------------------------------------------------

function renderBriefStyles() {
  const full = state.styles.length >= L.MAX_STYLES;
  $("#style-count").textContent = `${state.styles.length} / ${L.MAX_STYLES}`;
  $("#style-count").dir = "ltr";
  const focused = document.activeElement?.dataset?.style;
  $("#brief-styles").replaceChildren(
    ...state.catalog.styles.map((style) => {
      const chosen = state.styles.includes(style.id);
      return h(
        "button",
        {
          type: "button",
          class: "style-chip",
          "data-style": style.id,
          "aria-pressed": String(chosen),
          disabled: full && !chosen,
          onclick: () => {
            state.styles = L.toggleStyle(state.styles, style.id);
            renderBriefStyles();
          },
        },
        h("span", {}, styleLabel(style)),
        h("small", {}, styleDescription(style)),
      );
    }),
  );
  if (focused) $(`#brief-styles [data-style="${CSS.escape(focused)}"]`)?.focus();
}

function renderBriefColors() {
  $("#color-count").textContent = `${state.colors.length} / ${L.MAX_COLORS}`;
  $("#color-add").disabled = state.colors.length >= L.MAX_COLORS;
  $("#brief-colors").replaceChildren(
    ...state.colors.map((color) =>
      h(
        "li",
        {},
        swatch(color),
        h("span", { class: "mono", dir: "ltr" }, color),
        h(
          "button",
          {
            type: "button",
            class: "ghost",
            "aria-label": t("design.removeColour", { color }),
            onclick: () => {
              state.colors = state.colors.filter((item) => item !== color);
              renderBriefColors();
              $("#color-pick").focus();
            },
          },
          icon("close"),
        ),
      ),
    ),
  );
}

function fillBrief(brief) {
  const known = new Set(state.catalog.styles.map((style) => style.id));
  state.styles = (brief.styles ?? []).filter((id) => known.has(id));
  state.colors = (brief.colors ?? []).reduce((colors, color) => L.addColor(colors, color), []);
  const form = $("#brief-form").elements; // `.elements`: form.children would be the DOM child list
  form.budget_min.value = brief.budget_min ?? "";
  form.budget_max.value = brief.budget_max ?? "";
  form.currency.value = brief.currency ?? "USD";
  form.adults.value = brief.adults ?? 1;
  form.children.value = brief.children ?? 0;
  form.pets.checked = Boolean(brief.pets);
  for (const key of ["lifestyle", "needs", "constraints", "existing_items"]) form[key].value = brief[key] ?? "";
  renderBriefStyles();
  renderBriefColors();
}

function initBrief() {
  $("#color-add").addEventListener("click", () => {
    const next = L.addColor(state.colors, $("#color-pick").value);
    setStatus($("#brief-status"), next === state.colors ? t("design.colorExists") : "");
    state.colors = next;
    renderBriefColors();
  });
  $("#brief-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget.elements;
    const { payload, error } = L.buildBriefPayload({
      styles: state.styles,
      colors: state.colors,
      budget_min: form.budget_min.value,
      budget_max: form.budget_max.value,
      currency: form.currency.value,
      adults: form.adults.value,
      children: form.children.value,
      pets: form.pets.checked,
      lifestyle: form.lifestyle.value,
      needs: form.needs.value,
      constraints: form.constraints.value,
      existing_items: form.existing_items.value,
    });
    if (error) return setStatus($("#brief-status"), error, "error");
    busy($("#brief-save"), $("#brief-status"), async () => fillBrief((await api(`${base}/brief`, { method: "PUT", body: payload })).brief), t("design.briefSaved"));
  });
}

// ---- finishes ---------------------------------------------------------------------------------------

function surfacePicker(room, surface) {
  const key = L.finishKey(room.id, surface);
  const name = `finish-${key}`;
  const option = (value, label, color) =>
    h(
      "label",
      { class: "swatch" },
      h("input", {
        type: "radio",
        name,
        value,
        checked: (state.finishes[key] ?? "") === value,
        onchange: () => {
          state.finishes = { ...state.finishes, [key]: value };
          setStatus($("#finishes-status"), t("common.unsaved"));
        },
      }),
      color === null ? h("span", { class: "swatch-dot none", "aria-hidden": "true" }) : swatch(color),
      label,
    );
  return h(
    "fieldset",
    { class: "surface" },
    h("legend", {}, SURFACE_LABEL[surface] ?? surface),
    h("div", { class: "swatches" }, option("", t("design.notChosen"), null), L.materialsForSurface(state.catalog.materials, surface).map((material) => option(material.id, materialLabel(material), material.color))),
  );
}

function renderFinishes() {
  const hasRooms = state.rooms.length > 0;
  $("#finishes-empty").hidden = hasRooms;
  $("#finishes-body").hidden = !hasRooms;
  $("#finishes-rooms").replaceChildren(
    ...state.rooms.map((room) =>
      h(
        "section",
        { class: "card room-finishes", "aria-label": t("design.materialsFor", { name: room.name }) },
        h("div", { class: "row between" }, h("h2", { dir: "auto" }, room.name), room.type && h("span", { class: "chip" }, roomTypeLabel(room.type))),
        h("div", { class: "surfaces" }, state.catalog.surfaces.map((surface) => surfacePicker(room, surface))),
      ),
    ),
  );
}

function initFinishes() {
  $("#finishes-save").addEventListener("click", () =>
    busy(
      $("#finishes-save"),
      $("#finishes-status"),
      async () => {
        const selections = L.finishSelections(state.rooms, state.catalog.surfaces, state.catalog.materials, state.finishes);
        state.finishes = L.finishesToMap(await api(`${base}/finishes`, { method: "PUT", body: { selections } }));
      },
      t("design.materialsSaved"),
    ),
  );
}

// ---- moodboard --------------------------------------------------------------------------------------

function boardChanged(message = t("common.unsaved")) {
  renderBoard();
  renderBoardSources();
  renderAssets();
  setStatus($("#board-status"), message);
}

function boardView(item) {
  if (item.kind === "style") {
    const style = styleById(item.ref);
    return { title: style ? styleLabel(style) : item.ref, kind: t("design.board.style"), preview: h("div", { class: "preview" }, icon("style")) };
  }
  if (item.kind === "material") {
    const material = materialById(item.ref);
    const preview = h("div", { class: "preview" });
    preview.style.backgroundColor = L.swatchColor(material?.color);
    return { title: material ? materialLabel(material) : item.ref, kind: t("design.board.material"), preview };
  }
  const asset = assetById(item.ref);
  const url = L.safeImageUrl(item.url || asset?.url);
  const title = asset?.caption || KIND_LABEL[asset?.kind] || t("design.board.image");
  return { title, kind: t("design.board.image"), preview: url ? h("img", { class: "preview", src: url, alt: "", loading: "lazy" }) : h("div", { class: "preview" }, icon("image")) };
}

function renderBoard() {
  $("#board-count").textContent = `${state.board.length} / ${L.MAX_BOARD_ITEMS}`;
  $("#board-empty").hidden = state.board.length > 0;
  $("#board").replaceChildren(
    ...state.board.map((item, index) => {
      const view = boardView(item);
      const noteId = `note-${index}`;
      const move = (delta) => () => {
        state.board = L.moveItem(state.board, index, delta);
        boardChanged(t("design.board.moved", { title: view.title, pos: index + delta + 1, total: state.board.length }));
        // Keep the keyboard on the moved item; at either end the pressed button is disabled, so use the other one.
        const row = $("#board").children[index + delta];
        (row.querySelector(`[data-move="${delta}"]:not(:disabled)`) ?? row.querySelector("[data-move]:not(:disabled)"))?.focus();
      };
      return h(
        "li",
        { class: "board-item" },
        view.preview,
        h(
          "div",
          { class: "board-text" },
          h("div", { class: "row between" }, h("strong", { dir: "auto" }, view.title), h("span", { class: "chip" }, view.kind)),
          h("label", { for: noteId, class: "sr-only" }, t("design.board.noteFor", { title: view.title })),
          h("input", {
            id: noteId,
            value: item.note ?? "",
            maxLength: L.MAX_NOTE,
            placeholder: t("design.board.addNote"),
            dir: "auto",
            oninput: (event) => {
              state.board = L.setBoardNote(state.board, item.kind, item.ref, event.target.value);
              setStatus($("#board-status"), t("common.unsaved"));
            },
          }),
        ),
        h(
          "div",
          { class: "board-actions" },
          h("button", { type: "button", "data-move": "-1", disabled: index === 0, "aria-label": t("design.board.moveUp", { title: view.title }), onclick: move(-1) }, icon("arrow_upward")),
          h("button", { type: "button", "data-move": "1", disabled: index === state.board.length - 1, "aria-label": t("design.board.moveDown", { title: view.title }), onclick: move(1) }, icon("arrow_downward")),
          h(
            "button",
            {
              type: "button",
              class: "danger",
              "aria-label": t("design.board.removeFrom", { title: view.title }),
              onclick: () => {
                state.board = L.removeBoardItem(state.board, item.kind, item.ref);
                boardChanged(t("design.board.removedMsg", { title: view.title }));
                $("#board-save").focus();
              },
            },
            icon("close"),
          ),
        ),
      );
    }),
  );
}

function addToBoard(kind, ref, title) {
  const next = L.addBoardItem(state.board, kind, ref);
  if (next === state.board) return setStatus($("#board-status"), t("design.board.full", { max: L.MAX_BOARD_ITEMS }), "error");
  state.board = next;
  boardChanged(t("design.board.added", { title }));
}

function renderBoardSources() {
  const source = (kind, ref, label, lead) =>
    h("button", { type: "button", class: "swatch", disabled: L.onBoard(state.board, kind, ref), "aria-label": t("design.board.addAria", { label }), onclick: () => addToBoard(kind, ref, label) }, lead, label);
  $("#board-styles").replaceChildren(...state.catalog.styles.map((style) => source("style", style.id, styleLabel(style), icon("add"))));
  $("#board-materials").replaceChildren(...state.catalog.materials.map((material) => source("material", material.id, materialLabel(material), swatch(material.color))));
}

function renderAssets() {
  $("#asset-count").textContent = String(state.assets.length);
  $("#assets-empty").hidden = state.assets.length > 0;
  $("#assets").replaceChildren(
    ...state.assets.map((asset) => {
      const name = asset.caption || KIND_LABEL[asset.kind] || t("design.board.image");
      const url = L.safeImageUrl(asset.url);
      const remove = h("button", { type: "button", class: "danger", "aria-label": t("design.asset.delete", { name }) }, icon("delete"));
      remove.addEventListener("click", () => {
        if (!confirm(t("design.asset.confirm", { name }))) return;
        busy(
          remove,
          $("#upload-status"),
          async () => {
            await api(`${base}/assets/${encodeURIComponent(asset.id)}`, { method: "DELETE" });
            state.assets = state.assets.filter((item) => item.id !== asset.id);
            state.board = L.removeBoardItem(state.board, "asset", asset.id);
            renderAssets();
            renderBoard();
            $("#upload-file").focus();
          },
          t("design.asset.deleted"),
        );
      });
      return h(
        "li",
        { class: "asset" },
        url ? h("img", { src: url, alt: name, loading: "lazy" }) : h("div", { class: "preview" }, icon("image")),
        h("span", { class: "chip" }, KIND_LABEL[asset.kind] ?? asset.kind),
        asset.caption && h("span", { class: "small caption", dir: "auto" }, asset.caption),
        h(
          "div",
          { class: "board-actions" },
          h("button", { type: "button", disabled: L.onBoard(state.board, "asset", asset.id), "aria-label": t("design.asset.addAria", { name }), onclick: () => addToBoard("asset", asset.id, name) }, icon("add"), t("design.asset.boardBtn")),
          asset.kind === "existing_item" && h("button", { type: "button", "aria-label": t("design.asset.detectAria", { name }), onclick: () => openDetect(asset, name) }, icon("center_focus_strong"), t("design.asset.detectBtn")),
          remove,
        ),
      );
    }),
  );
}

// ---- existing-item detection: the server runs the model; nothing is kept until the user chooses ------------------

let detection = { token: null, asset: null, groups: [] }; // token: one per opening, so a late answer for an earlier one is ignored

function openDetect(asset, name) {
  const dialog = $("#detect-dialog");
  const frame = $("#detect-frame");
  const url = L.safeImageUrl(asset.url);
  frame.replaceChildren(url ? h("img", { src: url, alt: name }) : h("div", { class: "preview" }, icon("image")));
  $("#detect-list").replaceChildren();
  $("#detect-choices").hidden = true;
  $("#detect-accept").disabled = true;
  const token = {};
  detection = { token, asset, groups: [] };
  setStatus($("#detect-status"), t("design.detect.looking"));
  dialog.showModal();
  api(`${base}/assets/${encodeURIComponent(asset.id)}/detect`, { method: "POST" })
    .then(({ items }) => detection.token === token && showDetections(items))
    .catch((error) => detection.token === token && setStatus($("#detect-status"), error.message || t("common.error.generic"), "error"));
}

function showDetections(items) {
  for (const item of items) {
    const box = h("div", { class: `detect-box${item.confidence >= D.SURE ? "" : " unsure"}`, "aria-hidden": "true" }, h("span", {}, itemLabel(item)));
    Object.assign(box.style, D.boxStyle(item.box));
    $("#detect-frame").append(box);
  }
  detection.groups = D.groupDetections(items);
  if (detection.groups.length === 0) {
    setStatus($("#detect-status"), t("design.detect.none"));
    return;
  }
  setStatus($("#detect-status"), tn("design.detect.found", detection.groups.length));
  $("#detect-list").replaceChildren(
    ...detection.groups.map((group) => {
      const id = `keep-${group.item_class.replace(/\W/g, "-")}`;
      const tick = h("input", { type: "checkbox", id, checked: group.sure, "data-class": group.item_class, ...(group.sure ? {} : { "aria-describedby": `${id}-unsure` }) });
      const quantity = h("input", { type: "number", min: 1, max: 20, step: 1, value: group.quantity, "aria-label": t("design.detect.howMany", { label: itemLabel(group) }), "data-quantity": group.item_class });
      return h("li", {}, tick, h("label", { for: id, class: "plain" }, itemLabel(group)), quantity, !group.sure && h("span", { class: "chip", id: `${id}-unsure` }, t("design.detect.notSure")));
    }),
  );
  $("#detect-choices").hidden = false;
  syncDetectAccept();
}

function chosenItems() {
  const chosen = new Map();
  for (const tick of $("#detect-list").querySelectorAll("input[type=checkbox]:checked")) {
    const quantity = $("#detect-list").querySelector(`[data-quantity="${CSS.escape(tick.dataset.class)}"]`);
    chosen.set(tick.dataset.class, Number(quantity.value));
  }
  return chosen;
}

function syncDetectAccept() {
  $("#detect-accept").disabled = chosenItems().size === 0;
}

function renderOwned() {
  $("#owned-block").hidden = state.owned.length === 0;
  $("#owned-items").replaceChildren(
    ...state.owned.map((item) => {
      const label = itemLabel(item);
      const name = item.quantity > 1 ? `${label} × ${item.quantity}` : label;
      const remove = h("button", { type: "button", class: "danger", "aria-label": t("design.owned.removeAria", { name }) }, icon("close"));
      remove.addEventListener("click", () =>
        busy(remove, $("#brief-status"), async () => {
          await api(`${base}/owned-items/${encodeURIComponent(item.id)}`, { method: "DELETE" });
          state.owned = state.owned.filter((other) => other.id !== item.id);
          renderOwned();
        }, t("design.owned.removed", { name })),
      );
      return h("li", {}, h("span", { dir: "auto" }, name), remove);
    }),
  );
}

function initDetection() {
  const dialog = $("#detect-dialog");
  $("#detect-cancel").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => (detection = { token: null, asset: null, groups: [] }));
  $("#detect-list").addEventListener("change", syncDetectAccept);
  $("#detect-list").addEventListener("input", syncDetectAccept);
  $("#detect-accept").addEventListener("click", () =>
    busy($("#detect-accept"), $("#detect-status"), async () => {
      const body = D.acceptBody(detection.groups, chosenItems(), detection.asset.id);
      const result = await api(`${base}/owned-items`, { method: "POST", body });
      // The server already saved the line. Add it to the field as it is now, so text typed but not yet saved stays.
      const field = $("#existing-items");
      const line = result.brief.existing_items.split("\n").at(-1);
      field.value = field.value.trim() ? `${field.value.trimEnd()}\n${line}` : line;
      state.owned = [...state.owned, ...result.items];
      renderOwned();
      dialog.close();
      setStatus($("#upload-status"), t("design.detect.added"));
    }, t("design.detect.addedShort")),
  );
}

function initMoodboard() {
  $("#board-save").addEventListener("click", () =>
    busy(
      $("#board-save"),
      $("#board-status"),
      async () => {
        state.board = await api(`${base}/moodboard`, { method: "PUT", body: L.boardPayload(state.board) });
        renderBoard();
        renderBoardSources();
        renderAssets();
      },
      t("design.board.saved"),
    ),
  );
  $("#upload-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const file = form.file.files[0];
    const problem = L.validateImageFile(file);
    if (problem) return setStatus($("#upload-status"), problem, "error");
    const body = new FormData();
    body.append("file", file);
    body.append("kind", form.kind.value);
    body.append("caption", form.caption.value.trim());
    busy(
      $("#upload-send"),
      $("#upload-status"),
      async () => {
        await api(`${base}/assets`, { method: "POST", body });
        form.reset(); // the upload worked; a failed list refresh below must not invite a duplicate upload
        state.assets = await api(`${base}/assets`); // the upload answer has no link; the list carries signed links
        renderAssets();
      },
      t("design.asset.uploaded"),
    );
  });
}

// ---- start ------------------------------------------------------------------------------------------

run(async () => {
  if (!projectId) return location.replace("projects.html");
  await requireSession();
  $("#sign-out").addEventListener("click", signOut);

  const [project, catalog, brief, versions, finishes, assets, board, owned] = await Promise.all([
    api(base),
    api("/v1/catalog"),
    api(`${base}/brief`),
    api(`${base}/versions`),
    api(`${base}/finishes`),
    api(`${base}/assets`),
    api(`${base}/moodboard`),
    api(`${base}/owned-items`).catch(() => []), // the page works without them
  ]);
  state.catalog = catalog;
  state.rooms = versions.length ? (await api(`${base}/versions/latest`)).geometry.rooms : [];
  state.finishes = L.finishesToMap(finishes);
  state.assets = assets;
  state.board = board;
  state.owned = owned;

  const query = `?project=${encodeURIComponent(projectId)}`;
  document.title = t("title.designNamed", { name: project.name });
  $("#project-name").textContent = project.name;
  $("#project-name").dir = "auto";
  $("#crumb-name").textContent = project.name;
  $("#crumb-name").dir = "auto";
  showStudio(project.studio.name);
  $("#nav-projects").href = project.my_role === "designer" ? "studio.html" : "projects.html";
  $("#nav-editor").href = `editor.html${query}`;
  $("#finishes-editor-link").href = `editor.html${query}`;
  $("#nav-design").href = `design.html${query}`;
  $("#nav-consultant").href = `consultant.html${query}`;

  initTabs();
  initBrief();
  initFinishes();
  initMoodboard();
  initDetection();
  fillBrief(brief.brief);
  renderOwned();
  renderFinishes();
  renderBoard();
  renderBoardSources();
  renderAssets();
  $("#design").hidden = false;
});
