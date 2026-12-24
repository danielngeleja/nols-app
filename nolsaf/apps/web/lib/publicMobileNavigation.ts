export function isSharedTripPage(pathname: string) {
  return pathname === "/share/trip" || pathname.startsWith("/share/trip/");
}

/** One event's own page. It stands alone, without the site's menus, so a guest keeps to choosing a stay. */
export function isEventPage(pathname: string) {
  return /^\/public\/events\/[^/]+/.test(pathname);
}

/** Public pages with one job and a frame of their own: no site menu above, no footer below. */
export function standsAlonePage(pathname: string) {
  return isEventPage(pathname) || pathname === "/public/request-a-visit";
}

export function hidesPublicMobileNavigation(pathname: string) {
  return (
    pathname.startsWith("/admin") ||
    pathname.startsWith("/owner") ||
    pathname.startsWith("/driver") ||
    pathname.startsWith("/agent") ||
    pathname === "/sales" ||
    pathname.startsWith("/sales/") ||
    pathname.startsWith("/menu/") ||
    pathname.startsWith("/public/sales-partner/") ||
    pathname === "/account/agent" ||
    pathname.startsWith("/account/agent/") ||
    pathname === "/nrms" ||
    pathname.startsWith("/nrms/") ||
    standsAlonePage(pathname) ||
    isSharedTripPage(pathname)
  );
}
