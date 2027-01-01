import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowRight, Search } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { AppStack, AppText, GuestBottomNav, SafeScreen, ScreenHeader, TripLine } from "../components";
import { RootStackParamList } from "../navigation/types";
import { colors, radius, spacing } from "../theme";
import { PlacesSearch } from "./PlacesSearch";

type Props = NativeStackScreenProps<RootStackParamList, "Search">;

export function SearchScreen({ navigation, route }: Props) {
  const { status } = useAuth();
  const isAuthed = status === "authenticated";

  // Someone who comes with a place already chosen goes straight to its results.
  if (route.params?.filter === "places" || route.params?.destination) {
    return <PlacesSearch navigation={navigation} route={route} />;
  }

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.screen}>
        <AppStack gap={5}>
          <ScreenHeader title="Explore" onBack={() => navigation.goBack()} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search destinations"
            onPress={() => navigation.push("Search", { filter: "places", typing: true })}
            style={({ pressed }) => [styles.destinationSearch, pressed && styles.pressed]}
          >
            <Search color={colors.primary} size={20} />
            <AppText variant="bodySmall" tone="muted" numberOfLines={1} style={styles.flex}>City, town or national park</AppText>
            <View style={styles.destinationGo}><ArrowRight color={colors.white} size={19} /></View>
          </Pressable>
          <TripLine
            signedIn={isAuthed}
            onNights={() => navigation.navigate("VerifiedStays")}
            onMonths={() => navigation.navigate("LongStays")}
            onGroup={() => navigation.navigate(isAuthed ? "GroupStayRequest" : "Login")}
            onRide={() => navigation.navigate(isAuthed ? "MyRides" : "Login")}
            onTours={() => navigation.navigate("TourPackages")}
            onEvents={() => navigation.navigate("Events")}
            onPay={() => navigation.navigate("Payments")}
          />
        </AppStack>
      </SafeScreen>
      {isAuthed ? null : <GuestBottomNav active="Search" />}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface
  },
  screen: {
    paddingBottom: spacing[4]
  },
  destinationSearch: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    paddingLeft: spacing[3],
    paddingRight: 5,
    borderWidth: 1,
    borderColor: colors.brand[200],
    borderRadius: radius.md,
    backgroundColor: colors.white
  },
  destinationGo: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, backgroundColor: colors.primary },
  flex: {
    flex: 1,
    minWidth: 0
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }]
  }
});
