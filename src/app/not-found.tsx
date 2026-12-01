import Link from "next/link";
import { Compass } from "lucide-react";
import { Card, Container, cls } from "@/components/ui";

export const metadata = { title: "Page not found · Acumen" };

export default function NotFound() {
  return (
    <Container className="max-w-md py-16">
      <Card>
        <div className="flex flex-col items-center gap-4 text-center">
          <Compass className="h-10 w-10 text-brand" aria-hidden />
          <div>
            <h1 className="text-2xl font-bold text-ink">Page not found</h1>
            <p className="mt-2 text-sm text-muted">This link is broken or the page has moved. Check the address, or head back to the start.</p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:flex-row">
            <Link href="/" className={`${cls.btn} ${cls.primary} flex-1`}>Home</Link>
            <Link href="/dashboard" className={`${cls.btn} ${cls.secondary} flex-1`}>Dashboard</Link>
          </div>
        </div>
      </Card>
    </Container>
  );
}
