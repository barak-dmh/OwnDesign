import { api, requireSession, signOut } from "../api.js";
import { t } from "../i18n.js";
import { KEYS, load, save } from "../store.js";
import { $, formatDate, h, run, toast } from "../ui.js";

const TYPE_LABEL = { existing: t("common.existingHome"), new_build: t("common.newBuild") };

run(async () => {
  await requireSession();
  $("#sign-out").addEventListener("click", signOut);
  $("#draft-notice").hidden = !load(KEYS.draft);

  const [me, projects] = await Promise.all([api("/v1/me"), api("/v1/projects")]);
  $("#studio-link").hidden = me.memberships.length === 0;
  $("#empty").hidden = projects.length > 0;
  $("#projects").replaceChildren(
    ...projects.map((project) =>
      h(
        "tr",
        {},
        h("td", { dir: "auto" }, project.name),
        h("td", { dir: "auto" }, project.studio?.name ?? ""),
        h("td", {}, TYPE_LABEL[project.property_type]),
        h("td", {}, formatDate(project.created_at)),
        h(
          "td",
          {},
          h(
            "div",
            { class: "project-links" },
            h("a", { class: "button", href: `editor.html?project=${project.id}`, "aria-label": t("projects.openPlanOf", { name: project.name }) }, t("common.open")),
            h("a", { class: "button", href: `design.html?project=${project.id}`, "aria-label": t("projects.briefOf", { name: project.name }) }, t("common.briefMaterialsLower")),
            h("a", { class: "button", href: `consultant.html?project=${project.id}`, "aria-label": t("projects.consultantFor", { name: project.name }) }, t("projects.consultantShort")),
          ),
        ),
      ),
    ),
  );

  $("#new-project").addEventListener("click", () => {
    // A returning client keeps working with the studio of their latest project.
    const latest = projects[0];
    if (!load(KEYS.studio) && latest) save(KEYS.studio, { id: latest.studio_id, ...latest.studio });
    if (!load(KEYS.studio)) return toast(t("projects.needStudioLink"), "error");
    location.assign("wizard.html");
  });
});
