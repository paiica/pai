import { createNavigation } from "next-intl/navigation";
import { routing } from "./routing";

// Locale-aware replacements for next/link, useRouter, usePathname, redirect —
// every internal link should import these instead of the plain next/*
// versions so navigation preserves the active locale automatically.
// For hrefs that may be external or come from the CMS, use
// @/components/LocaleLink, which prefixes only internal paths.
export const { Link, redirect, usePathname, useRouter, getPathname } = createNavigation(routing);
