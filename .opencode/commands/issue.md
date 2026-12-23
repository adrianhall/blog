---
description: Implement a GitHub issue in its own worktree and open a pull request
---

# Issue Workflow

Use this workflow to implement a GitHub issue from `adrianhall/blog` with a single-responsibility pull request.

## Inputs

This command takes the GitHub issue number as its first argument:

```text
/issue 42
```

The issue number for this run is:

```text
$1
```

If that value is blank, stop and ask the user for an issue number before doing any other work. Every `$1` used later in this workflow refers to that same issue number.

## Workflow

1. Inspect the issue.

   Run:

   ```sh
   gh issue view $1 --repo adrianhall/blog --comments --json number,title,body,comments,labels,state,url
   ```

   Summarize the requested outcome, acceptance criteria, files likely to change, and verification commands.

   Stop and tell the user if the issue is closed, or if it says it is blocked and the blocker still applies.

2. Load project context.

   Read `AGENTS.md` if present, `package.json`, and any files referenced by the issue. Load relevant skills before implementation. For Cloudflare, Workers, Wrangler, or Astro work, retrieve current documentation before writing code.

3. Ask clarifying questions.

   Ask concise questions only when implementation would otherwise require guessing. If the issue is clear, state the implementation assumption and continue.

4. Create a worktree.

   Multiple issues may be worked on concurrently, so use a dedicated git worktree instead of switching branches in the current checkout. This also protects uncommitted work there.

   Run this from the primary checkout to compute the worktree path, following the `~/.worktrees/<repo-name>-<issue-number>` convention, and check whether it already exists:

   ```sh
   REPO_NAME=$(basename "$(git rev-parse --show-toplevel)")
   WORKTREE_DIR="$HOME/.worktrees/${REPO_NAME}-$1"
   git worktree list
   ```

   If `$WORKTREE_DIR` already appears in that list, reuse it to resume earlier work. Otherwise create it, reusing the branch if it already exists locally:

   ```sh
   if git show-ref --verify --quiet "refs/heads/issues/$1"; then
     git worktree add "$WORKTREE_DIR" issues/$1
   else
     git fetch origin main
     git worktree add "$WORKTREE_DIR" --no-track -b issues/$1 origin/main
   fi
   ```

   From this point on, run every command (install, build, test, `git`, `gh`) with `$WORKTREE_DIR` as the working directory, not the original checkout. Run `npm ci` in the worktree before anything that needs dependencies.

5. Plan the work.

   Create a short task list with implementation, verification, and any documentation. Keep the PR scope limited to the issue.

6. Implement.

   Make the smallest correct change that satisfies the issue.

   Do small changes on the main agent. Use a coding sub-agent when the change touches multiple files or requires design choices. Sub-agents start with fresh context, so put the absolute worktree path (the resolved value, not the variable name) in the prompt. The sub-agent must return changed files, key decisions, and verification notes. Do not duplicate its work while it is running.

   - **DON'T** update the `version` field in `package.json`.
   - **DON'T** edit dependency versions in `package.json` by hand. Use `npm install <package>@<version>`.
   - **DON'T** edit `package-lock.json` by hand. Let `npm` write it.
   - Other `package.json` fields, such as `engines` and `allowScripts`, may be edited when the issue requires it.
   - **DON'T** edit blog post content in `src/content/posts` unless the issue asks for it.

7. Verify.

   From the worktree, build first because `check` inspects the built site:

   ```sh
   npm run build
   npm run check
   ```

   Both must finish with no errors and no new warnings. Only bypass a failure if the issue explicitly says it can be bypassed.

   Then verify each acceptance criterion. For changes to `worker/`, `wrangler.jsonc`, or response behavior, run `npx wrangler dev` in the background, check the affected requests with `curl`, and stop the server. For visual changes, check the affected pages and tell the user what you could not verify.

8. Review changes.

   Inspect, from within the worktree:

   ```sh
   git status --short
   git diff
   ```

   Confirm only intended files changed. Check for secrets, generated files, account-specific IDs, and unrelated edits.

9. Commit.

   Use a conventional commit message scoped to the issue:

   ```sh
   git add INTENDED_FILES
   git commit -m "type(scope): summary" -m "Refs #$1"
   ```

   Do not amend existing commits unless explicitly asked.

10. Push.

    ```sh
    git push -u origin issues/$1
    ```

11. Open a PR.

    If a PR already exists for the branch, update it instead. Otherwise:

    ```sh
    gh pr create --repo adrianhall/blog --base main --head issues/$1 --title "type(scope): summary" --body "BODY"
    ```

    The body must include `Closes #$1`, a summary, checks run, and any known limitations. Use `Refs #$1` instead if acceptance criteria remain unmet.

12. Watch CI.

    ```sh
    gh pr checks --watch
    ```

    Fix failures caused by this change, then commit and push again.

Do not merge the PR. A push to `main` deploys the site to production.

## Worktree Cleanup

Do not remove the worktree as part of this workflow, because the branch may need follow-up commits during review.

## Completion Response

When done, report:

- Issue number, branch name, worktree path, and PR URL.
- Summary of the implementation.
- Checks run and their results.
- CI run URL and outcome.
- Any skipped verification, with reasons.
- Any acceptance criteria that can only be checked after deployment.
- Any follow-up issues discovered.
