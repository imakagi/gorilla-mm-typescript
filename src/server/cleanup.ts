import { execute, withTransaction } from './db';

export const LOG_RETENTION_HOURS = 48;

export async function runCleanup(): Promise<Record<string, unknown>> {
  const hours = LOG_RETENTION_HOURS;
  return withTransaction(async (conn) => {
    const r1 = await execute(
      `DELETE FROM chat_messages WHERE created_at < (NOW() - INTERVAL ${hours} HOUR)`,
      [],
      conn,
    );
    const r2 = await execute(
      `DELETE FROM notification_log WHERE created_at < (NOW() - INTERVAL ${hours} HOUR)`,
      [],
      conn,
    );
    const r3 = await execute('DELETE FROM sessions WHERE expires_at < NOW()', [], conn);
    const r4 = await execute(
      `UPDATE deals SET status = 'cancelled', updated_at = NOW()
       WHERE status IN ('proposed', 'accepted')
         AND deadline_at IS NOT NULL AND deadline_at < NOW()`,
      [],
      conn,
    );
    return {
      success: true,
      retention_hours: hours,
      chat_messages_purged: r1.affectedRows,
      notif_logs_purged: r2.affectedRows,
      expired_sessions: r3.affectedRows,
      deals_expired: r4.affectedRows,
      when: new Date().toISOString(),
    };
  });
}

// Room's 5%-chance opportunistic 48h purge.
export async function opportunisticCleanup(): Promise<void> {
  if (Math.floor(Math.random() * 20) !== 0) return;
  try {
    await execute(
      `DELETE FROM chat_messages WHERE created_at < (NOW() - INTERVAL ${LOG_RETENTION_HOURS} HOUR)`,
    );
    await execute(
      `DELETE FROM notification_log WHERE created_at < (NOW() - INTERVAL ${LOG_RETENTION_HOURS} HOUR)`,
    );
  } catch { /* legacy swallowed */ }
}
