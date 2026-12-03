# openshopmanual/.github

The organization's profile and default community files. GitHub uses each file here for every
repository in the organization that doesn't have its own:

| File | Used for |
| --- | --- |
| [`profile/README.md`](profile/README.md) | The organization's page, https://github.com/openshopmanual |
| [`profile/avatar.png`](profile/avatar.png), [`logo.svg`](profile/logo.svg) | The organization's avatar (upload it in Settings → Profile) and logo. Made by `npm run icons -- --org …` in cardata, from its `site/public/favicon.svg` |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Contribution rules and licenses for every repository |
| [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) | Contributor Covenant 2.1 |
| [`SECURITY.md`](SECURITY.md) | How to report vulnerabilities and unsafe content |
| [`SUPPORT.md`](SUPPORT.md) | Where to ask for what |
| [`ISSUE_TEMPLATE/`](ISSUE_TEMPLATE) | Issue forms for repositories without their own |
| [`PULL_REQUEST_TEMPLATE.md`](PULL_REQUEST_TEMPLATE.md) | Pull request checklist for repositories without their own |

A repository's own file replaces the default entirely. `cardata` has its own issue forms (the
site's links and the issue importer depend on their field ids), CONTRIBUTING.md and pull request
template, and uses the code of conduct, security policy and support page from here.

## The organization's settings

[`infra/`](infra) holds the organization's settings as code: repositories, labels, branch
rulesets, Pages, teams, the *New vehicles* project, Actions and Copilot settings. Change
[`infra/org.yaml`](infra/org.yaml) in a pull request: the [Infrastructure
workflow](.github/workflows/infra.yml) previews the change on the pull request and applies it
when it's merged. Pulumi's state is kept in a private repository, mounted at `infra/state` as
a submodule. See [infra/README.md](infra/README.md).

## Licenses

GitHub doesn't apply a license from this repository to others: each repository carries its own.
The files here are licensed under CC BY-SA 4.0 ([LICENSE](LICENSE)); the code of conduct is
adapted from the Contributor Covenant (CC BY 4.0).
