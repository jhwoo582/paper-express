import type { Metadata } from "next";
import AskApp from "@/components/AskApp";

export const metadata: Metadata = { title: "Ask · Paper Express" };

export default function AskPage() {
  return <AskApp />;
}
