/** What a CV file really is, read from its own bytes. The name and type a browser sends can say anything. */
const KINDS = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
} as const;

export type ResumeKind = (typeof KINDS)[keyof typeof KINDS];

const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const starts = (bytes: Buffer, mark: Buffer) => bytes.subarray(0, mark.length).equals(mark);

function kindOf(bytes: Buffer): ResumeKind | null {
  if (starts(bytes, Buffer.from("%PDF-"))) return "pdf";
  if (starts(bytes, ZIP) && bytes.includes("word/document.xml")) return "docx";
  if (starts(bytes, OLE) && bytes.includes(Buffer.from("WordDocument", "utf16le"))) return "doc";
  return null;
}

/** Small programs inside a Word file, which run on the computer of whoever opens it. */
const carriesMacros = (bytes: Buffer) => bytes.includes("vbaProject.bin") || bytes.includes(Buffer.from("_VBA_PROJECT", "utf16le"));

/** Null when the file is a plain CV of the kind it says it is; otherwise what to tell the applicant. */
export function resumeFault(mimetype: string, bytes: Buffer): string | null {
  const kind = kindOf(bytes);
  if (!kind || kind !== KINDS[mimetype as keyof typeof KINDS]) return "This file is not a real PDF or Word document. Save your CV as a PDF and try again.";
  return carriesMacros(bytes) ? "This Word file contains macros. Save your CV as a PDF and try again." : null;
}

/** A file name safe to show and to download: no folders, no hidden characters. */
export function resumeName(name: unknown): string {
   
  const clean = String(name ?? "").split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff<>:"|?*]/g, "").trim();
  return clean.slice(-180) || "cv";
}
