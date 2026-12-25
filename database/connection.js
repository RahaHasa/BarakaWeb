import PostgresDatabase from './postgres.js';

export default async function connectDatabase() {
  if (process.env.DATABASE_URL) {
    const db = new PostgresDatabase(process.env.DATABASE_URL);
    try {
      await db.initialize();
    } catch (error) {
      await db.close();
      throw error;
    }
    return db;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Production requires DATABASE_URL; local SQLite is only for development');
  }
  return (await import('./db.js')).default;
}
