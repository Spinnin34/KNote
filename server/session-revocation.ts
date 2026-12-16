import { getDatabase, hasMongoConfiguration } from './mongodb.js';

interface Revocation { _id: string; before: number; updatedAt: Date }

/** Sessions of this person opened up to `before` (seconds) stop working. */
export async function revokeSessions(subject: string, before: number): Promise<void> {
  const database = await getDatabase();
  await database.collection<Revocation>('session_revocations').updateOne(
    { _id: subject }, { $max: { before }, $set: { updatedAt: new Date() } }, { upsert: true },
  );
}

export async function isSessionRevoked(subject: string, issuedAt: number): Promise<boolean> {
  if (!hasMongoConfiguration()) return false;
  try {
    const revocation = await (await getDatabase()).collection<Revocation>('session_revocations').findOne({ _id: subject });
    return revocation !== null && issuedAt <= revocation.before;
  } catch {
    // Without the database there is no workspace to protect, and the profile alone should not sign everyone out.
    return false;
  }
}
