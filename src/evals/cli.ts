import { runSuite } from "./runner";

async function main() {
  const args = process.argv.slice(2);
  if (["--pilot", "--faq", "--benchmark", "--judge"].includes(args[0])) {
    const name = args[1] ?? (args[0] === "--judge" ? "pilot" : args[0].slice(2));
    if (args.length > 2 || !/^[a-zA-Z0-9_-]+$/.test(name)) throw new Error("Choose a simple run name.");
    const dir = "eval-results/" + name;
    if (args[0] === "--judge") return (await import("./judge")).judgeRun(dir);
    const { pilot, benchmark, faqCases } = await import("./scenarios");
    const cases = args[0] === "--faq" ? faqCases : args[0] === "--pilot" ? pilot : benchmark;
    return (await import("./pilot")).runBenchmark(dir, cases);
  }
  const live = args[0] === "--live";
  const report = await runSuite(live ? args[1] ?? "" : undefined);
  const { summary, unrun } = report;
  if (args.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(report.mode, report.referenceDate, report.model, "prompt", report.promptRevision);
    console.log("Per-turn limits", report.limits);
    console.log(summary.passed + "/" + summary.trials, "trials passed,", summary.passedTurns + "/" + summary.turns,
      "steps passed,", summary.skippedSteps, "skipped");
    for (const [area, score] of Object.entries(summary.checks)) {
      console.log(area, score.passed + "/" + score.total);
    }
    const { first, cumulative, total } = summary.recall;
    if (total) console.log("Passage recall", first + "/" + total, "first query,", cumulative + "/" + total, "cumulative");
    console.log(summary.latencyMs, "ms,", summary.modelCalls, "model calls, token usage", summary.usage ?? "unknown",
      "estimated USD", summary.estimatedUSD ?? "unknown");
    console.log("Release blockers", summary.blockers);
    for (const trial of report.trials) {
      trial.turns.forEach((turn, i) => {
        for (const issue of turn.issues) console.log(trial.id, i + 1, issue.stage, issue.detail, issue.blocker ?? "");
      });
    }
    if (unrun.live.length) console.log(unrun.reason, unrun.live.join(", "));
    console.log("Unrun checks", unrun.checks.join(", "));
  }
  if (!summary.trials || summary.passed !== summary.trials) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error && /^(Choose |Benchmark |Judge |EEXIST|ENOENT)/.test(error.message) ? error.message : "Evaluation failed before reporting.");
  process.exitCode = 1;
});
