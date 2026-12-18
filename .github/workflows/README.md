# Workflows

`actions.lock` is GitHub's [workflow dependency lockfile](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles): it records the commit of every action these workflows use, and the runner runs that commit. Dependabot does not update GitHub Actions here, so after adding a workflow or changing a `uses:` line, regenerate it at the repository root and commit it with the change ([how-to](https://docs.github.com/en/actions/how-tos/secure-your-work/lock-workflow-dependencies)):

```bash
gh extension install github/gh-actions-lock   # once
gh actions-lock
```
