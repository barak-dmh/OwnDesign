import { formatNumber, t, tn } from "./i18n.js";

// Pure helpers for the studio dashboard: everything shown is derived from what the API returned.

const sameMonth = (iso, now) => {
  const date = new Date(iso);
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
};

export function studioMetrics(projects, invites, now = new Date()) {
  const emails = projects.flatMap((project) => (project.client_email ? [project.client_email.toLowerCase()] : []));
  return {
    projects: projects.length,
    clients: new Set(emails).size,
    pendingInvites: invites.filter((invite) => !invite.accepted_at).length,
    thisMonth: projects.filter((project) => sameMonth(project.created_at, now)).length,
  };
}

const ROLE = { client: "activity.roleClient", designer: "activity.roleDesigner" };
const SENTENCE = {
  "studio.created": () => t("activity.studioCreated"),
  "invite.created": () => t("activity.inviteCreated"),
  "invite.accepted": () => t("activity.inviteAccepted"),
  "project.created": () => t("activity.projectCreated"),
  "plan_version.created": (metadata) =>
    t("activity.versionSaved", { n: metadata.version_no ?? "?", role: t(ROLE[metadata.author_role] ?? "activity.roleMember") }),
  "items.detected": (metadata) =>
    Number.isInteger(metadata.count) ? t("activity.itemsDetectedCount", { count: formatNumber(metadata.count) }) : t("activity.itemsDetected"),
  "items.accepted": (metadata) => (Number.isInteger(metadata.count) ? tn("activity.itemsAccepted", metadata.count) : t("activity.itemsAcceptedUnknown")),
  "items.removed": () => t("activity.itemRemoved"),
};

// One audit row as a sentence, e.g. "Version 2 saved by the designer · Flat A".
export function activityText({ action, metadata, project }) {
  const sentence = SENTENCE[action]?.(metadata ?? {}) ?? action;
  return project?.name ? `${sentence} · ${project.name}` : sentence;
}

export function matchesProject(project, query) {
  const needle = query.trim().toLowerCase();
  return `${project.name} ${project.client_email ?? ""}`.toLowerCase().includes(needle);
}
