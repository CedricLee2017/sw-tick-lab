import { planRtaCombos, type RtaComboRequest, type RtaComboOutcome } from "./rtaCombo";
import type { RtaDeckPlanProgress } from "./rtaDeckPlan";

self.onmessage = (e: MessageEvent<{ id: number; req: RtaComboRequest }>) => {
  const { id, req } = e.data;
  try {
    const out: RtaComboOutcome = planRtaCombos(req, (progress: RtaDeckPlanProgress) => {
      (self as unknown as Worker).postMessage({ id, progress });
    });
    (self as unknown as Worker).postMessage({ id, out });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
