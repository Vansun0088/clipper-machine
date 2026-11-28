import { registerAsrJobHandlers } from "./asrJobs";
import { registerExportJobHandlers } from "./exportJobs";
import { registerHighlightJobHandlers } from "./highlightJobs";
import { registerMediaJobHandlers } from "./mediaJobs";

export function ensureJobsRegistered(): void {
  registerMediaJobHandlers();
  registerExportJobHandlers();
  registerAsrJobHandlers();
  registerHighlightJobHandlers();
}
