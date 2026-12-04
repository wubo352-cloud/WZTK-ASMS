import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';

import { fetchIssueReminders } from '../shared/api/client';

export function AssignmentReminderLink({ refreshKey }: { refreshKey: number }) {
  const location = useLocation();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let request: AbortController | undefined;

    async function refresh() {
      if (document.hidden || (request && !request.signal.aborted)) return;
      const controller = new AbortController();
      request = controller;
      try {
        const reminders = await fetchIssueReminders(controller.signal);
        if (!controller.signal.aborted) {
          setUnread(
            reminders.filter(
              ({ kind, read_at }) => kind === 'ASSIGNED' && !read_at,
            ).length,
          );
        }
      } catch {
        // The reminders page still offers a direct way to refresh and show errors.
      } finally {
        if (request === controller) request = undefined;
      }
    }

    void refresh();
    const interval = window.setInterval(() => void refresh(), 45_000);
    const onVisible = () => void refresh();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      request?.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [location.key, refreshKey]);

  return (
    <NavLink
      to="/follow-up"
      aria-label={unread ? `提醒，${unread} 条未读分派` : undefined}
    >
      提醒
      {unread > 0 && (
        <span className="assignment-reminder-count" aria-hidden="true">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </NavLink>
  );
}
