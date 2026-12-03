/**
 * Reads and checks org.yaml. Shared by the Pulumi program (index.ts), the import plan for
 * existing resources (import-plan.ts) and CI (validate.ts), so they all agree on names.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { parse } from "yaml";

export type Label = { name: string; color: string; description?: string };
export type WorkflowPermissions = { default_workflow_permissions: "read" | "write"; can_approve_pull_request_reviews: boolean };
/** The ruleset on the default branch: never deleted or force-pushed, plus these if given. */
export type MainBranch = { required_checks?: string[]; required_approvals?: number };
export type StatusOption = { name: string; color: "GRAY" | "BLUE" | "GREEN" | "YELLOW" | "ORANGE" | "RED" | "PINK" | "PURPLE"; description?: string };
export type Project = { title: string; description?: string; readme?: string; public?: boolean; repositories?: string[]; status?: StatusOption[] };
/** A deployment environment, and the branches whose workflows may use it. */
export type Environment = { branches: string[] };
export type Repo = {
  description?: string;
  homepage?: string;
  topics?: string[];
  pages?: "workflow";
  actions?: WorkflowPermissions;
  main_branch?: MainBranch;
  environments?: Record<string, Environment>;
  /** Tag name patterns (like apply-*) that can't be moved or deleted. */
  protected_tags?: string[];
  labels?: Label[];
  visibility?: "public" | "private";
  has_issues?: boolean;
  has_wiki?: boolean;
  has_projects?: boolean;
  has_discussions?: boolean;
  delete_branch_on_merge?: boolean;
  vulnerability_alerts?: boolean;
  secret_scanning?: boolean;
};
export type Team = { description?: string; members: { username: string; role: "member" | "maintainer" }[]; repositories: Record<string, "pull" | "triage" | "push" | "maintain" | "admin"> };
export type Org = {
  organization: string;
  actions?: WorkflowPermissions;
  copilot_coding_agent?: "none" | "all";
  state_repository?: string;
  projects: Record<string, Project>;
  teams: Record<string, Team>;
  defaults: Partial<Repo>;
  common_labels: Label[];
  repositories: Record<string, Repo>;
};

/** Logical names: Pulumi state, the import plan and the program must use the same ones. */
export const names = {
  orgActions: "org-actions",
  copilot: "copilot-coding-agent",
  project: (p: string) => `project:${p}`,
  stateReadKey: "state-read-key",
  stateDeployKey: "state-deploy-key",
  stateReadKeySecret: "state-read-key-secret",
  repo: (r: string) => `repo:${r}`,
  labels: (r: string) => `labels:${r}`,
  actions: (r: string) => `actions:${r}`,
  pages: (r: string) => `pages:${r}`,
  environment: (r: string, e: string) => `env:${r}:${e}`,
  environmentBranch: (r: string, e: string, b: string) => `env-branch:${r}:${e}:${b}`,
  ruleset: (r: string) => `ruleset:${r}:main`,
  tagRuleset: (r: string) => `ruleset:${r}:tags`,
  team: (t: string) => `team:${t}`,
  teamMembers: (t: string) => `team-members:${t}`,
  teamRepo: (t: string, r: string) => `team-repo:${t}:${r}`,
};
/** Names of the rulesets that protect each repository's default branch, and its tags. */
export const MAIN_RULESET = "main";
export const TAG_RULESET = "tags";

export function loadOrg(file = join(__dirname, "org.yaml")): Org {
  const raw = parse(readFileSync(file, "utf8")) as Partial<Org>;
  return {
    organization: raw.organization ?? "",
    actions: raw.actions,
    copilot_coding_agent: raw.copilot_coding_agent,
    state_repository: raw.state_repository,
    projects: raw.projects ?? {},
    teams: raw.teams ?? {},
    defaults: raw.defaults ?? {},
    common_labels: raw.common_labels ?? [],
    repositories: raw.repositories ?? {},
  };
}

/** A repository's settings with the defaults filled in, and its full label list. */
export function repoSettings(org: Org, name: string): Repo & { labels: Label[] } {
  const r = { ...org.defaults, ...org.repositories[name] };
  const labels = new Map<string, Label>();
  for (const l of [...org.common_labels, ...(org.repositories[name].labels ?? [])]) labels.set(l.name.toLowerCase(), l);
  return { ...r, labels: [...labels.values()] };
}

/** Everything that would make GitHub reject the change, or Pulumi fail halfway. */
export function validate(org: Org): string[] {
  const errors: string[] = [];
  if (!/^[a-z0-9-]+$/i.test(org.organization)) errors.push("organization: missing or not a GitHub organization name");
  const repos = Object.keys(org.repositories);
  if (!repos.length) errors.push("repositories: none listed");
  if (org.copilot_coding_agent && !["none", "all"].includes(org.copilot_coding_agent)) errors.push("copilot_coding_agent: none or all");
  const checkLabels = (where: string, labels: Label[]) => {
    const seen = new Set<string>();
    for (const l of labels) {
      if (!l?.name) errors.push(`${where}: a label has no name`);
      else if (seen.has(l.name.toLowerCase())) errors.push(`${where}: label "${l.name}" is listed twice`);
      else seen.add(l.name.toLowerCase());
      if (l && !/^[0-9a-f]{6}$/i.test(String(l.color))) errors.push(`${where}: label "${l?.name}" needs a six-digit hex color (quote colors that look like numbers)`);
      if ((l?.description ?? "").length > 100) errors.push(`${where}: label "${l.name}" has a description over 100 characters`);
    }
  };
  checkLabels("common_labels", org.common_labels);
  for (const name of repos) {
    if (!/^[A-Za-z0-9._-]+$/.test(name)) errors.push(`repositories.${name}: not a valid repository name`);
    const r = repoSettings(org, name);
    // A repository's own label may override a common one with the same name.
    checkLabels(`repositories.${name}.labels`, org.repositories[name].labels ?? []);
    if ((r.description ?? "").length > 350) errors.push(`repositories.${name}: description over 350 characters`);
    for (const t of r.topics ?? []) if (!/^[a-z0-9][a-z0-9-]{0,49}$/.test(t)) errors.push(`repositories.${name}: topic "${t}" must be lowercase letters, digits and hyphens`);
    if (r.pages && r.pages !== "workflow") errors.push(`repositories.${name}.pages: only "workflow" is supported`);
    const approvals = r.main_branch?.required_approvals;
    if (approvals !== undefined && (!Number.isInteger(approvals) || approvals < 0 || approvals > 10))
      errors.push(`repositories.${name}.main_branch.required_approvals: 0–10`);
    for (const t of r.protected_tags ?? []) if (!t || t.startsWith("refs/") || /\s/.test(t)) errors.push(`repositories.${name}.protected_tags: "${t}" should be a tag name pattern like apply-*`);
    for (const [env, e] of Object.entries(r.environments ?? {})) {
      if (!/^[A-Za-z0-9._-]+$/.test(env)) errors.push(`repositories.${name}.environments: "${env}" is not a valid environment name`);
      if (!e?.branches?.length) errors.push(`repositories.${name}.environments.${env}: list the branches that may use it`);
    }
    if (r.actions?.can_approve_pull_request_reviews && !org.actions?.can_approve_pull_request_reviews)
      errors.push(`repositories.${name}.actions: can_approve_pull_request_reviews needs the organization-wide setting on too`);
  }
  if (org.state_repository) {
    const state = org.repositories[org.state_repository];
    if (!state) errors.push(`state_repository: "${org.state_repository}" isn't in repositories`);
    else if (state.visibility !== "private") errors.push(`repositories.${org.state_repository}: the state repository must be private`);
    if (!org.repositories[".github"]) errors.push("state_repository: needs the .github repository, which runs the workflow");
  }
  const COLORS = ["GRAY", "BLUE", "GREEN", "YELLOW", "ORANGE", "RED", "PINK", "PURPLE"];
  const titles = new Set<string>();
  for (const [key, p] of Object.entries(org.projects)) {
    if (!p?.title) errors.push(`projects.${key}: needs a title`);
    else if (titles.has(p.title)) errors.push(`projects.${key}: another project is also titled "${p.title}"`);
    else titles.add(p.title);
    if ((p?.description ?? "").length > 255) errors.push(`projects.${key}.description: over 255 characters`);
    for (const r of p?.repositories ?? []) if (!repos.includes(r)) errors.push(`projects.${key}.repositories: "${r}" isn't in repositories`);
    const names = new Set<string>();
    for (const o of p?.status ?? []) {
      if (!o?.name) errors.push(`projects.${key}.status: an option has no name`);
      else if (names.has(o.name)) errors.push(`projects.${key}.status: "${o.name}" is listed twice`);
      else names.add(o.name);
      if (!COLORS.includes(o?.color)) errors.push(`projects.${key}.status: "${o?.name}" color must be one of ${COLORS.join(", ")}`);
    }
  }
  for (const [t, team] of Object.entries(org.teams)) {
    if (!team.members?.length) errors.push(`teams.${t}: needs at least one member`);
    for (const m of team.members ?? []) if (!["member", "maintainer"].includes(m.role)) errors.push(`teams.${t}: ${m.username} needs role member or maintainer`);
    for (const [r, perm] of Object.entries(team.repositories ?? {})) {
      if (!repos.includes(r)) errors.push(`teams.${t}.repositories: "${r}" isn't in repositories`);
      if (!["pull", "triage", "push", "maintain", "admin"].includes(perm)) errors.push(`teams.${t}.repositories.${r}: permission must be pull, triage, push, maintain or admin`);
    }
  }
  return errors;
}
