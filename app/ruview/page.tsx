import { redirect } from "next/navigation";

/** @deprecated Use `/wifi-densepose`. */
export default function RuViewLegacyRedirect() {
  redirect("/wifi-densepose");
}
