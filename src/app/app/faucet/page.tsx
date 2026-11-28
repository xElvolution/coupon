import { redirect } from "next/navigation";

/** assets now live in the Deposit sheet */
export default function Page() {
  redirect("/app?deposit=1");
}
