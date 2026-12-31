import { tzNetworkForNumber, tzSubscriberDigits, type TzMobileNetwork } from "../../../lib/tzMobileNetworks";

export type Channel = "MNO" | "BANK" | "CARD";
export type PaymentStatus = "idle" | "pending" | "success" | "failed" | "timeout";
export type PaymentMethod = {
  id: "Airtel" | "Tigo" | "Mpesa" | "Halopesa" | "Azampesa"; name: string; icon: string;
  /** The network its numbers belong to. AzamPesa works across networks, so it is never checked. */
  network?: TzMobileNetwork; networkName?: string;
};
export const PAYMENT_METHODS: PaymentMethod[] = [
  { id: "Mpesa", name: "M-Pesa", icon: "/assets/M-pesa.png", network: "vodacom", networkName: "Vodacom" },
  { id: "Airtel", name: "Airtel Money", icon: "/assets/airtel_money.png", network: "airtel", networkName: "Airtel" },
  { id: "Tigo", name: "Mixx by Yas", icon: "/assets/mix by yas.png", network: "yas", networkName: "Yas" },
  { id: "Halopesa", name: "HaloPesa", icon: "/assets/halopesa.png", network: "halotel", networkName: "Halotel" },
  { id: "Azampesa", name: "AzamPesa", icon: "/assets/azam-pesa-logo-png.png" },
];
export const BANK_PROVIDERS = [
  { code: "CRDB", name: "CRDB Bank", logo: "/assets/NoLSAF_CRDB.png" },
  { code: "NMB", name: "NMB Bank", logo: "/assets/NoLSAF_NMB.png" },
] as const;
/** Cards the hosted card page takes. */
export const CARDS = [{ name: "Visa", logo: "/assets/visa_card.png" }, { name: "Mastercard", logo: "/assets/Mastercard_Logo.png" }] as const;
export const BANK_OTP_STEPS: Record<string, string[]> = {
  CRDB: ["Dial *150*03# and enter your SIM Banking PIN.", "Choose 7 Other services, then 5 AzamPay.", "Select Link AzamPay Account to generate the OTP."],
  NMB: ["Dial *150*66#.", "Choose 8 More, then 5 Register Sarafu.", "Choose 1 Select Account No. to generate the OTP."],
};

/** A Tanzanian mobile number: 9 digits from 6 or 7, after 0, 255 or nothing. The payment checks this same rule. */
export const PHONE_RULE = /^(\+255|255|0)?[67][0-9]{8}$/;
export const cleanPhone = (phone: string) => phone.replace(/\s+/g, "");
export const isFullPhone = (phone: string) => PHONE_RULE.test(cleanPhone(phone));
/** The wallet a number normally belongs to, or null while it is too short or not known. */
export const walletOfNumber = (phone: string) => { const network = tzNetworkForNumber(phone); return network ? PAYMENT_METHODS.find((m) => m.network === network) ?? null : null; };
/** How a number and a wallet go together: OTHER is another network's number, UNKNOWN one we do not know. */
export function numberFits(wallet: PaymentMethod | null, phone: string): "OK" | "OTHER" | "UNKNOWN" {
  if (!wallet?.network || tzSubscriberDigits(phone).length < 2) return "OK";
  const owner = walletOfNumber(phone);
  return !owner ? "UNKNOWN" : owner.id === wallet.id ? "OK" : "OTHER";
}

export function formatCountdown(totalSeconds: number) {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(safeSeconds / 60)}:${String(safeSeconds % 60).padStart(2, "0")}`;
}
