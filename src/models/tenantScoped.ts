// The safety net for the "pool" tenant model.
//
// All organizations share the same collections, and each record carries the id of the
// organization that owns it. That only keeps organizations apart if EVERY query filters
// on organizationId, and a filter is easy to forget. This plugin turns a forgotten filter
// into an error instead of a data leak: a query on a protected collection that does not
// name an organization is refused before it reaches the database.
//
// A query that really must look across organizations has to say so explicitly:
//
//     Model.find({ ... }).setOptions({ crossOrganization: true })
//
// which makes every such exception easy to find in a code review.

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

  // Aggregations have no filter object; require the pipeline to start by selecting one
  // organization.
  schema.pre("aggregate", function () {
    const firstStage = this.pipeline()[0] as { $match?: { organizationId?: unknown } } | undefined;
    if (firstStage?.$match?.organizationId == null) {
      throw new Error("Aggregation refused: the first stage must $match on organizationId.");
    }
  });
}
