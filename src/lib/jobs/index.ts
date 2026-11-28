import { registerAsrJobHandlers } from "./asrJobs";
import { registerExportJobHandlers } from "./exportJobs";
import { registerMediaJobHandlers } from "./mediaJobs";

let registered = false;

export function ensureJobsRegistered(): void {
  if (registered) return;
  registered = true;
  registerMediaJobHandlers();
  registerExportJobHandlers();
  registerAsrJobHandlers();
}
