import { Image, type ImageSourcePropType, StyleSheet } from "react-native";

import airtel from "../../../assets/payments/airtel.png";
import crdb from "../../../assets/payments/crdb.png";
import halopesa from "../../../assets/payments/halopesa.png";
import mixx from "../../../assets/payments/mixx.png";
import mpesa from "../../../assets/payments/mpesa.png";
import nmb from "../../../assets/payments/nmb.png";
import type { Backer } from "../../events/types";
import { AppText } from "../AppText";

/** Logos the app already has, by the bank or wallet. */
const LOGO: Record<string, ImageSourcePropType> = { CRDB: crdb, NMB: nmb, yas: mixx, mpesa, airtel, halopesa };

/** A sponsor by its logo, or by its name when there is none. */
export function SponsorMark({ backer, height = 36 }: { backer: Pick<Backer, "name" | "provider" | "logo">; height?: number }) {
  const source = backer.logo?.startsWith("http") ? { uri: backer.logo } : backer.provider ? LOGO[backer.provider] : undefined;
  return source ? <Image source={source} resizeMode="contain" accessibilityLabel={backer.name} style={{ width: height * 2.05, height }} />
    : <AppText variant="label" weight="bold" numberOfLines={2} style={styles.name}>{backer.name}</AppText>;
}

const styles = StyleSheet.create({ name: { maxWidth: 110 } });
