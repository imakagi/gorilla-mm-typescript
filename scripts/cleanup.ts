import { runCleanup } from '../src/server/cleanup';
import { closePool } from '../src/server/db';

async function main(): Promise<void> {
  try {
    const report = await runCleanup();
    console.log(JSON.stringify(report));
  } catch (e) {
    console.error('[gorilla/cleanup]', (e as Error).message);
    console.log(JSON.stringify({ success: false, error: 'cleanup failed' }));
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}

void main();
