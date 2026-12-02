"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { StateBlock } from "@/components/ui";

/** The single workspace FAQ lived here; FAQs are now listed with the documents. */
export default function FaqRedirect() {
  const router = useRouter();
  useEffect(() => router.replace("/knowledge?type=faq"), [router]);
  return <StateBlock state="loading" title="Opening the knowledge base" />;
}
