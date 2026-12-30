import { notFound } from "next/navigation";
import { loadConfig } from "@/lib/config";
import { Simulator } from "@/components/Simulator";

export const dynamic = "force-dynamic";
export default function Page() {
  let simulated = false;
  try { simulated = loadConfig().simulated; } catch { /* hébergé sans jeton */ }
  if (!simulated) notFound();
  return <Simulator />;
}
