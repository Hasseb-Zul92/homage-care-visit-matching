import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { bookSlot } from "../../src/assignment/calendar.ts";
import { createApp } from "../../src/app.ts";
import { sgtToUtc } from "../../src/lib/time.ts";
import { CareProfessionalModel } from "../../src/models/careProfessional.ts";
import { CareRecipientModel } from "../../src/models/careRecipient.ts";
import { VisitModel } from "../../src/models/visit.ts";

export interface TestApp {
  post(path: string, body: unknown, tenant?: string): Promise<{ status: number; body: any }>;
  get(path: string): Promise<{ status: number; text: string }>;
  close(): Promise<void>;
}

export async function startTestApp(...appArguments: Parameters<typeof createApp>): Promise<TestApp> {
  const server = createApp(...appArguments).listen(0);
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    async post(path, body, tenant) {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (tenant) headers["X-Tenant-Id"] = tenant;
      const response = await fetch(baseUrl + path, { method: "POST", headers, body: JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    },
    async get(path) {
      const response = await fetch(baseUrl + path);
      return { status: response.status, text: await response.text() };
    },
    async close() {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}

const everywhere = { crossOrganization: true };

// Adds a visit for an existing care recipient; with a care professional it is "informed".
export async function addVisit(input: {
  code: string;
  careRecipient: string;
  date: string;
  from: string;
  to: string;
  careProfessional?: string;
}): Promise<void> {
  const recipient = await CareRecipientModel.findOne({ code: input.careRecipient }).setOptions(everywhere).orFail();
  const professional = input.careProfessional
    ? await CareProfessionalModel.findOne({ code: input.careProfessional }).setOptions(everywhere).orFail()
    : null;

  const visit = await VisitModel.create({
    organizationId: recipient.organizationId,
    code: input.code,
    careRecipientId: recipient._id,
    careProfessionalId: professional?._id ?? null,
    status: professional ? "informed" : "unassigned",
    startAt: sgtToUtc(input.date, input.from),
    endAt: sgtToUtc(input.date, input.to),
    services: recipient.carePlan.services,
  });

  if (professional) {
    await bookSlot(professional._id, { visitId: visit._id, startAt: visit.startAt, endAt: visit.endAt });
  }
}
