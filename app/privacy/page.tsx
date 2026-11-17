import { LegalPage } from "@/components/Legal";
import { APP } from "@/lib/config";

export const metadata = { title: "Privacy", description: `${APP.name} privacy policy` };

export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy" updated="November 14, 2026">
      <section>
        <h2>What we collect</h2>
        <ul>
          <li>Account: email, username and a salted password hash (we never store your password). Your avatar is a monogram made from your username; we don't collect a photo.</li>
          <li>Activity: bets you create, picks, settlements, votes, badges and debts you mark paid.</li>
          <li>Technical: a session cookie to keep you signed in, IP address for rate limiting, and basic server logs.</li>
          <li>The hour you lock a pick (to power features like badges and suggestions).</li>
        </ul>
      </section>
      <section>
        <h2>How we use it</h2>
        <ul>
          <li>To run the app: ledgers, leaderboards, rivalries, Wrapped and suggestions.</li>
          <li>Bet descriptions you type may be sent to our AI provider (OpenAI) to generate lines and odds. We don&apos;t send your email or password.</li>
          <li>We don&apos;t sell your data or show third-party ads.</li>
        </ul>
      </section>
      <section>
        <h2>Who can see what</h2>
        <p>
          Bets are visible to anyone with the link. Groups are visible to their members. Your profile, record and badges are visible to people you bet with.
          Shared Wrapped cards are public to whoever has the link.
        </p>
      </section>
      <section>
        <h2>Cookies</h2>
        <p>We use one essential, httpOnly session cookie. No tracking cookies.</p>
      </section>
      <section>
        <h2>Product analytics</h2>
        <p>
          We use PostHog to see how the app is used so we can improve it: which screens are opened, which buttons are tapped, and events such as a bet being
          created or settled. These are tied to a random account id. We do not send your email, username, date of birth, the text of your bets, the names on
          them, or any stake. Page addresses are reduced to their shape (for example /b/:slug) and share links are never sent. Screen recordings, where
          enabled, mask all text and inputs. Analytics uses your browser&apos;s local storage, not cookies, and honors Do Not Track.
        </p>
      </section>
      <section>
        <h2>Your choices</h2>
        <p>You can ask us to export or delete your account and data. Deleting an account removes your picks from friends&apos; ledgers.</p>
      </section>
    </LegalPage>
  );
}
