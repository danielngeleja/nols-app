import type { ImageSourcePropType } from "react-native";

import airtelLogo from "../../../assets/payments/airtel.png";
import azampesaLogo from "../../../assets/payments/azampesa.png";
import crdbLogo from "../../../assets/payments/crdb.png";
import halopesaLogo from "../../../assets/payments/halopesa.png";
import mastercardLogo from "../../../assets/payments/mastercard.png";
import mixxLogo from "../../../assets/payments/mixx.png";
import mpesaLogo from "../../../assets/payments/mpesa.png";
import nmbLogo from "../../../assets/payments/nmb.png";
import visaLogo from "../../../assets/payments/visa.png";
import type { MnoProvider } from "../../bookings";
import type { BankOtpCode } from "../../lib/bankOtp";

export type Channel = "MNO" | "BANK" | "CARD";
export type PayStatus = "idle" | "pending" | "success" | "timeout" | "failed";
/** How long a payment is waited for, in seconds. */
export const PAYMENT_WAIT_SECONDS = 4 * 60;

/** `short` stands under the logo; the full name is said where there is room. */
export const WALLETS: Array<{ id: MnoProvider; short: string; logo: ImageSourcePropType }> = [
  { id: "Mpesa", short: "M-Pesa", logo: mpesaLogo },
  { id: "Airtel", short: "Airtel", logo: airtelLogo },
  { id: "Tigo", short: "Mixx", logo: mixxLogo },
  { id: "Halopesa", short: "Halo", logo: halopesaLogo },
  { id: "Azampesa", short: "Azam", logo: azampesaLogo }
];
// AzamPay Bank Checkout only settles CRDB and NMB. Any other bank would always fail.
export const BANKS: Array<{ code: BankOtpCode; name: string; logo: ImageSourcePropType }> = [
  { code: "CRDB", name: "CRDB Bank", logo: crdbLogo },
  { code: "NMB", name: "NMB Bank", logo: nmbLogo }
];
export const CARDS: Array<{ name: string; logo: ImageSourcePropType }> = [{ name: "Visa", logo: visaLogo }, { name: "Mastercard", logo: mastercardLogo }];
