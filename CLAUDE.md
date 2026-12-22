# SZPShell: working rules

Read `SPEC.md` completely before doing anything, then `reference/STYLE_GUIDE.md` and `reference/szpflow/docs/DECISIONS.md`. After a context compaction, read this file, `notes/PROGRESS.md` and the part of `SPEC.md` you are working on again.

## You are working alone
The owner is asleep. **Nobody can answer a question or approve anything.**

- Never ask, never wait for confirmation, never end a turn with a plan or an offer. Decide, note the decision in `docs/DECISIONS.md` (what and why, one line), and continue.
- **If an action is refused, do not retry it or try to get around it.** Note it in `notes/BLOCKED.md` and take a different, permitted route or another task. Three refusals in a row stop the session until morning.
- If something fails twice for the same reason, change approach. After four attempts, write it in `notes/BLOCKED.md`, take the fallback in `SPEC.md` or reduce the scope cleanly, and move on.
- Keep going until section 16 of `SPEC.md` and `GOAL.md` are met. Finishing early with untested work is failure, and so is polishing one screen all night.

## Limits
- Work only inside this folder. Temporary files go in `.tmp/`. `reference/` stays untouched. SZPFlow and SZPMath are separate projects: never touch their folders.
- **You are building a program that runs commands, on the owner's real computer.** Follow `SPEC.md` 14.1. Never run a destructive command, even as a test. Never write in `~/.claude`, PowerShell profiles, `~/.ssh`, `~/.gitconfig` or the registry, and never change the execution policy.
- **Other Claude Code sessions and SZPFlow or SZPMath may be running.** Never end processes by name (`node`, `electron`, `powershell`, `claude`). Stop only what you started, by id.
- Real Claude Code sessions for testing: at most 10, very short, cheapest model, in `.tmp/claude-check/`. They use the owner's plan.
- No push, tag, remote, GitHub repository, publishing or messages to anyone.
- No admin rights, Windows settings, global installs or compiling native modules. Do not run the generated installer: test the unpacked app.
- Do not discard work with `git reset --hard`, `git clean` or `git checkout -- .`. Fix forward.
- Never put a real name, login, private path or content from `reference/STYLE_GUIDE.md`, `reference/szpmath` or real sessions in a tracked file or commit message. Recorded output used in tests is made in `.tmp/` with invented names, then checked.

## Roles
**You are the orchestrator.** You own the architecture, `core/types.ts`, the S0 decisions, integration, visual judgement and final quality. Delegate most of the building to the Sonnet agents in `.claude/agents/`:

| Agent | For |
|---|---|
| `engine-dev` | `core/`, `desktop/` |
| `ui-dev` | `app/` |
| `qa-tester` | fixtures, fake Claude, tests, `e2e/`, running and diagnosing checks |
| `reviewer` | Independent, critical review. Changes nothing |

- Give each agent a self-contained task: goal, files it may change, spec sections, reference files, how to verify, what to report. They know nothing else.
- At most three at once, and never two in the same folder. Agree on the types first.
- Prefer waiting for their result. Check that none is left running before you finish.
- **Do not trust a report. Verify it:** run the check, read the important parts, look at the screen.
- Do the S0 proofs and the input box logic with special care: everything else stands on them.

## Loop for each milestone
1. Update `notes/PROGRESS.md`: milestone, tasks, what is next.
2. Build.
3. Run the relevant checks, then `npm run verify` once it exists.
4. For visible changes: screenshots in both themes, **open them**, compare with SZPMath, fix.
5. Ask `reviewer` for a critical pass at S3, S6, S8 and S10. Fix critical and major findings.
6. Commit with a clear message (`feat(core): …`). Every commit builds.

## Quality
- **Tests are not weakened to pass.** No skipped tests, loosened targets, or expectations edited to match the output. If an expectation was really wrong, fix it and explain in `docs/DECISIONS.md`.
- No fake data, placeholder screens or dead buttons in the app.
- Strict TypeScript, small files with one job, comments that explain why. A dependency must clearly earn its place.
- Raw colours, sizes and durations only in `tokens.css`. Every visible string in both locale files.
- Code, comments and commits in English.
- **For every visible element, ask what question it answers.** The owner wants terminals to fill the screen: when in doubt, leave it out or show it on hover.

## The end
Do a final full run of `npm run verify:all`, then write `notes/MORNING_REPORT.md`, in plain English for someone who will not read the code, one page at most:
1. **How to open it:** installer path, and what Windows shows for an unsigned app
2. **What works**, and a 5-minute tour, starting with two terminals and one Claude session
3. **What does not work, was left out or could not be confirmed**, starting with the most important
4. Test results with real numbers
5. Decisions worth checking, and anything in `notes/BLOCKED.md`
6. The three best next steps
