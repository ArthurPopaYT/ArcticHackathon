import { redirect } from "next/navigation";

// /individuals was a second copy of the scanner on "/". Keep old links working.
export default function IndividualsPage() {
  redirect("/");
}
