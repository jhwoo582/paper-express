import type { Metadata } from "next";
import ReviewApp from "@/components/ReviewApp";

export const metadata: Metadata = { title: "Review · Paper Express" };

export default function ReviewPage() {
  return <ReviewApp />;
}
