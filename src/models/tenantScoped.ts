import type { MongooseQueryMiddleware, Query, Schema } from "mongoose";

const GUARDED_OPERATIONS: MongooseQueryMiddleware[] = [
  "find",
  "findOne",
  "findOneAndUpdate",
  "findOneAndDelete",
  "findOneAndReplace",
  "countDocuments",
  "distinct",
  "updateOne",
  "updateMany",
  "deleteOne",
  "deleteMany",
  "replaceOne",
];

// Refuses any query that does not filter by organizationId, so a forgotten filter is an
// error instead of a data leak. Opt out with .setOptions({ crossOrganization: true }).
export function tenantScoped(schema: Schema): void {
  schema.pre(GUARDED_OPERATIONS, { document: false, query: true }, function (this: Query<unknown, unknown>) {
    if (this.getOptions().crossOrganization === true) return;
    if (this.getFilter().organizationId == null) {
      throw new Error(
        `${this.model.modelName}: query without organizationId refused. ` +
          "Filter by organizationId, or opt out with setOptions({ crossOrganization: true }).",
      );
    }
  });

  schema.pre("aggregate", function () {
    const firstStage = this.pipeline()[0] as { $match?: { organizationId?: unknown } } | undefined;
    if (firstStage?.$match?.organizationId == null) {
      throw new Error("Aggregation refused: the first stage must $match on organizationId.");
    }
  });
}
