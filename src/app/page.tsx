import { Badge } from "@/components/ui/badge";

export default function Home() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <Badge variant="secondary">Prototype</Badge>
      <h1 className="text-4xl font-semibold tracking-tight">WeRoad trip search</h1>
    </main>
  );
}
