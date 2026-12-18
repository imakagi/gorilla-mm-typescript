import { execute, type Db } from './db';
import { mbSubstr } from './http';

export async function appNotify(
  userId: number,
  kind: string,
  title: string,
  body: string | null = null,
  link: string | null = null,
  conn?: Db,
): Promise<boolean> {
  if (userId <= 0 || kind === '' || title === '') return false;
  try {
    await execute(
      'INSERT INTO notifications (user_id, kind, title, body, link) VALUES (?, ?, ?, ?, ?)',
      [
        userId,
        mbSubstr(kind, 0, 24),
        mbSubstr(title, 0, 160),
        body !== null ? mbSubstr(body, 0, 500) : null,
        link !== null ? mbSubstr(link, 0, 255) : null,
      ],
      conn,
    );
    return true;
  } catch (e) {
    console.error('[gorilla] app_notify suppressed:', (e as Error).message);
    return false;
  }
}
