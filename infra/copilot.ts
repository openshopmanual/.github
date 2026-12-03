/**
 * Which repositories may use Copilot coding agent. Turning it off also removes the "Agents"
 * tab from the organization's repositories. The GitHub provider has no resource for this,
 * so this is a small dynamic resource over the REST API:
 * https://docs.github.com/rest/copilot/copilot-coding-agent-management (public preview).
 *
 * The token comes from GITHUB_TOKEN, like the provider's. A GitHub App needs the
 * organization permission "Copilot agent settings" (read for preview, write to apply).
 * Deleting the resource leaves the setting as it is.
 */
import * as pulumi from "@pulumi/pulumi";

export type CodingAgentAccess = "none" | "all";

type State = { organization: string; enabledRepositories: CodingAgentAccess };

// Everything the provider calls must be inside these functions: Pulumi serializes them.
const provider: pulumi.dynamic.ResourceProvider = {
  async create(inputs: State) {
    await setAccess(inputs);
    return { id: inputs.organization, outs: inputs };
  },
  async read(id: string, props: State) {
    return { id, props: { ...props, organization: id, enabledRepositories: await getAccess(id) } };
  },
  async diff(_id: string, olds: State, news: State) {
    const replaces = olds.organization !== news.organization ? ["organization"] : [];
    return { changes: replaces.length > 0 || olds.enabledRepositories !== news.enabledRepositories, replaces };
  },
  async update(_id: string, _olds: State, news: State) {
    await setAccess(news);
    return { outs: news };
  },
  async delete() {},
};

async function request(method: "GET" | "PUT", org: string, body?: unknown): Promise<Response> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is not set.");
  const res = await fetch(`https://api.github.com/orgs/${org}/copilot/coding-agent/permissions`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "openshopmanual-infra",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} Copilot coding agent permissions for ${org}: ${res.status} ${await res.text()}`);
  return res;
}

async function getAccess(org: string): Promise<CodingAgentAccess> {
  const json = (await (await request("GET", org)).json()) as { enabled_repositories: CodingAgentAccess };
  return json.enabled_repositories;
}

async function setAccess(s: State): Promise<void> {
  await request("PUT", s.organization, { enabled_repositories: s.enabledRepositories });
}

export class CopilotCodingAgentAccess extends pulumi.dynamic.Resource {
  declare readonly enabledRepositories: pulumi.Output<CodingAgentAccess>;
  constructor(name: string, args: { organization: pulumi.Input<string>; enabledRepositories: pulumi.Input<CodingAgentAccess> }, opts?: pulumi.CustomResourceOptions) {
    super(provider, name, args, opts);
  }
}
