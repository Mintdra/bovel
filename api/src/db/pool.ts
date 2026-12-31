import { Pool } from 'pg';

export function createPool(connectionString: string): Pool {
  const pool = new Pool({ connectionString });
  pool.on('error', (error) => {
    console.error('Postgres pool error:', error.message);
  });
  return pool;
}
