# Workflow agent overrides: plan

Status: built Dec 12, 2026 (see **Built**). Decisions settled by the owner, Dec 11, 2026.

## Today

- A Spark keeps its own agent, model, effort and mode (`teammates.ts:170–184`). A Spark on **Default** takes them from the run's chat, else the user's defaults, mapped to another agent's modes when needed.
- A workflow file (`crew-workflow.ts`) has no settings of its own: a step names a Spark or a workflow, a prompt, `dependsOn`, `join` and `onFailure`.
- The only override is the chat agent's `spark_workflow` `assign` (`spark-assignment.ts`): per run, per Spark, a tier or a model and an effort. It can't change the agent, it isn't saved in the workflow and the user can't set it.

## What changes

A workflow can say which agent runs its steps, saved in the workflow file:

- **Workflow default:** optional `agent` block on the workflow (provider, model, effort, mode, or a tier). Every Spark step uses it.
- **Step override:** the same block on a step. Wins over the workflow default for that step.
- Any provider Spark has set up can be named: Claude, Codex, Z.ai, a custom endpoint, and custom agents from the custom agents work (Gemini and the rest, by their saved id).

Precedence, highest first:

1. The chat agent's `spark_workflow` `assign` for that run (today's behaviour, now also allowed to set the agent).
2. The step override.
3. The workflow default.
4. The Spark's own settings.
5. The chat's, else the user's defaults (a Spark on Default, as today).

Each field resolves on its own: a step that sets only the model keeps the agent from the level below, provided that model belongs to that agent (else the file is refused with a problem line). Modes map to the step's agent as they do today when a Spark names another agent.

## A workflow does not create providers

The request also asked for a workflow to "define a new AI provider". I recommend against it:

- A provider holds a launch command, keys and sign-ins. A workflow file is data an agent can propose changes to (`spark_crew_edit`); a provider defined there would let a file start any program with the user's keys.
- Providers stay Mac-only settings (Settings → AI providers, and custom agents' **Add agent**).
- Instead: a workflow that names a provider Spark doesn't have shows a problem line, "Gemini isn't set up", with **Set it up**, which opens the add form prefilled through `spark_prepare_setup`'s draft. An agent may prepare that draft; the user finishes it.

## Safety

- Nothing changes in who decides: the fixed refusals, the safety floor, Spark rules and the extra card for Spark and workflow changes hold whatever agent a step runs on.
- A step override that raises the mode (say to Bypass permissions or Full access) is a change an agent proposes only through `spark_crew_edit`, whose card names the new mode on its first line.
- Read-only kinds stay read-only: a GitHub review run, Before publish steps and a triggered run without **may change files** keep their tool limits on any agent.
- A custom agent step follows the custom agents rules (Spark's acting tools always ask; answers once-only).

## Run time

- The run row and step panel show the values with their source: "(set by workflow)", "(set on step)", "(set by the chat's agent)", "(Spark's own)", "(from chat)", "(your default)".
- `workflow_runs` steps record the effective agent, model, effort, mode and source, as they record assignments today.
- A named provider that isn't connected or fails its check when the step starts fails that step with one line saying why; `onFailure` applies. No silent fallback to another agent.
- **Test run** and **Try it** use the overrides.

## Editor

- Workflow editor: an **Agent** row at the top ("Each Spark's own" by default) and on each step ("Workflow default" by default), using the composer's agent, model, effort and mode picker.
- A paired device edits them behind **Change settings**, as other workflow edits.

## Code

- Contracts: `workflowAgentSchema` (provider, model, effort, agentMode, tier; all optional, at least one) on `workflowSchema` and `workflowStepSchema`; problems for an unknown provider, a model of another agent, a mode the agent doesn't offer.
- Server: `crew-flows/assigned-settings.ts` gains the two levels and the provider; `spark-assignment.ts` gains `provider`; run records store the source.
- Web: editor rows, run row source labels.
- Docs: `docs/guide` workflow pages, `spark-tools.md` (`spark_workflow` assign, `spark_crew_edit`), What's new; `CREW_WORKFLOWS_PLAN.md` and AGENTS.md ("A Spark's own agent, model, effort and mode always win" changes).

## Owner decisions (Dec 11, 2026)

| #   | Question                                                                  | Decision                                                      |
| --- | ------------------------------------------------------------------------- | ------------------------------------------------------------- |
| W1  | Should a workflow's choice beat a Spark's own settings?                   | Yes (precedence above). Today a Spark's own always wins       |
| W2  | Workflow default and step override, or step only?                         | Both                                                          |
| W3  | A step that runs another workflow: whose choice wins for its inner steps? | The outer step's, like its prompt is added to each inner step |
| W4  | Provider missing at run time                                              | Fail the step with the reason; no fallback                    |
| W5  | Can a workflow define a new provider?                                     | No; it names set-up providers and offers **Set it up**        |

One pull request after the custom agents work lands, so custom agents can be named from the start.

## Built (Dec 12, 2026)

- Contracts: `workflow-agent.ts` (`workflowAgentSchema`: provider, `acpAgentId` for a custom agent, model or tier, effort, agentMode; at least one field, never tier with model). `agent` on `workflowSchema` and `workflowStepSchema`; old files stay valid. Expanded steps carry `agents`, the layers in order (`crew-workflow-nesting.ts`): for a Spark step `[step, workflow]`; for a step inside a nested workflow `[outer step, …inner step's layers, outer workflow default]`, so the outer step wins. Old runs have no `agents` and resolve as before.
- Save-time checks: `agentWorkflowProblems` (`crew-flows/agent-problems.ts`) refuses a model the named or inherited gated agent doesn't offer and a mode it doesn't have, on `PUT /api/workflows/:id` and in `spark_crew_edit`. A provider that isn't set up is not a save problem: the editor names it with **Set it up** and the step fails at run time.
- Run time: `resolveStepAgent` (`crew-flows/step-agent.ts`) applies the layers lowest first over the Spark's settings (`sparkRunSettings`), then `assign`. Switching agent drops the lower model and effort and maps the mode (`translateMode`). A missing provider or a model the agent doesn't offer fails the step before its child run starts, with the reason as the step note ("Codex isn't set up on this Mac. Spark doesn't swap in another agent."). A review never applies a mode. `route.spark.agentFrom` and `modeFrom` gain `workflow` and `step`; `assigned` gains `agent`.
- `spark_workflow` `assign` takes `provider` (a gated agent that is set up), over every workflow layer.
- `spark_crew_edit`: a workflow change whose steps name a mode above the proposing session's own is refused; one that adds a mode above asking always shows a card ("Let the X workflow run steps in Y?"), in every mode.
- Web: **Agent for every step** at the top of **Steps**; **Agent for this step** (agent, model, effort, mode) in the step inspector, with the Spark's own line, **Use the workflow default** and the order line; each step card shows agent · model · effort and **From workflow**, **Step override**, the Spark's own or **Outer step wins**. The agent menu lists set-up agents, custom agents (disabled, with the reason) and agents not set up (disabled), plus **Set up another agent…**. Runs: each step row shows agent · model · effort and who set it; the step panel adds **Set by** and, for a step that didn't start because its agent isn't set up, **Set it up**.

### Deviations from this plan and the mocks

- Custom agents: named in the schema and listed in the editor, but disabled there, and a step naming one fails at run time. `CUSTOM_AGENTS.md` keeps workflow steps on gated agents because a custom agent can't keep a step's read-only gate; the plan's §Safety assumed otherwise.
- **Set it up** opens Settings → AI providers (`requestSettings('ai')`), not that provider's page and not a `spark_prepare_setup` draft.
- Mock 6: the agent menu is one list (set-up agents, then custom agents and agents not set up, disabled with their reason, then **Set up another agent…**), not grouped under **Set up** and **Not set up** headings; `ChoicePicker` has no groups.
- Mock 7: a step that didn't start shows **Set it up** but no **Run again**.
- Mock 8: **Outer step wins** shows on the outer step's card; the editor shows no inner rows of a nested workflow with their own settings.
- `spark_crew_edit`'s input description doesn't list `agent`; the field is documented in the guide's crew files page it points to, which keeps the tool list inside its size budget.
- Tier is in the file and in `assign`, not in the editor's pickers.
- Mode is offered on a step, not on the workflow default (the mock shows none there either).
- The pickers are Spark's `ChoicePicker` (as on a Spark's own page), not the composer's agent picker.
- `assign` with a model an agent doesn't offer stays lenient, as before; a step's own override fails instead.
