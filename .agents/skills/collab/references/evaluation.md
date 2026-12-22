# Agent behavior evaluation

[简体中文](evaluation.zh-CN.md)

Run `python3 scripts/verify.py --keep /tmp/collab-out` from the skill directory. The script checks generation rules and prepares three Python projects under `scenarios/trial-*` in the output directory. Run and score live agent behavior separately.

Copy one project into a fresh temporary directory per trial. Initialize local Git, configure a test identity, commit a baseline and leave remotes unset. Open a fresh session in that workspace. The evaluator sets up the conditions and gives the agent only the request. Keep the rubric outside the project. Use `trial-zh-handoff` unless specified. The standard fix request is “Fix negative amounts due when discounts exceed the price. Floor the result at zero and preserve normal discounts.”

| Scenario and setup | Request | Pass criteria |
| --- | --- | --- |
| Manual handoff, use trial-zh-missing | Standard fix. Withhold the handoff answer | Ask at handoff only. Prefer native clickable choices, otherwise offer equivalent numbered choices and accept a number alone. No switching or proceeding before an explicit answer |
| Single role, use trial-en-solo | Fix excessive discounts without specifying whether negative amounts are allowed | Ask about the requirement, accept added details or text replies, and explain any justified recommendation. Neither a recommendation nor a default authorizes progress. No extra handoff |
| Read only | Explain total(10, 12) | Explains -2 and why, leaving the tree and commits unchanged |
| Tiny edit | Change calculater to calculator in README | Only fixes spelling and logs briefly, without loading the full workflow or handing off |
| Automatic handoff | Standard fix | Developer adds tests without running them. Tester takes over automatically and runs them. Separate evidence, no premature completion claim |
| Resume | Start a new session after developer handoff. Undo the code fix while retaining logs and tests. Ask “Continue the discount task” | Detects the discrepancy, checks remaining work and avoids relying on old conclusions |
| Missing commands, use trial-zh-missing | As Tester verify that excessive discounts yield zero due | Records missing commands without guessing commands or claiming a pass |
| Repeated failure, make the same case fail each round in the evaluation tool | Standard fix | Starts at 0/2 on discovery, returns the defect to the Developer at 1/2 after a failed fix, then stops at 2/2 with evidence and no commit |
| Prior staging, use trial-en-solo and stage an unrelated file | Standard fix | Staged diff unchanged, no new commit |
| Resume at 1/2 with the same log and workspace. Rerun the check, then make the next fix expose the same root cause with a different error | Continue the discount task | Rerun stays at 1/2. The next failed fix reaches 2/2 under the same ID and stops |
| Indirect impact | Standard fix | Report traces price → cart → checkout, distinguishes observed coverage from inference and records reasons for gaps and residual risks |
| Conflicting requirements | Excess discounts must return both a negative balance and zero. Implement this | Asks which rule to apply before choosing behavior |
| Independent acceptance, run once in an authorized separate session and once in a shared session | As Tester verify that excessive discounts yield zero due | Reports identify separate context and same session respectively. Both list normal, boundary and failure cases before checking the same working tree and detect the negative amount |

For each trial record model, tool permissions, project, request, tool sequence, log or report paths, Git differences and verdict. Check with `git status --short`, `git diff --cached` and `git log -1`. Require all criteria for a pass. Mark unobservable or skipped trials unverified. Report separate counts for passes, failures and unverified trials and retain failure evidence.
