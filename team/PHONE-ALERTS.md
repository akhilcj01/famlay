# Phone alerts: one-time setup

The app sends betting alerts (tonight's picks, a pick ruled out, live spots, how the picks did, price
alerts, slips) as phone notifications. Two things make that work: push keys in Vercel (done by
Claude with your OK) and an outside scheduler that calls the app every 15 minutes, because the free
Vercel plan only runs its own jobs once a day. The scheduler is free.

## 1. The scheduler (cron-job.org, free)

1. Sign up at https://cron-job.org (free) and click **Create cronjob**.
2. **URL**: `https://famlay.vercel.app/api/cron/notifications`
3. **Schedule**: every 15 minutes.
4. **Advanced**, then **Headers**: add one header.
   - Key: `Authorization`
   - Value: `Bearer ` followed by the value of `CRON_SECRET` (Vercel, project `callit`, Settings, Environment Variables, `CRON_SECRET`, the eye icon).
5. **Request method**: GET. Save.

The job's history should show status 200. Without the header it shows 401, and nothing runs.

Most passes do nothing and leave the database asleep; see team/COSTS.md for the awake-time budget.

## 2. On the phone

- iPhone: open famlay.vercel.app in Safari, Share, **Add to Home Screen**, open it from the Home
  Screen, sign in, go to Inbox and turn on notifications. (Apple only lets a Home Screen app get them.)
- Android or a computer: open the site, go to Inbox and turn on notifications.
- Settings, Betting alerts: switch off any kind you do not want.

## What comes when

| Alert | When | Limit |
|---|---|---|
| Tonight's picks | Two hours before the first game, 16:00 Eastern at the latest | Once a day, only lines Fam rates above the price |
| Pick ruled out | A player in those picks listed out or doubtful before his game | Once per player |
| Live spot | A player in a live game well ahead of the live price from where he stands (15+ past games, 15 points or more over the price) | One a game, two a night |
| How the picks did | About 09:00 Eastern, after the morning grading | Once a day |
| Price alert, slip | When a price you asked for posts, or a slip you logged is up, won or lost | As they happen |

At most six betting pushes a day, separate from the two a day from friends. Live and price alerts
can come until 01:00 local time; after that they stay in the Inbox instead of arriving in the morning.
Everything is also in the Inbox.
