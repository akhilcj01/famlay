import { ButtonLink } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="pt-16 text-center">
      <p className="num text-6xl font-black text-no">404</p>
      <p className="mt-2 text-mute">That line got pulled.</p>
      <ButtonLink href="/" className="mt-6">
        Back home
      </ButtonLink>
    </div>
  );
}
