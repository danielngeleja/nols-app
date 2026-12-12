import { apiBaseUrl } from "@nolsaf/native-ui";
import * as FileSystem from "expo-file-system/legacy";
import { Platform, Share } from "react-native";

/** Download the server-issued PDF used by the web receipt and emailed copy. */
export async function downloadReceiptPdf(token: string, invoiceId: number, receiptNumber?: string | null) {
  const url = `${apiBaseUrl()}/api/owner/revenue/invoices/${encodeURIComponent(String(invoiceId))}/receipt.pdf`;
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/pdf", "X-NoLSAF-Client": "PARTNERS_APP" };
  const filename = `${(receiptNumber || `nolsaf-payout-receipt-${invoiceId}`).replace(/[^a-zA-Z0-9._-]+/g, "-")}.pdf`;

  if (Platform.OS === "web") {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error("The receipt could not be downloaded. Please try again.");
    const objectUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    return true;
  }

  if (!FileSystem.cacheDirectory) throw new Error("Receipt storage is unavailable. Please try again.");
  const local = `${FileSystem.cacheDirectory}${filename}`;
  try {
    const result = await FileSystem.downloadAsync(url, local, { headers });
    if (result.status !== 200) throw new Error(result.status === 404
      ? "This receipt is available once the payout is paid."
      : "The receipt could not be downloaded. Please try again.");
    if (Platform.OS === "android") {
      const permission = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
      if (!permission.granted) return false;
      const content = await FileSystem.readAsStringAsync(local, { encoding: FileSystem.EncodingType.Base64 });
      const destination = await FileSystem.StorageAccessFramework.createFileAsync(permission.directoryUri, filename, "application/pdf");
      await FileSystem.writeAsStringAsync(destination, content, { encoding: FileSystem.EncodingType.Base64 });
    } else {
      await Share.share({ url: local, title: "Payout receipt" });
    }
    return true;
  } finally {
    await FileSystem.deleteAsync(local, { idempotent: true }).catch(() => {});
  }
}
