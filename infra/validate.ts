/** CI check for org.yaml: the same rules the Pulumi program enforces, without credentials. */
import { loadOrg, repoSettings, validate } from "./org";

const org = loadOrg();
const errors = validate(org);
if (errors.length) {
  console.error(`org.yaml has problems:\n- ${errors.join("\n- ")}`);
  process.exit(1);
}
for (const name of Object.keys(org.repositories)) {
  const r = repoSettings(org, name);
  const mb = r.main_branch;
  const rules = mb ? [`main protected`, mb.required_checks?.length ? `checks ${mb.required_checks.join(", ")}` : "", mb.required_approvals !== undefined ? `${mb.required_approvals} approval(s)` : ""].filter(Boolean).join(", ") : "";
  console.log(`${org.organization}/${name} (${r.visibility ?? "public"}): ${r.has_issues === false ? "no issues" : `${r.labels.length} labels`}${rules ? `, ${rules}` : ""}${r.pages ? ", Pages" : ""}${r.has_wiki ? ", wiki" : ""}${r.has_projects ? ", projects" : ""}`);
}
console.log(`${Object.keys(org.projects).length} project(s), ${Object.keys(org.teams).length} team(s)${org.state_repository ? `, state in ${org.state_repository}` : ""}. org.yaml is valid.`);
