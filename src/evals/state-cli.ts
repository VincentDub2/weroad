import { compareState } from "./state";

async function main() {
  const args = process.argv.slice(2);
  const live = args[0] === "--live";
  if (live) args.shift();
  if (args.length > 1 || (live && !args.length)) throw new Error("Choose all or one conversation ID");
  const report = await compareState(args[0], live);
  console.log(JSON.stringify(report, null, 2));
  if (report.trials.some(t => t.turns.some(turn => !turn.exact)) ||
      report.control?.turns.some(turn => turn.issues.length)) process.exitCode = 1;
}

main().catch((error: unknown) => {
  const known = error instanceof Error && /^(Choose all|Missing AI_GATEWAY_API_KEY)/.test(error.message);
  console.error(known ? error.message : "State comparison failed before reporting.");
  process.exitCode = 1;
});
