import { LinkingOptions, NavigationContainer, DefaultTheme, getStateFromPath, useNavigationContainerRef } from "@react-navigation/native";
import { recordScreen } from "@nolsaf/native-ui";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import * as Notifications from "expo-notifications";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { PendingBookingsCart } from "../components/PendingBookingsCart";
import { webOrigin } from "../lib/webOrigin";
import { AccountScreen } from "../screens/AccountScreen";
import { AccountPreferencesScreen } from "../screens/AccountPreferencesScreen";
import { KaribuStoryScreen } from "../screens/KaribuStoryScreen";
import { PrivacyDataScreen } from "../screens/PrivacyDataScreen";
import { AccountResourcesScreen } from "../screens/AccountResourcesScreen";
import { HelpTopicScreen } from "../screens/HelpTopicScreen";
import { PolicyPartScreen } from "../screens/PolicyPartScreen";
import { PolicyScreen } from "../screens/PolicyScreen";
import { AccountSecurityScreen } from "../screens/AccountSecurityScreen";
import { BusinessAccessScreen } from "../screens/BusinessAccessScreen";
import { AddTransportScreen } from "../screens/AddTransportScreen";
import { RidePaymentScreen } from "../screens/RidePaymentScreen";
import { BookingPaymentScreen } from "../screens/BookingPaymentScreen";
import { BookingReviewScreen } from "../screens/BookingReviewScreen";
import { CancelBookingScreen } from "../screens/CancelBookingScreen";
import { CancellationDetailScreen } from "../screens/CancellationDetailScreen";
import { MoveStayScreen } from "../screens/MoveStayScreen";
import { MyCancellationsScreen } from "../screens/MyCancellationsScreen";
import { CostCalculatorScreen } from "../screens/CostCalculatorScreen";
import { ForgotPasswordScreen } from "../screens/ForgotPasswordScreen";
import { LoginScreen } from "../screens/LoginScreen";
import { MyBookingsScreen } from "../screens/MyBookingsScreen";
import { MyRidesScreen } from "../screens/MyRidesScreen";
import { MyToursScreen } from "../screens/MyToursScreen";
import { NotificationsScreen } from "../screens/NotificationsScreen";
import { OnboardingScreen } from "../screens/OnboardingScreen";
import { PaymentsScreen } from "../screens/PaymentsScreen";
import { ProfileCompletionScreen } from "../screens/ProfileCompletionScreen";
import { sendHeldHome } from "../near/homeRequest";
import { todayIso } from "../nolscope/trip";
import { FindHomeScreen } from "../screens/FindHomeScreen";
import { HomeRequestScreen } from "../screens/HomeRequestScreen";
import { NearStaysScreen } from "../screens/NearStaysScreen";
import { PlaceFinderScreen } from "../screens/PlaceFinderScreen";
import { PropertyDetailScreen } from "../screens/PropertyDetailScreen";
import { PropertyVerificationScreen } from "../screens/PropertyVerificationScreen";
import { NrmsMenuScreen } from "../screens/NrmsMenuScreen";
import { RegisterScreen } from "../screens/RegisterScreen";
import { RideDetailScreen } from "../screens/RideDetailScreen";
import { SavedPropertiesScreen } from "../screens/SavedPropertiesScreen";
import { SearchScreen } from "../screens/SearchScreen";
import { SafetyCenterScreen } from "../screens/SafetyCenterScreen";
import { TourDetailScreen } from "../screens/TourDetailScreen";
import { TourOperatorScreen } from "../screens/TourOperatorScreen";
import { TourBookingPaymentScreen } from "../screens/TourBookingPaymentScreen";
import { TourBookingReviewScreen } from "../screens/TourBookingReviewScreen";
import { TourPackageDetailScreen } from "../screens/TourPackageDetailScreen";
import { TourPackagesScreen } from "../screens/TourPackagesScreen";
import { TravellerGroupsScreen } from "../screens/TravellerGroupsScreen";
import { GroupStayDepositPaymentScreen } from "../screens/GroupStayDepositPaymentScreen";
import { GroupStayDetailScreen } from "../screens/GroupStayDetailScreen";
import { GroupStayRequestScreen } from "../screens/GroupStayRequestScreen";
import { MyGroupStaysScreen } from "../screens/MyGroupStaysScreen";
import { VerifiedStaysScreen } from "../screens/VerifiedStaysScreen";
import { EventScreen } from "../screens/EventScreen";
import { EventTicketsScreen } from "../screens/EventTicketsScreen";
import { EventsScreen } from "../screens/EventsScreen";
import { LongStaysScreen } from "../screens/LongStaysScreen";
import { LongStayBookingScreen } from "../screens/LongStayBookingScreen";
import { LongStayIdentityScreen } from "../screens/LongStayIdentityScreen";
import { LongStayReservationScreen } from "../screens/LongStayReservationScreen";
import { MyLongStaysScreen } from "../screens/MyLongStaysScreen";
import { colors } from "../theme";
import { EVENT_LINKS, websiteOnly } from "./links";
import { RootStackParamList } from "./types";
import { notificationIdFromResponse, registerPushDevice } from "../notifications/pushNotifications";

const Stack = createNativeStackNavigator<RootStackParamList>();

// Lets a shared invite link (https://<web-origin>/register?ref=CUSTOMER-123 or
// nolsaf://register?ref=CUSTOMER-123) open the app straight to the Register
// screen with the referral code attached. Accept both public web hosts even if
// EXPO_PUBLIC_WEB_URL names only one of them.
//
// The property certificate link the API prints into QR codes carries the signed token as
// `?t=`, and the web page also accepts `?token=`, so both spellings map onto the same
// screen param here.
/** Opens a page the app does not have on the website instead. */
function onWebsite(url: string | null): boolean {
  const page = websiteOnly(url);
  if (page) void WebBrowser.openBrowserAsync(page).catch(() => undefined);
  return Boolean(page);
}

const linking: LinkingOptions<RootStackParamList> = {
  prefixes: [...new Set(["nolsaf://", webOrigin(), "https://nolsaf.com", "https://www.nolsaf.com"])],
  config: {
    // Going back from a link lands on the home page.
    initialRouteName: "Onboarding",
    screens: {
      Register: "register",
      ...EVENT_LINKS,
      PropertyVerification: {
        path: "verify/property",
        parse: { token: (value: string) => value },
        stringify: { token: (value: string) => value }
      }
    }
  },
  getInitialURL: async () => {
    // The opening link must never keep the app from starting.
    const url = await Promise.race([Linking.getInitialURL(), new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000))]);
    return onWebsite(url) ? null : url;
  },
  subscribe: (listener) => {
    const links = Linking.addEventListener("url", ({ url }) => { if (!onWebsite(url)) listener(url); });
    return () => links.remove();
  },
  getStateFromPath: (path, options) => {
    // React Navigation matches query params by name, so rewrite the short `t=` the QR
    // code uses into the `token=` the screen expects before the default parser runs.
    const normalized = /^\/?verify\/property\b/.test(path)
      ? path.replace(/([?&])t=/, "$1token=")
      : path;
    return getStateFromPath(normalized, options);
  }
};

const navigationTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: colors.surface,
    primary: colors.primary,
    card: colors.surface,
    text: colors.ink,
    border: colors.border
  }
};

/** Pages with a cart of their own, or where the floating one would cover what is read. */
/** A finger that moves the map must not also swipe the page away. */
const MAP_PAGE = { gestureEnabled: false } as const;
const NO_CART = new Set(["Search", "BookingPayment", "TourBookingPayment", "GroupStayDeposit", "TravellerGroups", "BusinessAccess", "LongStays", "VerifiedStays", "PlaceFinder", "NearStays", "FindHome", "HomeRequest", "Account", "CostCalculator", "ProfileCompletion", "PrivacyData", "AccountPreferences", "KaribuStory", "MyCancellations", "CancelBooking", "CancellationDetail", "MoveStay"]);

export function AppNavigator() {
  const { status, user, token } = useAuth();
  const navigationRef = useNavigationContainerRef<RootStackParamList>();
  const [hidePendingCart, setHidePendingCart] = useState(false);
  const updateCartVisibility = () => {
    const route = navigationRef.getCurrentRoute()?.name;
    recordScreen(route);
    setHidePendingCart(NO_CART.has(String(route)));
  };
  const pendingPushId = useRef<number | null>(null);
  const handledPushResponse = useRef<string | null>(null);
  const registrationComplete = user?.registrationStatus === "COMPLETE" || Boolean(
    String(user?.fullName || user?.name || "").trim() && String(user?.email || "").trim() && String(user?.phone || "").trim()
  );
  const needsRegistrationCompletion = status === "authenticated" && !registrationComplete;

  useEffect(() => {
    if (status !== "authenticated" || !registrationComplete || !token) return;
    let current = true;
    void registerPushDevice(token, () => current).catch((error) => {
      console.warn("[push] device registration failed", error);
    });
    return () => { current = false; };
  }, [status, registrationComplete, token]);

  // A home they asked for before they had an account goes to our team the moment they have one.
  useEffect(() => {
    if (status !== "authenticated" || !registrationComplete || !token) return;
    let current = true;
    void sendHeldHome(token, todayIso()).then((sent) => { if (sent && current && navigationRef.isReady()) navigationRef.navigate("HomeRequest"); });
    return () => { current = false; };
  }, [navigationRef, registrationComplete, status, token]);

  const openPendingPush = useCallback(() => {
    if (status !== "authenticated" || !registrationComplete || !navigationRef.isReady() || pendingPushId.current == null) return;
    const notificationId = pendingPushId.current;
    pendingPushId.current = null;
    navigationRef.navigate("Notifications", { notificationId });
  }, [navigationRef, registrationComplete, status]);

  useEffect(() => {
    const accept = (response: Notifications.NotificationResponse) => {
      const key = response.notification.request.identifier;
      if (handledPushResponse.current === key) return;
      handledPushResponse.current = key;
      const id = notificationIdFromResponse(response);
      if (id != null) {
        pendingPushId.current = id;
        openPendingPush();
      }
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(accept);
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) accept(response);
    }).catch(() => undefined);
    return () => subscription.remove();
  }, [openPendingPush]);

  useEffect(() => { openPendingPush(); }, [openPendingPush]);

  return (
    <NavigationContainer ref={navigationRef} theme={navigationTheme} linking={linking}
      onReady={() => { updateCartVisibility(); openPendingPush(); }} onStateChange={updateCartVisibility}>
      <View style={styles.root}>
        <Stack.Navigator
          initialRouteName={needsRegistrationCompletion ? "ProfileCompletion" : "Onboarding"}
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.surface }
          }}
        >
        {status === "authenticated" ? (
          needsRegistrationCompletion ? (
            <>
              <Stack.Screen name="ProfileCompletion" component={ProfileCompletionScreen} />
              <Stack.Screen name="Account" component={AccountScreen} />
              <Stack.Screen name="AccountSecurity" component={AccountSecurityScreen} />
            </>
          ) : (
          <>
            <Stack.Screen name="Onboarding" component={OnboardingScreen} />
            <Stack.Screen name="CostCalculator" component={CostCalculatorScreen} />
            <Stack.Screen name="MyRides" component={MyRidesScreen} />
            <Stack.Screen name="RideDetail" component={RideDetailScreen} />
            <Stack.Screen name="EventTickets" component={EventTicketsScreen} getId={({ params }) => params.order} />
            <Stack.Screen name="MyBookings" component={MyBookingsScreen} />
            <Stack.Screen name="MyLongStays" component={MyLongStaysScreen} />
            <Stack.Screen name="LongStayBooking" component={LongStayBookingScreen} />
            <Stack.Screen name="LongStayReservation" component={LongStayReservationScreen} />
            <Stack.Screen name="LongStayIdentity" component={LongStayIdentityScreen} />
            <Stack.Screen name="CancelBooking" component={CancelBookingScreen} />
            <Stack.Screen name="MoveStay" component={MoveStayScreen} />
            <Stack.Screen name="MyCancellations" component={MyCancellationsScreen} />
            <Stack.Screen name="CancellationDetail" component={CancellationDetailScreen} />
            <Stack.Screen name="MyTours" component={MyToursScreen} />
            <Stack.Screen name="TourDetail" component={TourDetailScreen} />
            <Stack.Screen name="AddTransport" component={AddTransportScreen} />
            <Stack.Screen name="RidePayment" component={RidePaymentScreen} />
            <Stack.Screen name="Account" component={AccountScreen} />
            <Stack.Screen name="AccountPreferences" component={AccountPreferencesScreen} />
            <Stack.Screen name="KaribuStory" component={KaribuStoryScreen} />
            <Stack.Screen name="PrivacyData" component={PrivacyDataScreen} />
            <Stack.Screen name="BusinessAccess" component={BusinessAccessScreen} />
            <Stack.Screen name="Notifications" component={NotificationsScreen} />
            <Stack.Screen name="SafetyCenter" component={SafetyCenterScreen} />
            <Stack.Screen name="SavedProperties" component={SavedPropertiesScreen} />
            <Stack.Screen name="AccountResources" component={AccountResourcesScreen} />
            <Stack.Screen name="HelpTopic" component={HelpTopicScreen} />
            <Stack.Screen name="Policy" component={PolicyScreen} />
            <Stack.Screen name="PolicyPart" component={PolicyPartScreen} />
            <Stack.Screen name="TravellerGroups" component={TravellerGroupsScreen} />
            <Stack.Screen name="GroupStayRequest" component={GroupStayRequestScreen} />
            <Stack.Screen name="MyGroupStays" component={MyGroupStaysScreen} />
            <Stack.Screen name="HomeRequest" component={HomeRequestScreen} />
            <Stack.Screen name="GroupStayDetail" component={GroupStayDetailScreen} />
            <Stack.Screen name="GroupStayDeposit" component={GroupStayDepositPaymentScreen} />
            <Stack.Screen name="AccountSecurity" component={AccountSecurityScreen} />
            <Stack.Screen name="ProfileCompletion" component={ProfileCompletionScreen} />
            <Stack.Screen name="VerifiedStays" component={VerifiedStaysScreen} />
            <Stack.Screen name="LongStays" component={LongStaysScreen} />
            <Stack.Screen name="PlaceFinder" component={PlaceFinderScreen} options={MAP_PAGE} />
            <Stack.Screen name="NearStays" component={NearStaysScreen} options={MAP_PAGE} />
            <Stack.Screen name="FindHome" component={FindHomeScreen} />
            <Stack.Screen name="Events" component={EventsScreen} />
            <Stack.Screen name="Event" component={EventScreen} getId={({ params }) => params.slug} />
            <Stack.Screen name="TourPackages" component={TourPackagesScreen} />
            <Stack.Screen name="TourOperator" component={TourOperatorScreen} />
            <Stack.Screen name="TourPackageDetail" component={TourPackageDetailScreen} />
            <Stack.Screen name="TourBookingReview" component={TourBookingReviewScreen} />
            <Stack.Screen name="TourBookingPayment" component={TourBookingPaymentScreen} />
            <Stack.Screen name="PropertyDetail" component={PropertyDetailScreen} />
            <Stack.Screen name="PropertyVerification" component={PropertyVerificationScreen} />
            <Stack.Screen name="NrmsMenu" component={NrmsMenuScreen} />
            <Stack.Screen name="BookingReview" component={BookingReviewScreen} />
            <Stack.Screen name="BookingPayment" component={BookingPaymentScreen} />
            <Stack.Screen name="Payments" component={PaymentsScreen} />
            <Stack.Screen name="Search" component={SearchScreen} />
          </>
          )
        ) : (
          <>
            <Stack.Screen name="Onboarding" component={OnboardingScreen} />
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
            <Stack.Screen name="Register" component={RegisterScreen} />
            <Stack.Screen name="Policy" component={PolicyScreen} />
            <Stack.Screen name="PolicyPart" component={PolicyPartScreen} />
            <Stack.Screen name="EventTickets" component={EventTicketsScreen} getId={({ params }) => params.order} />
            <Stack.Screen name="VerifiedStays" component={VerifiedStaysScreen} />
            <Stack.Screen name="LongStays" component={LongStaysScreen} />
            <Stack.Screen name="PlaceFinder" component={PlaceFinderScreen} options={MAP_PAGE} />
            <Stack.Screen name="NearStays" component={NearStaysScreen} options={MAP_PAGE} />
            <Stack.Screen name="FindHome" component={FindHomeScreen} />
            <Stack.Screen name="Events" component={EventsScreen} />
            <Stack.Screen name="Event" component={EventScreen} getId={({ params }) => params.slug} />
            <Stack.Screen name="TourPackages" component={TourPackagesScreen} />
            <Stack.Screen name="TourOperator" component={TourOperatorScreen} />
            <Stack.Screen name="TourPackageDetail" component={TourPackageDetailScreen} />
            <Stack.Screen name="PropertyDetail" component={PropertyDetailScreen} />
            <Stack.Screen name="PropertyVerification" component={PropertyVerificationScreen} />
            <Stack.Screen name="NrmsMenu" component={NrmsMenuScreen} />
            <Stack.Screen name="Payments" component={PaymentsScreen} />
            <Stack.Screen name="Search" component={SearchScreen} />
          </>
        )}
        </Stack.Navigator>
        {status === "authenticated" && !needsRegistrationCompletion && !hidePendingCart ? <PendingBookingsCart /> : null}
      </View>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1
  }
});
