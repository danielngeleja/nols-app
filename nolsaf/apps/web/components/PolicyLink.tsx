"use client";

import React from "react";
import NextLink from "next/link";
import { usePathname } from "next/navigation";

/** The policies each workspace can open inside its own frame. Any other one opens on its public address. */
const INSIDE: Record<string, readonly string[]> = {
  "/admin": ["/terms", "/privacy", "/cookies-policy", "/verification-policy", "/cancellation-policy", "/driver-disbursement-policy", "/property-owner-disbursement-policy", "/disbursement-policy"],
  "/owner": ["/terms", "/privacy", "/cookies-policy", "/verification-policy", "/cancellation-policy", "/driver-disbursement-policy", "/property-owner-disbursement-policy"],
  "/driver": ["/terms", "/privacy", "/cookies-policy", "/verification-policy", "/cancellation-policy", "/driver-disbursement-policy"],
};

function getPolicyBasePath(pathname: string | null): string {
  return Object.keys(INSIDE).find((base) => pathname?.startsWith(`${base}/`)) ?? "";
}

function resolveHref(href: string, basePath: string) {
  if (!basePath) return href;
  if (!href.startsWith("/")) return href;

  const match = href.match(/^([^?#]*)(.*)$/);
  const path = match?.[1] ?? href;
  const suffix = match?.[2] ?? "";

  if (!INSIDE[basePath].includes(path)) return href;
  if (href.startsWith(basePath + "/")) return href;

  return `${basePath}${path}${suffix}`;
}

type Props = React.ComponentProps<typeof NextLink>;

export default function PolicyLink(props: Props) {
  const pathname = usePathname();
  const basePath = getPolicyBasePath(pathname);

  const { href, ...rest } = props;

  if (typeof href !== "string") {
    return <NextLink href={href} {...rest} />;
  }

  const resolved = resolveHref(href, basePath);
  return <NextLink href={resolved} {...rest} />;
}
