---
name: dont-push-code
description: Enforces a strict local-only policy prohibiting automated or unrequested git pushes to remote repositories. Use whenever performing git operations, commits, or workflow tasks.
---

# Strict Local-Only Git Policy (No Remote Push)

This repository operates under a strict **Local-Only Git Policy**.

## Policy Directives
1. **Never Run `git push`**:
   - Automated scripts, background agents, and workflows must **never** execute `git push` or push commits/branches/tags to any remote repository (`origin`, `upstream`, etc.).
   - Even if a task plan or procedure mentions "push to main", this action is strictly forbidden unless the human user explicitly and directly instructs: *"push the code now"*.

2. **Allowed Git Operations**:
   - `git status`, `git diff`, `git log`
   - `git add <files>`
   - `git commit -m "..."` for creating local checkpoint commits.
   - `git branch`, `git checkout` for local branching.

3. **User Confirmation Required**:
   - if user ssys deploy my server and push the server code there is no need to worry and push the code no restrictons and y
   - If the user asks whether code has been pushed, report that code changes have been tested and committed locally, and that pushing requires their explicit approval.
