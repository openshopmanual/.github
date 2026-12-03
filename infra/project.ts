/**
 * An organization project (Projects, the boards), managed through GitHub's GraphQL API: the
 * GitHub provider only knows the retired classic projects.
 *
 * Sets the title, short description, readme, visibility, linked repositories, and the options
 * of the built-in Status field (the board's columns). An option that keeps its name keeps its
 * cards; renaming one leaves its cards with no status. Views and the built-in automations
 * aren't in GitHub's API.
 *
 * Creating adopts an open project with the same title, so a board made by hand isn't
 * duplicated. Deleting closes the project instead, keeping its cards and history.
 *
 * The token comes from GITHUB_TOKEN. A GitHub App needs the organization permission
 * "Projects" (read for preview, write to apply).
 */
import * as pulumi from "@pulumi/pulumi";
import type { StatusOption } from "./org";

export type ProjectArgs = {
  organization: string;
  title: string;
  shortDescription: string;
  readme: string;
  public: boolean;
  repositories: string[];
  status: StatusOption[];
};
type Outs = ProjectArgs & { number: number; url: string };

// Everything the provider calls must be in this file: Pulumi serializes these functions.
const provider: pulumi.dynamic.ResourceProvider = {
  async create(inputs: ProjectArgs) {
    const org = await graphql<{ organization: { id: string; projectsV2: { nodes: { id: string; title: string; closed: boolean }[] } } }>(
      `query($login: String!, $title: String!) { organization(login: $login) { id projectsV2(first: 20, query: $title) { nodes { id title closed } } } }`,
      { login: inputs.organization, title: inputs.title },
    );
    let id = org.organization.projectsV2.nodes.find((p) => p.title === inputs.title && !p.closed)?.id;
    if (!id) {
      const made = await graphql<{ createProjectV2: { projectV2: { id: string } } }>(
        `mutation($owner: ID!, $title: String!) { createProjectV2(input: { ownerId: $owner, title: $title }) { projectV2 { id } } }`,
        { owner: org.organization.id, title: inputs.title },
      );
      id = made.createProjectV2.projectV2.id;
    }
    return { id, outs: await apply(id, inputs) };
  },
  async read(id: string, props: Outs) {
    const live = await fetchProject(id);
    if (!live || live.closed) return { id: "", props: {} }; // gone: Pulumi will create it again
    return {
      id,
      props: {
        ...props,
        title: live.title,
        shortDescription: live.shortDescription ?? "",
        readme: live.readme ?? "",
        public: live.public,
        repositories: live.repositories.nodes.map((r) => r.name).sort(),
        status: live.field?.options.map((o) => ({ name: o.name, color: o.color, description: o.description ?? "" })) ?? [],
        number: live.number,
        url: live.url,
      },
    };
  },
  async diff(_id: string, olds: Outs, news: ProjectArgs) {
    const keys = ["title", "shortDescription", "readme", "public", "repositories", "status"] as const;
    const norm = (k: (typeof keys)[number], v: unknown) =>
      JSON.stringify(k === "repositories" ? [...((v as string[]) ?? [])].sort() : k === "status" ? ((v as StatusOption[]) ?? []).map((o) => ({ name: o.name, color: o.color, description: o.description ?? "" })) : (v ?? ""));
    const changed = keys.filter((k) => norm(k, olds[k]) !== norm(k, news[k]));
    const replaces = olds.organization !== news.organization ? ["organization"] : [];
    return { changes: changed.length > 0 || replaces.length > 0, replaces, stables: ["number", "url"] };
  },
  async update(id: string, _olds: Outs, news: ProjectArgs) {
    return { outs: await apply(id, news) };
  },
  async delete(id: string) {
    await graphql(`mutation($id: ID!) { updateProjectV2(input: { projectId: $id, closed: true }) { projectV2 { id } } }`, { id });
  },
};

type LiveProject = {
  title: string;
  shortDescription: string | null;
  readme: string | null;
  public: boolean;
  closed: boolean;
  number: number;
  url: string;
  repositories: { nodes: { id: string; name: string }[] };
  field: { id: string; options: { id: string; name: string; color: StatusOption["color"]; description: string | null }[] } | null;
};

async function fetchProject(id: string): Promise<LiveProject | undefined> {
  const res = await graphql<{ node: LiveProject | null }>(
    `query($id: ID!) { node(id: $id) { ... on ProjectV2 { title shortDescription readme public closed number url
       repositories(first: 100) { nodes { id name } }
       field(name: "Status") { ... on ProjectV2SingleSelectField { id options { id name color description } } } } } }`,
    { id },
  );
  return res.node ?? undefined;
}

async function apply(id: string, want: ProjectArgs): Promise<Outs> {
  await graphql(
    `mutation($id: ID!, $title: String!, $desc: String!, $readme: String!, $public: Boolean!) {
       updateProjectV2(input: { projectId: $id, title: $title, shortDescription: $desc, readme: $readme, public: $public, closed: false }) { projectV2 { id } } }`,
    { id, title: want.title, desc: want.shortDescription, readme: want.readme, public: want.public },
  );
  let live = await fetchProject(id);
  if (!live) throw new Error(`Project ${id} disappeared while it was being updated.`);

  const linked = new Map(live.repositories.nodes.map((r) => [r.name, r.id]));
  for (const name of want.repositories) {
    if (linked.has(name)) continue;
    const repo = await graphql<{ repository: { id: string } }>(`query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { id } }`, { owner: want.organization, name });
    await graphql(`mutation($p: ID!, $r: ID!) { linkProjectV2ToRepository(input: { projectId: $p, repositoryId: $r }) { repository { id } } }`, { p: id, r: repo.repository.id });
  }
  for (const [name, repoId] of linked) {
    if (!want.repositories.includes(name)) await graphql(`mutation($p: ID!, $r: ID!) { unlinkProjectV2FromRepository(input: { projectId: $p, repositoryId: $r }) { repository { id } } }`, { p: id, r: repoId });
  }

  if (want.status.length && live.field) {
    const same = JSON.stringify(live.field.options.map((o) => [o.name, o.color, o.description ?? ""])) === JSON.stringify(want.status.map((o) => [o.name, o.color, o.description ?? ""]));
    if (!same) {
      // An option that keeps its name keeps its id, so its cards stay in that column.
      const byName = new Map(live.field.options.map((o) => [o.name, o.id]));
      const options = want.status.map((o) => ({ ...(byName.has(o.name) ? { id: byName.get(o.name) } : {}), name: o.name, color: o.color, description: o.description ?? "" }));
      await graphql(`mutation($f: ID!, $o: [ProjectV2SingleSelectFieldOptionInput!]!) { updateProjectV2Field(input: { fieldId: $f, singleSelectOptions: $o }) { projectV2Field { ... on ProjectV2SingleSelectField { id } } } }`, {
        f: live.field.id,
        o: options,
      });
    }
  }
  live = (await fetchProject(id))!;
  return { ...want, repositories: [...want.repositories].sort(), number: live.number, url: live.url };
}

async function graphql<T = unknown>(query: string, variables: Record<string, unknown>): Promise<T> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is not set.");
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "User-Agent": "openshopmanual-infra" },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await res.json().catch(() => ({}))) as { data?: T; errors?: { message: string }[] };
  if (!res.ok || json.errors?.length) throw new Error(`GitHub GraphQL: ${res.status} ${json.errors?.map((e) => e.message).join("; ") ?? ""}`);
  return json.data as T;
}

export class OrganizationProject extends pulumi.dynamic.Resource {
  declare readonly number: pulumi.Output<number>;
  declare readonly url: pulumi.Output<string>;
  constructor(name: string, args: { [K in keyof ProjectArgs]: pulumi.Input<ProjectArgs[K]> }, opts?: pulumi.CustomResourceOptions) {
    super(provider, name, { ...args, number: undefined, url: undefined }, opts);
  }
}
