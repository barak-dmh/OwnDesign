// The "Element Inspector": numeric editing of the selected element, the plan summary and the version list.
// It is rebuilt only when the selection (or version list) changes; otherwise values are refreshed in place,
// so tabbing between fields never loses focus.
import { FURNITURE_BY_TYPE, REVIEW_NOTE, ROOM_TYPES } from "../catalog.js";
import { formatArea, t } from "../i18n.js";
import * as P from "../plan.js";
import { formatDate, h } from "../ui.js";

const ROLE_LABEL = { designer: "common.roleDesigner", client: "common.roleClient", owner: "common.roleOwner" };
const roleLabel = (role) => (ROLE_LABEL[role] ? t(ROLE_LABEL[role]) : role ?? "");

const number = (label, unit, read, write, { min = 1, max = 3000, step = 1 } = {}) => ({ label, unit, read, write, min, max, step });
const choice = (label, options, read, write) => ({ label, options, read, write });
const text = (label, read, write) => ({ label, read, write, text: true });
const set = (kind, key) => (plan, id, value) => P.patch(plan, kind, id, { [key]: value });

const SPEC = {
  walls: {
    title: (wall) => t(wall.kind === "exterior" ? "panel.exteriorWall" : "panel.partitionWall"),
    review: () => true,
    fields: [
      number(t("panel.length"), t("unit.m"), (wall) => P.metres(P.wallLength(wall)), (plan, id, m) => P.setWallLength(plan, id, m * 100), { min: 0.1, max: 100, step: 0.1 }),
      number(t("panel.thickness"), t("unit.cm"), (wall) => wall.thickness, set("walls", "thickness"), { max: 100 }),
      choice(t("panel.type"), [["exterior", t("panel.exterior")], ["partition", t("panel.partition")]], (wall) => wall.kind, set("walls", "kind")),
    ],
  },
  openings: {
    title: (opening) => t(opening.type === "door" ? "panel.door" : "panel.window"),
    review: () => true,
    fields: [
      number(t("panel.width"), t("unit.cm"), (opening) => Math.round(opening.width), set("openings", "width"), { min: 30 }),
      number(t("panel.fromWallStart"), t("unit.cm"), (opening) => Math.round(opening.offset), set("openings", "offset"), { min: 0, max: 100_000 }),
      choice(t("panel.type"), [["door", t("panel.door")], ["window", t("panel.window")]], (opening) => opening.type, set("openings", "type")),
    ],
  },
  furniture: {
    title: (item) => FURNITURE_BY_TYPE.get(item.type)?.label ?? item.type,
    review: (item) => Boolean(FURNITURE_BY_TYPE.get(item.type)?.review),
    fields: [
      number(t("panel.widthX"), t("unit.cm"), (item) => Math.round(item.w), set("furniture", "w"), { min: 10 }),
      number(t("panel.depthY"), t("unit.cm"), (item) => Math.round(item.d), set("furniture", "d"), { min: 10 }),
      number(t("panel.rotation"), t("unit.deg"), (item) => Math.round(item.rotation), set("furniture", "rotation"), { min: -360, max: 360, step: 15 }),
    ],
  },
  rooms: {
    title: (room) => room.name,
    review: () => false,
    fields: [
      text(t("panel.name"), (room) => room.name, (plan, id, value) => (value.trim() ? P.patch(plan, "rooms", id, { name: value.trim().slice(0, 80) }) : plan)),
      choice(t("panel.roomType"), ROOM_TYPES, (room) => room.type, set("rooms", "type")),
    ],
  },
};

let built = { key: null, versions: null };
let syncers = [];

function fieldNode(spec, editor) {
  const control = spec.options
    ? h("select", { "aria-label": spec.label }, spec.options.map(([value, label]) => h("option", { value }, label)))
    : h("input", spec.text ? { "aria-label": spec.label, maxLength: 80, dir: "auto" } : { "aria-label": spec.label, type: "number", min: spec.min, max: spec.max, step: spec.step, inputMode: "decimal" });
  control.addEventListener("change", () => {
    const { selection, plan } = editor;
    const value = spec.options || spec.text ? control.value : Number(control.value);
    const usable = typeof value === "string" || (control.value !== "" && Number.isFinite(value));
    if (usable) editor.commit(spec.write(plan, selection.id, typeof value === "string" ? value : Math.min(Math.max(value, spec.min), spec.max)));
    // Show what was actually applied (clamped, or unchanged if the input was not usable), even while focused.
    const item = editor.plan[selection.kind].find((candidate) => candidate.id === selection.id);
    if (item) control.value = spec.read(item);
  });
  syncers.push((item) => {
    if (document.activeElement !== control) control.value = spec.read(item);
  });
  return h("div", { class: "field" }, h("span", {}, spec.label), h("div", { class: "value" }, control, spec.unit && h("span", { class: "unit" }, spec.unit)));
}

function summaryNode() {
  const line = (label) => {
    const value = h("span", { class: "mono" });
    return { value, node: h("div", { class: "row between" }, h("span", { class: "muted" }, label), value) };
  };
  const rows = { rooms: line(t("panel.rooms")), area: line(t("panel.roomArea")), walls: line(t("panel.walls")), openings: line(t("panel.openings")), furniture: line(t("panel.furniture")) };
  syncers.push((_, plan) => {
    rows.rooms.value.textContent = plan.rooms.length;
    rows.area.value.textContent = formatArea(P.planArea(plan));
    rows.walls.value.textContent = plan.walls.length;
    rows.openings.value.textContent = plan.openings.length;
    rows.furniture.value.textContent = plan.furniture.length;
  });
  return [
    h("div", { class: "selection stack" }, h("span", { class: "label" }, t("panel.planSummary")), Object.values(rows).map((row) => row.node)),
    h("p", { class: "muted small" }, t("panel.hint")),
  ];
}

function versionsNode(versions, onLoad) {
  if (!versions) return null;
  return h("div", { class: "stack" },
    h("div", { class: "row between" }, h("span", { class: "label" }, t("panel.versions")), h("span", { class: "code" }, t("panel.savedCount", { count: versions.length }))),
    versions.length === 0 && h("p", { class: "muted small" }, t("panel.nothingSaved")),
    versions.map((version) =>
      h("button", { type: "button", class: "version", title: t("panel.loadVersion"), onclick: () => onLoad(version) },
        h("span", { class: `chip ${version.author_role === "designer" ? "accent" : "ok"}` }, t("studio.versionRole", { n: version.version_no, role: roleLabel(version.author_role) })),
        h("span", { dir: "auto" }, version.label || t("panel.untitled")),
        h("span", { class: "code when" }, formatDate(version.created_at)),
      ),
    ),
  );
}

export function renderInspector(root, editor, { versions, onLoadVersion }) {
  const { selection, plan } = editor;
  const item = selection ? plan[selection.kind].find((candidate) => candidate.id === selection.id) : null;
  const key = item ? `${selection.kind}:${selection.id}` : "none";
  if (key !== built.key || versions !== built.versions) {
    built = { key, versions };
    syncers = [];
    const spec = item && SPEC[selection.kind];
    const title = h("div", { class: "name", dir: "auto" });
    if (spec) syncers.push((current) => (title.textContent = spec.title(current)));
    root.replaceChildren(
      ...[
        h("div", {}, h("h2", {}, t("panel.title")), h("div", { class: "code" }, item ? `${t(`panel.kind.${selection.kind}`)} · ${selection.id}` : t("panel.nothing"))),
        spec
          ? [
              h("div", { class: "selection" }, h("span", { class: "label" }, t("panel.activeSelection")), title),
              h("div", { class: "stack" }, h("span", { class: "label" }, t("panel.dimensions")), h("div", { class: "fields" }, spec.fields.map((field) => fieldNode(field, editor)))),
              spec.review(item) && h("p", { class: "note" }, REVIEW_NOTE),
            ]
          : summaryNode(),
        versionsNode(versions, onLoadVersion),
      ].flat().filter(Boolean),
    );
  }
  for (const sync of syncers) sync(item, plan);
}
