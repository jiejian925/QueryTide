#!/usr/bin/env bash
# Publish the protected main branch to GitHub as one commit per merge.
# A GitLab push mirror cannot do this: this project names commits with SHA-1 and the GitHub repository with SHA-256.
set -euo pipefail
target=${PUBLISH_URL:-https://github.com/jiejian925/QueryTide.git}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if [ -n "${GITHUB_PUBLISH_TOKEN:-}" ]; then
  # Passed through the environment, so the token is never in a command, a URL or the log.
  export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.https://github.com/.extraHeader
  GIT_CONFIG_VALUE_0="Authorization: Basic $(printf 'x-access-token:%s' "$GITHUB_PUBLISH_TOKEN" | base64 -w0)"
  export GIT_CONFIG_VALUE_0
fi
git clone --quiet --depth 1 --branch main "$target" "$work/github"
fill() { # Make the GitHub checkout hold exactly the files of one GitLab commit.
  find "$work/github" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
  git archive "$1" | tar -x -C "$work/github"
  git -C "$work/github" add --all --force
}
# Stop when GitHub holds a change that never went through GitLab.
known=
for commit in $(git rev-list --topo-order -n 100 HEAD); do
  fill "$commit"
  if git -C "$work/github" diff --cached --quiet; then known=$commit; break; fi
done
if [ -z "$known" ]; then
  echo "GitHub main has files that no recent GitLab commit has. Bring that change into GitLab first. Nothing was published."
  exit 1
fi
fill HEAD
if git -C "$work/github" diff --cached --quiet; then echo "GitHub is already up to date."; exit 0; fi
git log -1 --format='%B%n%nGitLab-Commit: %H' > "$work/message"
git -C "$work/github" -c user.name="QueryTide publish" -c user.email="publish@querytide.invalid" commit --quiet --file "$work/message"
git -C "$work/github" push --quiet origin HEAD:main
echo "Published $(git rev-parse --short HEAD) to GitHub."
