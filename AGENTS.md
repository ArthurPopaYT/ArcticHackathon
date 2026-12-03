# Claude Code Delegation Protocol

## Role Split
- **Antigravity (Orchestrator):** Handles planning, architecture, reading context, running verification commands, and reviewing diffs.
- **Claude Code (Worker):** Delegate code implementation and refactoring to Claude Code in headless mode (`claude -p`) via PowerShell.

## Command Format
```powershell
claude -p "<clear, scoped task description with target file paths>" --model opus --permission-mode acceptEdits --allowedTools "Read,Edit,Bash(git status *),Bash(git diff *)" --max-turns 15 --output-format json
```

## Test Scope
- If a task requires Claude Code to run tests, add only that specific command (e.g., `Bash(npm test *)` or `Bash(pytest *)`) to `--allowedTools` for that run.

## Safety Rules
- Never use `--dangerously-skip-permissions`.
- Never inspect or print `$HOME\.claude\settings.json` or `$env:ANTHROPIC_API_KEY`.
- After every Claude Code run, inspect the JSON output (including `permission_denials` if anything was blocked) and run `git diff` to verify changes.
