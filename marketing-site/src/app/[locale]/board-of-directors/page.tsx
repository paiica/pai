import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

// Retired as a standalone public page — PAII's organizational structure is
// now presented as Founder & President → International Advisory Board /
// Executive Leadership Team on /leadership, with no distinct "Board of
// Directors" tier shown publicly. Redirecting (not deleting the route)
// keeps any existing links or bookmarks working instead of 404ing.
export default async function BoardOfDirectorsRedirect() {
  const locale = await getLocale();
  redirect({ href: "/leadership", locale });
}
