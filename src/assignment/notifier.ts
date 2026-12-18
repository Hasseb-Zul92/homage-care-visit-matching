import { setTimeout as sleep } from "node:timers/promises";
import { InvalidInboxError, notify } from "../notify.ts";

export type SendFn = (email: string, message: string) => Promise<void>;

export interface DeliveryResult {
  delivered: boolean;
  attempts: number;
  error: string | null;
}

export const MAX_ATTEMPTS = 4;
const FIRST_RETRY_DELAY_MS = 100;

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

export async function deliver(email: string, message: string, send: SendFn = notify): Promise<DeliveryResult> {
  let error = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await send(email, message);
      return { delivered: true, attempts: attempt, error: null };
    } catch (caught) {
      error = describe(caught);
      // An invalid inbox never recovers; any other failure is treated as temporary.
      if (caught instanceof InvalidInboxError) {
        return { delivered: false, attempts: attempt, error };
      }
      if (attempt < MAX_ATTEMPTS) {
        await sleep(FIRST_RETRY_DELAY_MS * 2 ** (attempt - 1));
      }
    }
  }
  return { delivered: false, attempts: MAX_ATTEMPTS, error };
}
