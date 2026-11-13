import { ButtonLink } from "@/components/ui";

export const metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <div className="pt-16 text-center">
      <p className="num text-6xl font-medium text-no">404</p>
      <h1 className="mt-2 text-xl font-medium">That line got pulled</h1>
      <p className="mt-1 text-sm text-mute">The bet, group or page you&apos;re after doesn&apos;t exist (or the link is off by a character).</p>
      <ButtonLink href="/" className="mt-6">
        Back home
      </ButtonLink>
    </div>
  );
}
