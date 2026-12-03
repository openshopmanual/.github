/**
 * Lists what in org.yaml already exists on GitHub as a `pulumi import` file, so a new stack
 * adopts those resources instead of trying to create them again. Run once per new stack
 * (the Infrastructure workflow's "import-existing" action does it for you):
 *
 *   GITHUB_TOKEN=… npm run --silent import-plan > import.json
 *   pulumi import --file import.json --yes --generate-code=false --protect=false
 *
 * Importing only records the current state; nothing on GitHub changes until `pulumi up`.
 * Add --skip-org-settings when the token can't read organization settings.
 *
 * Settings that are a single PUT on GitHub (organization and repository Actions permissions,
 * Copilot coding agent) can't be told apart from "not created yet": they are imported when
 * readable, and otherwise `pulumi up` simply sets them. Projects aren't imported: creating one
 * adopts the open project with the same title.
 */
import { loadOrg, MAIN_RULESET, names, TAG_RULESET } from "./org";

type Resource = { type: string; name: string; id: string };
const T = {
  orgActions: "github:index/actionsOrganizationWorkflowPermissions:ActionsOrganizationWorkflowPermissions",
  repo: "github:index/repository:Repository",
  labels: "github:index/issueLabels:IssueLabels",
  actions: "github:index/workflowRepositoryPermissions:WorkflowRepositoryPermissions",
  pages: "github:index/repositoryPages:RepositoryPages",
  environment: "github:index/repositoryEnvironment:RepositoryEnvironment",
  environmentBranch: "github:index/repositoryEnvironmentDeploymentPolicy:RepositoryEnvironmentDeploymentPolicy",
  ruleset: "github:index/repositoryRuleset:RepositoryRuleset",
  team: "github:index/team:Team",
  teamMembers: "github:index/teamMembers:TeamMembers",
  teamRepo: "github:index/teamRepository:TeamRepository",
};

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.error("Set GITHUB_TOKEN to a token that can read the organization's repositories.");
  process.exit(1);
}

async function api<J>(path: string): Promise<J | undefined> {
  const res = await fetch(`https://api.github.com/${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "openshopmanual-infra" },
  });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`GET ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? ({} as J) : ((await res.json()) as J);
}

async function main() {
  const org = loadOrg();
  const o = org.organization;
  const out: Resource[] = [];

  if (org.actions && !process.argv.includes("--skip-org-settings")) {
    if (await api(`orgs/${o}/actions/permissions/workflow`)) out.push({ type: T.orgActions, name: names.orgActions, id: o });
  }
  for (const name of Object.keys(org.repositories)) {
    const live = await api<{ has_pages: boolean }>(`repos/${o}/${name}`);
    if (!live) continue; // new: Pulumi creates it
    const r = org.repositories[name];
    out.push({ type: T.repo, name: names.repo(name), id: name });
    if (r.has_issues ?? org.defaults.has_issues ?? true) out.push({ type: T.labels, name: names.labels(name), id: name });
    if (r.actions) out.push({ type: T.actions, name: names.actions(name), id: name });
    if (r.pages && live.has_pages) out.push({ type: T.pages, name: names.pages(name), id: name });
    for (const [env, e] of Object.entries(r.environments ?? {})) {
      if (!(await api(`repos/${o}/${name}/environments/${env}`))) continue;
      out.push({ type: T.environment, name: names.environment(name, env), id: `${name}:${env}` });
      const policies = await api<{ branch_policies: { id: number; name: string; type?: string }[] }>(`repos/${o}/${name}/environments/${env}/deployment-branch-policies`);
      for (const branch of e.branches) {
        const p = policies?.branch_policies.find((x) => x.name === branch && (x.type ?? "branch") === "branch");
        if (p) out.push({ type: T.environmentBranch, name: names.environmentBranch(name, env, branch), id: `${name}:${env}:${p.id}` });
      }
    }
    if (r.main_branch || r.protected_tags?.length) {
      const rulesets = (await api<{ id: number; name: string }[]>(`repos/${o}/${name}/rulesets`)) ?? [];
      const main = rulesets.find((x) => x.name === MAIN_RULESET);
      if (r.main_branch && main) out.push({ type: T.ruleset, name: names.ruleset(name), id: `${name}:${main.id}` });
      const tags = rulesets.find((x) => x.name === TAG_RULESET);
      if (r.protected_tags?.length && tags) out.push({ type: T.ruleset, name: names.tagRuleset(name), id: `${name}:${tags.id}` });
    }
  }
  for (const [slug, t] of Object.entries(org.teams)) {
    const team = await api<{ id: number }>(`orgs/${o}/teams/${slug}`);
    if (!team) continue;
    out.push({ type: T.team, name: names.team(slug), id: String(team.id) });
    out.push({ type: T.teamMembers, name: names.teamMembers(slug), id: slug });
    for (const repo of Object.keys(t.repositories)) {
      if (await api(`orgs/${o}/teams/${slug}/repos/${o}/${repo}`)) out.push({ type: T.teamRepo, name: names.teamRepo(slug, repo), id: `${team.id}:${repo}` });
    }
  }
  console.log(JSON.stringify({ resources: out }, null, 2));
  console.error(`${out.length} existing resources to import.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
