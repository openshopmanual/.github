/**
 * Runs the Pulumi program against Pulumi's mock runtime: no GitHub or Pulumi Cloud access.
 * Checks that org.yaml turns into the resources and settings we expect.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.PULUMI_CONFIG = JSON.stringify({ "github:owner": "openshopmanual" });

type Made = { type: string; name: string; inputs: Record<string, any> };
const made: Made[] = [];

test("org.yaml becomes the expected resources", async () => {
  const pulumi = await import("@pulumi/pulumi");
  await pulumi.runtime.setMocks(
    {
      newResource: (a) => {
        made.push({ type: a.type, name: a.name, inputs: a.inputs });
        const keys = a.type === "tls:index/privateKey:PrivateKey" ? { publicKeyOpenssh: "ssh-ed25519 AAAAtest", privateKeyOpenssh: "-----BEGIN OPENSSH PRIVATE KEY-----test" } : {};
        return { id: `${a.name}-id`, state: { ...a.inputs, ...keys, name: a.inputs.name ?? a.name, environment: a.inputs.environment, url: "https://github.com/orgs/openshopmanual/projects/1" } };
      },
      call: (a) => a.inputs,
    },
    "openshopmanual-github",
    "test",
    false,
  );
  await import("./index.js");
  // Let the program's outputs resolve and every resource register.
  await new Promise((r) => setTimeout(r, 200));

  const of = (type: string) => made.filter((m) => m.type === type);
  const one = (type: string, name: string) => {
    const m = made.find((x) => x.type === type && x.name === name);
    assert.ok(m, `no ${type} named ${name}; have: ${made.map((x) => x.name).join(", ")}`);
    return m.inputs;
  };

  assert.deepEqual(of("github:index/repository:Repository").map((m) => m.name).sort(), ["repo:.github", "repo:cardata", "repo:infra-state"]);

  const cardata = one("github:index/repository:Repository", "repo:cardata");
  assert.equal(cardata.visibility, "public");
  assert.equal(cardata.hasWiki, true, "cardata has a wiki for the technical docs");
  assert.equal(cardata.archiveOnDestroy, true);
  assert.equal(cardata.pages, undefined, "Pages is its own resource now");
  const dotgithub = one("github:index/repository:Repository", "repo:.github");
  assert.equal(dotgithub.hasWiki, false);
  assert.equal(dotgithub.hasProjects, false);

  assert.equal(cardata.hasProjects, true, "cardata shows the organization's boards");

  const state = one("github:index/repository:Repository", "repo:infra-state");
  assert.equal(state.visibility, "private");
  assert.equal(state.hasIssues, false);
  assert.ok(!made.some((m) => m.name === "labels:infra-state"), "no labels where there are no issues");
  const stateRules = one("github:index/repositoryRuleset:RepositoryRuleset", "ruleset:infra-state:main").rules;
  assert.equal(stateRules.nonFastForward, true);
  assert.equal(stateRules.deletion, true);
  assert.equal(stateRules.pullRequest, undefined, "the workflow pushes state directly");
  assert.equal(stateRules.requiredStatusChecks, undefined);

  for (const repo of [".github", "infra-state"]) {
    const tags = one("github:index/repositoryRuleset:RepositoryRuleset", `ruleset:${repo}:tags`);
    assert.equal(tags.target, "tag");
    assert.deepEqual(tags.conditions.refName.includes, ["refs/tags/apply-*", "refs/tags/import-*"]);
    assert.deepEqual(tags.rules, { deletion: true, update: true, nonFastForward: true }, "apply tags can't be moved or deleted");
  }
  assert.ok(!made.some((m) => m.name === "ruleset:cardata:tags"));

  const deployKey = one("github:index/repositoryDeployKey:RepositoryDeployKey", "state-deploy-key");
  assert.equal(deployKey.repository, "infra-state");
  assert.equal(deployKey.readOnly, true, "never a key that can write: PR previews can read the state it would live in");
  assert.equal(deployKey.key, "ssh-ed25519 AAAAtest");
  const secret = one("github:index/actionsSecret:ActionsSecret", "state-read-key-secret");
  assert.equal(secret.repository, ".github");
  assert.equal(secret.secretName, "STATE_READ_KEY");
  // Pulumi passes secrets wrapped in a marker object: the key must stay secret in the state.
  const SECRET_SIG = "1b47061264138c4ac30d75fd1eb44270";
  assert.equal(secret.value?.["4dabf18193072939515e22adb298388d"], SECRET_SIG, "the private key is a secret");
  assert.match(String(secret.value.value), /OPENSSH PRIVATE KEY/);

  const project = made.find((m) => m.name === "project:new-vehicles");
  assert.ok(project, "New vehicles board");
  assert.equal(project.inputs.title, "New vehicles");
  assert.equal(project.inputs.public, true);
  assert.deepEqual(project.inputs.repositories, ["cardata"]);
  assert.deepEqual(project.inputs.status.map((o: { name: string }) => o.name), ["Requested", "Gathering sources", "Drafting", "In review", "Published"]);
  assert.match(project.inputs.readme, /sub-issue/);
  assert.ok(String(project.inputs.__provider).length > 1000, "the dynamic provider's code serializes");

  assert.equal(one("github:index/repositoryPages:RepositoryPages", "pages:cardata").buildType, "workflow");
  assert.equal(of("github:index/repositoryPages:RepositoryPages").length, 1);

  const labels = one("github:index/issueLabels:IssueLabels", "labels:cardata").labels as { name: string; color: string }[];
  for (const l of ["dead-link", "needs-info", "import-pr", "bug", "accessibility"]) assert.ok(labels.some((x) => x.name === l), `cardata label ${l}`);
  assert.ok(labels.every((l) => /^[0-9a-f]{6}$/.test(l.color)), "colors are lowercase hex");
  const photo = labels.find((l) => l.name === "photo");
  assert.equal(photo?.color, "5319e7", "a color YAML could read as a number stays a string");

  const ruleset = one("github:index/repositoryRuleset:RepositoryRuleset", "ruleset:cardata:main");
  assert.equal(ruleset.name, "main");
  assert.deepEqual(ruleset.conditions.refName.includes, ["~DEFAULT_BRANCH"]);
  assert.equal(ruleset.rules.pullRequest.requiredApprovingReviewCount, 1);
  assert.deepEqual(ruleset.rules.requiredStatusChecks.requiredChecks, [{ context: "check" }]);
  assert.deepEqual(ruleset.bypassActors.map((b: any) => b.actorType), ["OrganizationAdmin", "RepositoryRole"]);
  one("github:index/repositoryRuleset:RepositoryRuleset", "ruleset:.github:main");

  const env = one("github:index/repositoryEnvironment:RepositoryEnvironment", "env:.github:organization");
  assert.deepEqual(env.deploymentBranchPolicy, { protectedBranches: false, customBranchPolicies: true });
  assert.equal(env.canAdminsBypass, false);
  assert.equal(one("github:index/repositoryEnvironmentDeploymentPolicy:RepositoryEnvironmentDeploymentPolicy", "env-branch:.github:organization:main").branchPattern, "main");

  const orgActions = one("github:index/actionsOrganizationWorkflowPermissions:ActionsOrganizationWorkflowPermissions", "org-actions");
  assert.equal(orgActions.canApprovePullRequestReviews, true);
  assert.equal(orgActions.defaultWorkflowPermissions, "read");
  assert.equal(one("github:index/workflowRepositoryPermissions:WorkflowRepositoryPermissions", "actions:cardata").canApprovePullRequestReviews, true);

  const copilot = made.find((m) => m.name === "copilot-coding-agent");
  assert.ok(copilot, "Copilot coding agent setting");
  assert.equal(copilot.inputs.enabledRepositories, "none");
  assert.ok(String(copilot.inputs.__provider).length > 500, "the dynamic provider's code serializes");

  assert.equal(one("github:index/team:Team", "team:maintainers").name, "maintainers");
  assert.deepEqual(one("github:index/teamMembers:TeamMembers", "team-members:maintainers").members, [{ username: "Xander-Rudolph", role: "maintainer" }]);
  assert.equal(one("github:index/teamRepository:TeamRepository", "team-repo:maintainers:cardata").permission, "maintain");
});

test("validate() catches the mistakes that would fail halfway through an apply", async () => {
  const { validate } = await import("./org.js");
  const errors = validate({
    organization: "openshopmanual",
    copilot_coding_agent: "some" as any,
    state_repository: "x",
    projects: {
      a: { title: "Board", repositories: ["nope"], status: [{ name: "Todo", color: "TEAL" as any }, { name: "Todo", color: "GRAY" }] },
      b: { title: "Board" },
    },
    actions: { default_workflow_permissions: "read", can_approve_pull_request_reviews: false },
    teams: { t: { members: [], repositories: { nope: "write" as any } } },
    defaults: {},
    common_labels: [{ name: "bug", color: "d73a4a" }],
    repositories: {
      x: {
        topics: ["Has Spaces"],
        labels: [{ name: "Bug", color: "red" }, { name: "bug", color: "d73a4a" }],
        actions: { default_workflow_permissions: "read", can_approve_pull_request_reviews: true },
        environments: { prod: { branches: [] } },
        protected_tags: ["refs/tags/v*"],
      },
    },
  });
  const want = [
    "copilot_coding_agent",
    'label "bug" is listed twice',
    "six-digit hex",
    'topic "Has Spaces"',
    "environments.prod",
    "needs the organization-wide setting",
    "teams.t: needs at least one member",
    `"nope" isn't in repositories`,
    "permission must be",
    "state repository must be private",
    'protected_tags: "refs/tags/v*"',
    "needs the .github repository",
    "another project is also titled",
    'projects.a.repositories: "nope"',
    "color must be one of",
    '"Todo" is listed twice',
  ];
  for (const w of want) assert.ok(errors.some((e) => e.includes(w)), `expected an error about ${w}; got:\n${errors.join("\n")}`);
});
