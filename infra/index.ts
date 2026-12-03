/**
 * The openshopmanual GitHub organization, as code. Reads org.yaml and makes GitHub match it:
 * repository settings, Pages, labels, the ruleset on each default branch, deployment
 * environments, Actions workflow permissions, Copilot coding agent access, organization
 * projects, teams, and the deploy key the workflow reads its state with.
 *
 * Not managed here (no API, or none in the provider): the organization's profile and avatar,
 * private vulnerability reporting, "reported content" moderation, restricting wiki edits to
 * collaborators, and secrets. See README.md.
 */
import * as github from "@pulumi/github";
import * as pulumi from "@pulumi/pulumi";
import * as tls from "@pulumi/tls";
import { CopilotCodingAgentAccess } from "./copilot";
import { loadOrg, MAIN_RULESET, names, repoSettings, TAG_RULESET, validate } from "./org";
import { OrganizationProject } from "./project";

const org = loadOrg();
const errors = validate(org);
if (errors.length) throw new Error(`org.yaml:\n- ${errors.join("\n- ")}`);

const owner = new pulumi.Config("github").require("owner");
if (owner !== org.organization) throw new Error(`Stack config github:owner is "${owner}" but org.yaml says "${org.organization}".`);

// Bypass for rulesets: organization owners and repository admins can still push directly.
const ADMINS_BYPASS = [
  { actorId: 1, actorType: "OrganizationAdmin", bypassMode: "always" },
  { actorId: 5, actorType: "RepositoryRole", bypassMode: "always" },
];

const orgActions = org.actions
  ? new github.ActionsOrganizationWorkflowPermissions(names.orgActions, {
      organizationSlug: org.organization,
      defaultWorkflowPermissions: org.actions.default_workflow_permissions,
      canApprovePullRequestReviews: org.actions.can_approve_pull_request_reviews,
    })
  : undefined;

if (org.copilot_coding_agent) {
  new CopilotCodingAgentAccess(names.copilot, { organization: org.organization, enabledRepositories: org.copilot_coding_agent });
}

const repos: Record<string, github.Repository> = {};
for (const name of Object.keys(org.repositories)) {
  const r = repoSettings(org, name);
  const repo = new github.Repository(
    names.repo(name),
    {
      name,
      description: r.description,
      homepageUrl: r.homepage,
      visibility: r.visibility,
      topics: r.topics,
      hasIssues: r.has_issues,
      hasWiki: r.has_wiki,
      hasProjects: r.has_projects,
      hasDiscussions: r.has_discussions,
      deleteBranchOnMerge: r.delete_branch_on_merge,
      vulnerabilityAlerts: r.vulnerability_alerts,
      securityAndAnalysis: r.secret_scanning
        ? { secretScanning: { status: "enabled" }, secretScanningPushProtection: { status: "enabled" } }
        : undefined,
      // Removing a repository from org.yaml archives it on GitHub instead of deleting it.
      archiveOnDestroy: true,
    },
    // Repositories hold everyone's work: Pulumi refuses to delete them at all.
    { protect: true },
  );
  repos[name] = repo;

  if (r.pages === "workflow") {
    new github.RepositoryPages(names.pages(name), { repository: repo.name, buildType: "workflow" });
  }

  for (const [env, e] of Object.entries(r.environments ?? {})) {
    const environment = new github.RepositoryEnvironment(names.environment(name, env), {
      repository: repo.name,
      environment: env,
      // Only the listed branches; admins can't bypass that either.
      deploymentBranchPolicy: { protectedBranches: false, customBranchPolicies: true },
      canAdminsBypass: false,
    });
    for (const branch of e.branches) {
      new github.RepositoryEnvironmentDeploymentPolicy(names.environmentBranch(name, env, branch), {
        repository: repo.name,
        environment: environment.environment,
        branchPattern: branch,
      });
    }
  }

  if (r.has_issues !== false) {
    new github.IssueLabels(names.labels(name), {
      repository: repo.name,
      labels: r.labels.map((l) => ({ name: l.name, color: l.color.toLowerCase(), description: l.description ?? "" })),
    });
  }

  if (r.actions) {
    new github.WorkflowRepositoryPermissions(
      names.actions(name),
      {
        repository: repo.name,
        defaultWorkflowPermissions: r.actions.default_workflow_permissions,
        canApprovePullRequestReviews: r.actions.can_approve_pull_request_reviews,
      },
      { dependsOn: orgActions ? [orgActions] : [] },
    );
  }

  const mb = r.main_branch;
  if (mb) {
    new github.RepositoryRuleset(names.ruleset(name), {
      repository: repo.name,
      name: MAIN_RULESET,
      target: "branch",
      enforcement: "active",
      conditions: { refName: { includes: ["~DEFAULT_BRANCH"], excludes: [] } },
      bypassActors: ADMINS_BYPASS,
      rules: {
        deletion: true,
        nonFastForward: true,
        pullRequest:
          mb.required_approvals === undefined
            ? undefined
            : {
                requiredApprovingReviewCount: mb.required_approvals,
                dismissStaleReviewsOnPush: true,
                requireCodeOwnerReview: false,
                requireLastPushApproval: false,
                requiredReviewThreadResolution: false,
              },
        requiredStatusChecks: mb.required_checks?.length
          ? { strictRequiredStatusChecksPolicy: false, requiredChecks: mb.required_checks.map((context) => ({ context })) }
          : undefined,
      },
    });
  }
}

// The Infrastructure workflow reads its state (the private state repository, mounted at
// infra/state) with this read-only deploy key. Only reading: the PR previews that use it can
// decrypt the state, so no key that can write may live in it. Applies push the state with the
// organization-admin App's token instead.
if (org.state_repository) {
  const key = new tls.PrivateKey(names.stateReadKey, { algorithm: "ED25519" });
  new github.RepositoryDeployKey(names.stateDeployKey, {
    repository: repos[org.state_repository].name,
    title: "Infrastructure workflow in .github (read-only)",
    key: key.publicKeyOpenssh,
    readOnly: true,
  });
  new github.ActionsSecret(names.stateReadKeySecret, {
    repository: repos[".github"].name,
    secretName: "STATE_READ_KEY",
    value: key.privateKeyOpenssh,
  });
}

const projects: Record<string, pulumi.Output<string>> = {};
for (const [key, p] of Object.entries(org.projects)) {
  const project = new OrganizationProject(
    names.project(key),
    {
      organization: org.organization,
      title: p.title,
      shortDescription: p.description ?? "",
      readme: p.readme ?? "",
      public: p.public ?? false,
      repositories: p.repositories ?? [],
      status: p.status ?? [],
    },
    { dependsOn: (p.repositories ?? []).map((r) => repos[r]) },
  );
  projects[key] = project.url;
}

for (const [name, r] of Object.entries(org.repositories)) {
  if (!r.protected_tags?.length) continue;
  // Tags that record what was applied can't be moved or deleted (org owners can still bypass).
  new github.RepositoryRuleset(names.tagRuleset(name), {
    repository: repos[name].name,
    name: TAG_RULESET,
    target: "tag",
    enforcement: "active",
    conditions: { refName: { includes: r.protected_tags.map((t) => `refs/tags/${t}`), excludes: [] } },
    bypassActors: [ADMINS_BYPASS[0]],
    rules: { deletion: true, update: true, nonFastForward: true },
  });
}

for (const [slug, t] of Object.entries(org.teams)) {
  const team = new github.Team(names.team(slug), { name: slug, description: t.description, privacy: "closed" });
  new github.TeamMembers(names.teamMembers(slug), {
    teamId: team.id,
    members: t.members.map((m) => ({ username: m.username, role: m.role })),
  });
  for (const [repo, permission] of Object.entries(t.repositories)) {
    new github.TeamRepository(names.teamRepo(slug, repo), { teamId: team.id, repository: repos[repo].name, permission });
  }
}

export const repositories = Object.fromEntries(Object.entries(repos).map(([n, r]) => [n, r.htmlUrl]));
export const boards = projects;
