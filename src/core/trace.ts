import type { ReasonCode, TraceEvent, TraceVerdict } from "../types.js";

/**
 * Collects TraceEvent records for one verification run (R8).
 * Every step must be emitted, even if an earlier step failed and later steps
 * are marked "skip".
 */
export class TraceEmitter {
  private readonly events: TraceEvent[] = [];

  constructor(private readonly clock: () => number = Date.now) {}

  emit(
    step: string,
    verdict: TraceVerdict,
    code?: ReasonCode,
    details?: Record<string, unknown>,
  ): TraceEvent {
    const event: TraceEvent = {
      ts: this.clock(),
      step,
      verdict,
      ...(code !== undefined ? { code } : {}),
      ...(details !== undefined ? { details } : {}),
    };
    this.events.push(event);
    return event;
  }

  list(): TraceEvent[] {
    return [...this.events];
  }
}
