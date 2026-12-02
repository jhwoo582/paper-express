import type { Metadata } from "next";
import EvalApp from "@/components/EvalApp";

export const metadata: Metadata = { title: "Evaluation · Paper Express" };

export default function EvalPage() {
  return <EvalApp />;
}
