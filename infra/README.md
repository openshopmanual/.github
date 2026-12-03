# infra: the organization as code

[Pulumi](https://www.pulumi.com/) makes the openshopmanual GitHub organization match
[`org.yaml`](org.yaml). To change a setting, edit that file in a pull request:

1. **Check** validates `org.yaml`, type-checks and tests the program (no credentials needed).
2. **Preview** comments on the pull request with what would change on GitHub.
3. **Merging** to main applies it, in the `organization` environment.
4. **Every Monday** a drift check fails if someone changed the organization by hand.

All of it is the [Infrastructure workflow](../.github/workflows/infra.yml).

## What it manages

| In `org.yaml` | On GitHub |
| --- | --- |
| `actions` | Organization Actions settings: read-only tokens, Actions may open pull requests (the cardata importer needs this) |
| `copilot_coding_agent` | Copilot coding agent, and with it each repository's Agents tab (off) |
| `teams` | Teams, members, and their access to each repository |
| `defaults`, `repositories` | Description, homepage, topics, visibility, issues / wiki / projects / discussions, delete branch on merge, Dependabot alerts, secret scanning |
| `repositories.*.pages` | GitHub Pages, built by a workflow |
| `repositories.*.main_branch` | The `main` ruleset: no deleting or force-pushing, plus required checks and approvals. Org owners and repository admins can bypass |
| `repositories.*.protected_tags` | The `tags` ruleset: tags like `apply-*` can't be moved or deleted |
| `repositories.*.environments` | Deployment environments, and the branches that may use them |
| `repositories.*.actions` | The repository's Actions token settings |
| `common_labels`, `repositories.*.labels` | Each repository's labels, exactly: labels not listed are deleted |
| `projects` | Organization projects: title, description, readme, visibility, linked repositories, Status columns |
| `state_repository` | The private state repository, and the read-only deploy key the workflow reads it with |

Removing a repository from `org.yaml` archives it; the program refuses to delete repositories.
Removing a project closes it.

### Not managed here

GitHub has no API for these, or the provider doesn't support them. Set them by hand:

- **The organization's avatar and profile.** Upload [`profile/avatar.png`](../profile/avatar.png) in
  Settings → Profile.
- **Reported content** (Settings → Moderation, per repository), so the code of conduct's
  "Report content" route works.
- **Private vulnerability reporting** (cardata's `scripts/setup-github.sh` turns it on).
- **Wiki editing**: cardata's wiki is overwritten from its `docs/` folder, so tick "Restrict
  editing to collaborators only" (cardata → Settings → Features → Wikis).
- **Project views and automations.** For *New vehicles*, open the project → ⋯ → Workflows:
  - **Auto-add to project:** repository cardata, filter `is:issue label:vehicle`.
  - **Item added to project:** set Status to Requested.
  - **Item closed:** set Status to Published.

  Also add a Board view grouped by Status.
- **Which repositories the GitHub Apps are installed on** (see below).

## Where the state lives

Pulumi's state is the private repository
[openshopmanual/infra-state](https://github.com/openshopmanual/infra-state), mounted here at
`infra/state` as a git submodule that follows its `main` branch. It's a DIY backend
(`pulumi login file://…/infra/state`).

- **Reading.** Every job checks it out with `STATE_READ_KEY`, a read-only deploy key that
  Pulumi creates and stores as a secret of this repository. Until the first apply has made it,
  the GitHub App's token is used instead.
- **Writing.** After an import or apply, the job commits the new state with the
  organization-admin App's token. Only the `organization` environment has that token, and
  only main can use the environment. There's deliberately no write deploy key: PR previews
  can decrypt the state, and a key stored there could rewrite it.
- **Tags keep the two in step.** A successful apply tags the commit it applied here and the
  state it produced in infra-state with the same name, like `apply-17` (an import gets
  `import-N`; a re-run adds the attempt, `apply-17.2`). Each tag's message names the other
  commit, and the run's summary links both. A tag ruleset stops anyone but org owners from
  moving or deleting them. A commit on main with no tag hasn't been applied yet: it didn't
  touch `infra/`, its apply failed, or it's still running.
- **Secret values** in the state (the deploy key) are encrypted with `PULUMI_CONFIG_PASSPHRASE`.
- **The submodule's recorded commit** isn't kept up to date. The workflow always uses the
  newest `main`. Locally, use `--remote`.

## Setting it up

1. **Create two GitHub Apps** owned by the organization (Settings → Developer settings →
   GitHub Apps → New). No webhook, no callback URL. Install each on **all repositories** of
   openshopmanual.

   | Permission | Read-only App (previews) | Admin App (applies) |
   | --- | --- | --- |
   | Repository → Administration | Read | Read and write |
   | Repository → Contents | Read | Read and write (pushes the state) |
   | Repository → Environments | Read | Read and write |
   | Repository → Issues (labels) | Read | Read and write |
   | Repository → Pages | Read | Read and write |
   | Repository → Secrets | Read | Read and write |
   | Organization → Administration (Actions settings) | Read | Read and write |
   | Organization → Members (teams) | Read | Read and write |
   | Organization → Projects | Read | Read and write |
   | Organization → Copilot agent settings | Read | Read and write |

2. **Add secrets and variables** in this repository (Settings → Secrets and variables → Actions):

   | Name | Kind | Value |
   | --- | --- | --- |
   | `INFRA_READ_APP_CLIENT_ID` | Variable | The read-only App's client ID |
   | `INFRA_READ_APP_PRIVATE_KEY` | Secret | A private key of the read-only App |
   | `ORG_ADMIN_APP_CLIENT_ID` | Variable | The admin App's client ID |
   | `PULUMI_CONFIG_PASSPHRASE` | Secret | For example `openssl rand -base64 32`. Keep a copy in a password manager: without it, the state's secret values can't be read |

3. **Create the `organization` environment** (Settings → Environments). Set its deployment
   branches to `main`, and add the secret `ORG_ADMIN_APP_PRIVATE_KEY` (a private key of the
   admin App). Pulumi adopts the environment's settings from then on.

4. **Import what already exists.** Go to Actions → Infrastructure → Run workflow, and choose
   `import-existing`. It records the existing repositories, labels, rulesets, Pages and
   environment in the state without changing them.

5. **Preview, then apply.** Open a pull request, or Run workflow → `preview`. The first
   preview is expected to show:
   - wiki and projects turned off on .github, and topics added;
   - the `main` rulesets on .github and infra-state;
   - the maintainers team;
   - Copilot coding agent turned off;
   - the *New vehicles* project;
   - the deploy key and `STATE_READ_KEY`.

   Then merge, or Run workflow → `up`.

## Running it locally

```sh
git submodule update --init --remote infra/state
cd infra
npm ci
npm run validate && npm test             # no credentials needed
export GITHUB_TOKEN=…                     # a token that can read the organization's settings
export PULUMI_CONFIG_PASSPHRASE=…
pulumi login "file://$PWD/state"
pulumi stack select prod
pulumi preview --refresh
```

Leave `pulumi up` to the workflow. If you must run it locally, commit and push `infra/state`
straight after, or the next run will work from an old state.

## Files

| File | What it is |
| --- | --- |
| [`org.yaml`](org.yaml) | The desired state: edit this |
| [`index.ts`](index.ts) | The Pulumi program |
| [`org.ts`](org.ts) | Reads and validates `org.yaml`; resource names |
| [`project.ts`](project.ts), [`copilot.ts`](copilot.ts) | Resources the GitHub provider lacks, over GitHub's API |
| [`import-plan.ts`](import-plan.ts) | Lists what already exists, for `pulumi import` |
| [`validate.ts`](validate.ts), [`index.test.ts`](index.test.ts) | CI checks |
| `state/` | The state (submodule, private) |
