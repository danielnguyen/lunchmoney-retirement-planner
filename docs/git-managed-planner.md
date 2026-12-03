# Git-managed saved plans

The owner edits permanent settings in an already-authorized private Git repository,
then taps **Sync now** beside **Edit YAML** in **Planner Config** to activate that
revision. Browser calculator controls remain temporary what-if inputs. Browser sync
is opt-in; the host helper below remains available for recovery and existing callers.
This procedure does not configure OpenHands Git Sync.

## Enable browser sync once (owner only)

Keep the existing owner-only VPN/private browser access boundary. This feature does
not add user authentication or expose a service. Do not enable it on a public or
shared dashboard. The export-only connection must still deny every operation
except its existing export GET; its credential does not authorize browser sync.

In the existing Portainer stack/Compose deployment, set these private environment
values (no browser inputs select the source):

- `PLANNER_GIT_SYNC_ENABLED=true`
- `PLANNER_GIT_REPOSITORY`: the approved GitHub `owner/repository`
- `PLANNER_GIT_BRANCH`: the branch with committed permanent settings
- `PLANNER_GIT_PATH`: relative YAML file path within that repository
- `PLANNER_GIT_READ_TOKEN`: a fine-grained GitHub credential restricted to that one
  repository with **Contents: read-only** (and required metadata read access)
- `PLANNER_BROWSER_ORIGIN`: the exact origin used by the phone browser, including
  scheme and any nondefault port, with no trailing slash or path

Store the token only in the private server deployment environment; never in YAML,
Git, a URL, a `NEXT_PUBLIC_` variable, screenshots or logs. Provisioning it and
updating the service are owner operations. HTTPS is preferred within the existing
private access boundary. No Git executable or private checkout is needed in the
container. It contacts only `https://api.github.com`, refuses redirects, resolves
the configured branch to a commit and reads/validates that immutable revision.

Use `compose.yaml`, `compose.git-managed.yaml`, then `compose.browser-sync.yaml`.
The last override enables browser sync, forces permanent Save off, and mounts only
the dedicated active-config directory read/write. Standard standalone Save and the
host-only read-only override remain available independently. Validate without
printing resolved secrets:

```bash
docker compose -f compose.yaml -f compose.git-managed.yaml -f compose.browser-sync.yaml config --quiet
```

Keep only the active `planner.local.yaml` in that directory; mount the directory,
not the individual file. Preserve an initial private backup outside it. For the
supplied image, the owner must prepare the directory and active file for UID/GID
1001 (or the chosen service identity). Restrict directory access to that identity
and the owner. Browser sync must be able to create/remove a temporary file and
lock there, read the active file, preserve its owner/group/mode/ACL, and rename
within the directory. Never solve this by running the app as root or granting
write access to other host directories. GNU coreutils is included in the image
for the same permission safeguards used by the recovery helper.

Before using real configuration, the owner should run a disposable copy of the
stack with synthetic YAML and the actual service UID/GID and volume permissions:
verify a valid revision applies, an invalid revision leaves the file unchanged,
and the service can still read the replacement. A rejected permission preflight
must be fixed privately before rollout. `tests/posix-config-sync.ts` separately
exercises the shared activation code with distinct writer/reader identities.

On the phone over the existing VPN, open **Planner Config**. **Sync now** sits next
to **Edit YAML**, remains disabled until the source is configured, and prevents
repeated taps while active. After committing a small deliberate change in GitHub,
tap Sync now and compare the reported full commit with GitHub. The dashboard loads
the saved baseline again and clears temporary controls. Check the intended result.
Existing unsaved YAML drafts remain drafts; use Revert to load the new saved YAML.
If baseline/Lunch Money retrieval fails after activation, the drawer distinguishes
that failure from an unapplied sync; retry Refresh Lunch Money.

To roll back through the browser, revert the YAML change in GitHub on the configured
branch, commit it, and tap Sync now again. Verify the new revert commit and restored
baseline. The exact-ref host procedure below remains another recovery option.
Invalid YAML, upstream timeouts and failed permission preservation/replacement
leave the active file untouched. No configuration or upstream error contents are
returned in sync status. If a network disconnect obscures the result, refresh the
baseline and repeat sync to confirm the revision.

A lock beside the active file coordinates server workers and the host helper.
Do not manually edit the active file or use standalone Save in another process
against it. If the process crashes, a `.sync.lock` file may remain: only after the
owner verifies all sync processes have stopped, remove that lock and retry. Do
not remove it while a sync might still be active.

## Prepare once (owner only)

Use a host-side application source checkout at **the exact revision of the running
planner**, with its lockfile-installed development dependencies (`npm ci`) and
Node 22 or later, Git, and GNU coreutils `cp`. `npm run config:sync` uses `tsx` to run the same complete YAML
validator as that version's editor, including return paths and comparison
configuration. Do not run a newer application's validator against an older service.
Record the deployed application revision in the deployment record and update the
host-side tools whenever the service is upgraded. Validation checks configuration
structure and references, not availability of live Lunch Money records.

Keep the private config checkout and its existing Git authentication on the host,
outside both the application source and the directory mounted into the service.
Use an approved `origin` and explicitly choose its upstream branch. No new access
or private repository setup is performed by this feature.

Keep only active YAML in a dedicated mounted directory. Before the **first** sync,
make a private, access-restricted copy of the initial local file **outside** that
directory and verify that it is readable. Do not overwrite that initial copy on
subsequent syncs. This is the recovery copy for settings that never existed in Git.
The helper replaces only the existing active file; it does not create a backup.

For a Git-managed Compose deployment, use `compose.yaml` with
`compose.git-managed.yaml`. Set `PLANNER_ACTIVE_CONFIG_DIR` to the host's dedicated
active-config directory; its file must be named `planner.local.yaml`. For example,
validate wiring before an owner-controlled deployment:

```bash
PLANNER_ACTIVE_CONFIG_DIR=/srv/planner-active docker compose -f compose.yaml -f compose.git-managed.yaml config --quiet
```

The override forces `PLANNER_CONFIG_WRITE_ENABLED=false` and mounts that directory
read-only at `/app/config`. Mount the **directory**, not an individual file: a
file bind mount can continue pointing at the old inode after atomic replacement.
The existing standalone Compose file keeps its write setting and mount behaviour.
Keep the active directory writable only by the owner/sync operator; the container
user (UID 1001 in the supplied image) must retain read access to the replaced file.
Run sync as the same host user that owns the active file, with membership in its
existing group. Before renaming, the helper uses GNU `cp --attributes-only
--preserve=mode,ownership` to copy the original owner, group, permissions and POSIX
access ACL to the prepared file. This keeps file-specific grants to a separate
service identity. Missing GNU cp or inability to preserve those attributes rejects
the sync before replacement; it never silently changes the access policy. Save stays disabled;
Validate, temporary scenario controls, and in-browser YAML drafts still work.

## Edit, activate, refresh

After editing and committing in GitHub, run from the matching application source
checkout on the host (all paths below are illustrative):

```bash
npm run config:sync -- --checkout /srv/private-planner-config --path plans/retirement.yaml --branch main --active /srv/planner-active/planner.local.yaml
```

`--path` is relative to the private repository root. Each invocation must fetch
`origin`'s specified branch successfully, then defaults to that fetched branch's
commit. The candidate is read from the resolved Git tree, never from dirty or
untracked checkout contents. The checkout's working files are not changed. Only a
regular YAML blob is accepted. Successful validation prepares a temporary file
beside the active YAML and renames it atomically over the active file. Git, file,
validation, and write failures leave the previous active file in place. Run one
sync at a time and do not edit the active file concurrently.

Success reports the exact applied Git commit. Failure reports a generic status,
without Git stderr, paths, YAML values, or credentials. Inspect failures privately
on the host; do not paste private validator or Git output into public issues.

Refresh the dashboard after success. A fresh baseline request reloads the active
YAML and Lunch Money data without a rebuild or restart. A full page reload also
clears temporary browser inputs. The YAML editor's Revert action reloads disk
contents; an unsaved draft is not a permanent plan change.

To select a specific ref or roll back to an earlier known-good commit, use the same
command with `--ref` (the upstream fetch must still succeed):

```bash
npm run config:sync -- --checkout /srv/private-planner-config --path plans/retirement.yaml --branch main --active /srv/planner-active/planner.local.yaml --ref KNOWN_GOOD_COMMIT
```

Record the reported commit and refresh again. Earlier commits must still validate
against the current application version. If restoring the initial non-Git file is
necessary, the owner should validate that private backup with the matching version
before replacing the active YAML atomically in the same directory.

## Retrieve the saved-plan JSON

Set a dedicated, high-entropy `PLANNER_EXPORT_TOKEN` in the private deployment
environment to enable `GET /api/v1/exports/projection`. It is disabled when unset
or empty. Provisioning/changing this environment setting requires the normal
owner-controlled service update; subsequent config syncs do not. Never reuse a
Git credential or the Lunch Money token.

An approved client sends `Authorization: Bearer <dedicated export credential>`.
It sends **no query parameters or body**. Store the credential in that client's
secret facility; do not put it in a URL, source file, shell history, or shared log.
The response is a fresh standard JSON attachment for the saved YAML and current
Lunch Money baseline, with no browser overrides or comparison results. The same
projection engine and typed export allowlist used by the browser POST create it.
Financial amounts are still sensitive even though source identifiers and private
labels are removed. Responses, including failures, use `Cache-Control: no-store`.
Disabled access returns 404, bad/missing credentials 401, supplied inputs 400, and
upstream/configuration/projection failures a sanitized 502.

Bind an authenticated client connection to **only** this GET operation. At an
already-approved TLS gateway, allow the exact path `/api/v1/exports/projection`
and method GET; deny every other path/method for that connection, including the
config, baseline, projection POST, and CSV routes. Forward the Authorization
header, disable response caching, and redact it from access logs. Do not expose
the whole application or publish a new port as part of this change. The export
token is checked only by this operation; it is **not** authentication for the
existing dashboard APIs. Existing browser JSON POST and CSV contracts are
unchanged and must remain behind the deployment's existing access boundary.

This repository makes the planner ready for a later private authenticated client.
Actual credential provisioning, private data access, gateway configuration,
service exposure, and deployment require separate owner-approved operations.

## Synthetic access-preservation validation

`npm test` covers ordinary sync failures, including inability to copy access
attributes. The separate `tests/posix-config-sync.ts` test requires root, Linux
`setpriv`, Python 3, and an ACL-capable temporary filesystem. Run
`sudo node --import tsx tests/posix-config-sync.ts` only in a disposable validation
environment, never on a production host. It copies public code/dependencies (no
private config) into a temporary directory, uses distinct numeric sync and service
identities, and verifies group access, file-specific ACL access, and rejection
when the operator cannot preserve the original group. It removes its fixtures.

After `npm run build`, run `node --import tsx tests/export-http.ts` to verify the
built standalone HTTP boundary with synthetic credentials and no upstream token.
It includes Content-Length and chunked GET bodies: Next omits GET body streams,
so the route rejects body-bearing framing headers before loading the baseline.

Browser sync acceptance uses only synthetic data:

```bash
npm test
node --import tsx tests/browser-sync-http.ts
```

Run the second command after `npm run build`, with Chromium installed (or set
`CHROMIUM_BINARY` to its executable). It starts a disposable built server and a
375px browser, mocks only upstream GitHub/Lunch Money responses, and exercises
keyboard sync, the real HTTP route, atomic write, baseline refresh, invalid YAML,
Git revert rollback, repeat sync, CSRF/input refusal and export-token separation.
The screenshot is written to `/tmp/planner-sync-mobile.png`; temporary service and
browser fixtures are removed. A synthetic example is shown below.

![Planner Config with successful sync at phone width](planner-config-mobile.png)

Independent review must cover the exact PR head before owner merge. Hosted Docker
validation is required if local Docker cannot build. Real credential provisioning,
private deployment, permission preflight and the first phone/VPN verification
remain owner operations after deployment; synthetic checks do not claim those ran.

## Private ChatGPT saved-plan tools

The optional `/mcp` endpoint lets a private ChatGPT connection ask about the saved
plan and compare prospective salaries without an export. It uses the same saved
configuration, fresh Lunch Money baseline, projection and fixed-salary Career
calculations as the planner. Browser edits are not visible to this connection.

| Tool | Arguments | Result |
| --- | --- | --- |
| `saved_plan_summary` | `{}` | Saved ages, inflation/tax assumptions, retirement assets and goal gap, depletion/end assets, completion, data dates and warning codes |
| `compare_career_scenarios` | `jobChangeAge`, `annualGrossSalaries` (1–5 numbers, CAD 0–1,000,000), optional `preferredRetirementAge` | For each salary, preferred-date funding and the first passing tested full-retirement date, or `not_found`/`unavailable` |

| `saved_plan_assumptions` | `topics`: any of `mortgages`, `spending`, `returns`, `benefits`, `inflation`, `targets`; optional `asOfMonth` | Resolved values, units and safe source/effective dates. Primary mortgages only; neutral investment items and spending period numbers. Dated rates default to the projection start month. Missing provenance is explicit. |
| `saved_projection_series` | `measures`, optional `mode` (`real` default or `nominal`), `fromYear`, `throughYear` | Up to 20 annual aggregate points with dates, age, partial-period and completion status; `nextYear` continues the selected range. |
| `fire_milestones` | `mode`: `goal` or `career`; optional retirement/grid/CPP controls and explicit `coast`/`barista` employment; career requires `jobChangeAge`, 1–5 `annualGrossSalaries` | Separate Coast, Barista and Full alternatives, preferred/later retirement endpoints, availability and first passing tested dates. Career optionally accepts explicit `risks` and `risk` terms. |
| `career_independence` | `jobChangeAge`, `retirementAge`; optional `strategy` (`accumulation` default or `barista`), gross cap and resolution | Whole-plan and living-cost gross/net thresholds at the exact supported monthly transition age; verified adjacent boundary and applicable baseline/stress paths. Defaults: CAD 500,000 annual cap and CAD 100 resolution. |
| `spending_capacity` | `periods`: 1–12 unique neutral numbers discovered from the spending assumptions | Monthly essentials, supported discretionary/total lifestyle, difference from configured spending, ages and constraint status. Only explicit retirement periods are eligible. |
| `risk_resilience` | `startMonth`, `shock`, `unemploymentMonths`, `recoveryMonths`; optional reemployment, spending reduction, matrix candidates, `includeMatrix`, `includeMitigations`, `detail` | Baseline/market/employment/combined outcomes, reserve gap and timing, investment draws/funding failures, retirement and ending margins. Optional monthly detail is paged with `nextMonth`. |

The series measure allowlist is `financialAssets`, `totalNetWorth`,
`grossCashInflow`, `netCashAvailable`, `essential`, `discretionary`, `tax`,
`liabilityCashPayment`, `actualContributions` and `totalOutflows`. These are the
existing chart/engine aggregates: gross cash inflow includes withdrawals, net cash
available subtracts tax, and total outflows uses the engine's cash-flow definition.
Annual flows cover only the reported period; balances are period-end. Real values
use the engine's inflation adjustment. No incomplete or partial period is filled.
Continue with `fromYear: nextYear`, retaining the other selections. Each page loads
a fresh saved baseline; compare its data dates when combining pages.

FIRE defaults to the saved retirement age, 12-month candidate spacing and unchanged
CPP. Supply Coast/Barista employment as `{mode: "gross_estimate",
annualGrossToday: ...}` or explicit `net_override` with annual net, taxable and
eligible earnings. Missing terms leave that alternative unavailable. Goal mode
can select `solveCoastIncome`; career mode uses explicit pay. Alternatives preserve
the saved spending schedule, inflation-indexed pay and personal saving (Coast
removes saving); no new match or workplace withholding is assumed. Expected and
resilient Full results are distinct. No selected risks means resilience is untested.

Risk controls retain the dashboard's fractions and month counts: shock 0–0.9,
unemployment 0–60 months and recovery 0–120 months. Defaults resume the configured
career, leave spending unchanged and test the supplied duration/shock as one matrix
cell. Explicit reemployment supports the same gross/net terms as FIRE. Matrix
arrays accept up to five unique values each. `detail` selects one scenario, an
optional `fromMonth` and 1–24 `months` (default 24); continue at `nextMonth` with the
same scenario controls. Missing events mean not observed, not guaranteed absence.
Reserve pressure is separate from insolvency, and balances after unpaid expenses
are conditional on leaving them unpaid. Mitigation intervention enums identify
spending cuts, hypothetical external cash, salary changes and retirement delay;
these alternatives are calculated only in memory.

All tools retain explicit unavailable/no-result states. Solver reasons containing
private labels are omitted; inspect the dashboard for detailed diagnostics. Large
assumption selections can hit the result limit; select fewer topics in that case.

Amounts are today's CAD; take-home is annual and saving amounts are monthly
averages over the job interval. The comparison defaults to the saved retirement
age and uses the existing illustrative Ontario 2026 gross-pay estimate, no new
workplace withholding or employer match, unchanged CPP multiplier, saved personal
saving/spending/return/reserve rules and inflation-indexed salary. The saved career
continues until the job change; the selected new job then continues to each tested
retirement date. It does not add saving, infer future employers, or test resilience.
The chronological grid starts one year after job change, includes the preferred
age and final endpoint, and ends at age 65 or the earlier plan horizon. A missing
or unavailable earlier check prevents a claim about the earliest passing date.
No passing tested date does not mean retirement is impossible outside that range.

Outputs allow only selected amounts, dates, enums and fixed explanations. They
exclude account/category identifiers, labels, raw transactions, provenance text,
configuration, YAML and exports. Warning codes refer back to the dashboard for
full context. The personal retirement goal and its gap are not a guarantee that
all monthly funding obligations pass. Career results separately apply the existing
whole-plan funding checks. What-ifs are calculated in memory and never saved.

### Settings and synthetic smoke test

The endpoint is disabled unless `PLANNER_MCP_ENABLED=true` and a nonempty
`PLANNER_MCP_TOKEN` are both set. The MCP token must differ from
`PLANNER_EXPORT_TOKEN`; reusing it disables MCP. Every HTTP method, discovery,
notification and tool call requires `Authorization: Bearer <MCP token>` before any
planner data access. The existing export token alone cannot access MCP, and the
MCP token does not unlock export, configuration or dashboard endpoints.

For a disposable synthetic service only, example settings are:

```dotenv
PLANNER_MCP_ENABLED=true
PLANNER_MCP_TOKEN=synthetic-demo-mcp-secret
PLANNER_EXPORT_TOKEN=synthetic-demo-export-secret
PLANNER_MCP_ORIGIN=
```

Keep real tokens server-side and out of `NEXT_PUBLIC_*`, command arguments,
configuration repositories and chat. Compose forwards these opt-in settings.
An absent Origin is accepted for server-to-server clients. An Origin header is
rejected unless it exactly matches `PLANNER_MCP_ORIGIN`; leave it empty unless the
verified client needs one. Never use `*`, `null`, or derive trust from the Host
header. Invalid Origin returns 403 even for unsupported methods.

Run the built-service acceptance test without any real upstream connection:

```sh
npm ci
npm run build
node --import tsx tests/mcp-http.ts
node --import tsx tests/export-http.ts
```

The MCP test creates temporary example YAML and synthetic Lunch Money responses,
blocks external fetches in its child service, and uses the SDK Streamable HTTP
client for initialize, discovery and both tools. It changes the synthetic baseline,
checks summary/export parity, verifies one baseline per comparison and unchanged
saved YAML/following summary, and checks refusals before any upstream read, safe
errors, no-store responses and log privacy. It removes its temporary files.

The transport is stateless Streamable HTTP with JSON responses. It supports
initialize, initialized notification, ping, tools/list and tools/call; it exposes
no resources, prompts, writes, sessions or open SSE stream. Authenticated GET and
DELETE return 405. Limits are an 8 KiB request, ten seconds to read the body, one
active MCP request per Node process (429 when busy), a shared 15-second upstream
read deadline, and the existing 30-second/two-million-simulated-month calculation
budget. Summary, chart and spending inverse checks use that budget too. Calculation deadlines are
checked between engine simulations, not by interrupting an individual simulation.
Tool data is limited to 16 KiB and the complete protocol response to 32 KiB.
No request bodies, credentials or financial amounts are logged or cached by MCP.

### Owner-controlled tunnel rollout and rollback

Implementation tests do not establish a live private connection. The owner must
perform rollout separately, following the current [Secure MCP Tunnel guide](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)
and the installed tunnel client's upstream-credential configuration. The endpoint
expects an upstream-injected `Authorization: Bearer` header containing the dedicated
MCP secret. Keep that secret in the tunnel client's supported secret/environment
reference, separate from its OpenAI control-plane key. Do not ask ChatGPT to supply
it as a tool argument, and do not use a generic HTTP-callout proxy for this service.

1. With synthetic data still active, bind the tunnel's HTTP MCP target to the exact
   private planner URL ending `/mcp`, with no query, path override or other HTTP
   targets. Restrict network/proxy access to this path; the application as a whole
   is not protected by the MCP token. Keep the planner off public ingress. Use
   loopback when colocated, or HTTPS on an approved private network.
2. Verify the tunnel's associated personal Platform organization and ChatGPT
   workspace belong only to the owner. Review their members, tunnel Read/Use
   permissions and custom-app sharing. An upstream bearer secret authenticates the
   tunnel client, not individual ChatGPT users: do not enable live data in a shared
   organization/workspace or share the custom app. Check that a non-owner account
   cannot discover or call the tunnel/app, and that direct unauthenticated access
   is refused. If owner-only access cannot be demonstrated, leave MCP disabled.
3. Run `tunnel-client doctor --profile <name> --explain`, check readiness/polling,
   select that tunnel in the owner's private ChatGPT custom MCP connection and
   verify exactly the eight tools above. Test a synthetic summary and salary
   comparison, wrong/missing upstream credentials, an export-token-only call and
   a disallowed Origin. Verify other planner paths are unreachable through this
   connection. Keep raw HTTP/body logging off on the client and reverse proxy.
4. Only after the owner approves these checks, activate the private saved plan
   and dedicated real credential. Record access-check results without financial
   values or secrets. Normal ChatGPT app logging/data handling still applies;
   the tunnel is private transport, not a promise that tool output is unrecorded.

Rollback: set `PLANNER_MCP_ENABLED=false`, remove its secret from the service and
upstream injection, and have the owner apply the service configuration change.
Disconnect the custom app/tunnel binding and verify `/mcp` returns 404 even with
the previous credential. This leaves saved configuration, browser behavior and
the separately protected export unchanged. No deployment or tunnel creation is
performed by this PR.
