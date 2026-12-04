"use client";

import { useEffect } from "react";
import DriverGetAppScreen from "@/components/driver/DriverGetAppScreen";
import { DRIVER_APP_ANDROID_URL, DRIVER_APP_IOS_URL, detectDriverDevice } from "@/lib/driverApp";

// The QR code on the driver sign-in screen lands here: each phone goes to its own store.
export default function GetDriverAppPage() {
  useEffect(() => {
    const device = detectDriverDevice();
    const target = device === "android" ? DRIVER_APP_ANDROID_URL : device === "ios" ? DRIVER_APP_IOS_URL : null;
    if (target) window.location.replace(target);
  }, []);

  return (
    <main className="flex min-h-[70vh] items-center justify-center px-4 py-10">
      <DriverGetAppScreen />
    </main>
  );
}
