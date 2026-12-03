# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue: open the repository's
**Security** tab and choose **Report a vulnerability** (for the manual:
https://github.com/openshopmanual/cardata/security/advisories/new). You'll get a reply when a
maintainer has looked at it. We'll agree on a fix and a date before anything is made public, and
credit you if you'd like.

In scope:

- The site: anything that lets one visitor run script in another's browser, or that leaks data.
- The MCP server.
- The GitHub workflows and the issue importer, e.g. issue or pull request text that can run
  commands, reach secrets, or get content merged without review.
- Supply-chain problems in our dependencies that affect us.

## Unsafe content

A wrong torque value, fluid or procedure that could hurt someone or damage a vehicle is a safety
problem rather than a security one. Report it on the page with **Suggest a correction** and answer
"Yes" to "Could following the current text hurt someone?": those reports are handled first.
