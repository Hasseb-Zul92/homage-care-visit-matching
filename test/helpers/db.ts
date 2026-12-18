import mongoose from "mongoose";

// Tests use their own database so they never touch the data the running app serves.
export async function connectTestDb(): Promise<void> {
  const appUrl = process.env.MONGO_URL ?? "mongodb://localhost:27017/app";
  await mongoose.connect(process.env.MONGO_TEST_URL ?? appUrl.replace(/\/[^/]*$/, "/app_test"));
  await mongoose.connection.dropDatabase();
}

export async function disconnectTestDb(): Promise<void> {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
