# Rulesets

`master.json` protects `master`: changes arrive through a pull request, the CI `check` job must pass, and force pushes and deletion are blocked. Repository admins can bypass it, for example for docs-only commits.

A PR can merge while it's behind `master`, so parallel PRs don't have to update and rerun `check` each time another one merges. `deploy.yml` covers the gap: when the PR's `check` run tested the exact tree that lands, staging deploys without a second run. Otherwise, as after merging a PR that was behind, `ci.yml` runs before the deploy. If it fails, nothing deploys, and `master` needs a fix or a revert before anything else merges.

Still update a PR that adds a migration before merging it, because two branches can pick the same migration number.

The required check is the `check` job in `.github/workflows/ci.yml`, and the `tested` job in `.github/workflows/deploy.yml` looks it up by name. Rename all three together.

Apply it once the `check` job has run at least once, so GitHub knows the check name:

```bash
gh api --method POST repos/sparklanguages/ping/rulesets --input .github/rulesets/master.json
```

To update it later, find its id and send the file again:

```bash
gh api repos/sparklanguages/ping/rulesets --jq '.[] | select(.name == "master") | .id'
```

```bash
gh api --method PUT repos/sparklanguages/ping/rulesets/<id> --input .github/rulesets/master.json
```
