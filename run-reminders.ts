// Daily job: node --env-file=.env scripts/run-reminders.ts   (e.g. from system cron or a Docker scheduler).
// Deliberately NOT an HTTP endpoint: nothing on the internet can trigger it.
import { runReminders } from "../src/modules/analytics/reminders.ts";

runReminders().then((r) => { console.log(JSON.stringify({ at: new Date().toISOString(), ...r })); process.exit(0); }).catch((e) => { console.error("reminders failed", e); process.exit(1); });
