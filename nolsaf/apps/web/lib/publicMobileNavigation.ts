export function isSharedTripPage(pathname: string) {
  return pathname === "/share/trip" || pathname.startsWith("/share/trip/");
}

/** One event's own page. It stands alone, without the site's menus, so a guest keeps to choosing a stay. */
export function isEventPage(pathname: string) {
  return /^\/public\/events\/[^/]+/.test(pathname);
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
    isEventPage(pathname) ||
    isSharedTripPage(pathname)
  );
}
